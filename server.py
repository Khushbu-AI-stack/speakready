#!/usr/bin/env python3
"""
Local server for SpeakReady — Universal AI Video Interview Practice Studio.

Serves static files over localhost (required for browser Camera, Mic, and
SpeechRecognition) and provides JSON APIs for:
- PDF/TXT/MD resume upload & extraction (/api/parse-resume)
- Resume vs. Target Role gap analysis (/api/ai-gap-analysis)
- Universal persona-driven question generation (/api/ai-generate-questions)
- Live spoken follow-up probing (/api/ai-followup)
- Objective rubric-based answer grading & rewrite (/api/ai-feedback)
- End-of-session hiring verdict report (/api/ai-session-report)
- Natural macOS voice TTS (/api/tts, /api/voices) and local session history (/api/sessions)

Supports zero-key local CLIs (agy, claude, kiro) as well as Gemini and
OpenAI-compatible APIs (OpenAI, Groq, Ollama, OpenRouter).
"""

import base64
import binascii
from collections import OrderedDict
from datetime import datetime
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request

BASE_DIR = Path(__file__).resolve().parent
USER_DIR = BASE_DIR / "user"
SESSIONS_FILE = USER_DIR / "practice_sessions.json"
MAX_RESUME_BYTES = 5 * 1024 * 1024
ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def load_dotenv_file(env_path: Path) -> None:
    """Load simple KEY=VALUE lines from .env without overriding existing env vars."""
    if not env_path.is_file():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            if line.startswith("export "):
                line = line[len("export ") :].strip()
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
                val = val[1:-1]
            if key and key not in os.environ:
                os.environ[key] = val
    except OSError:
        pass


load_dotenv_file(BASE_DIR / ".env")

HOST = os.environ.get("SPEAKREADY_HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8765"))

PREFERRED_MAC_VOICES = [
    ("Rishi", "🇮🇳 Rishi (English - India)"),
    ("Veena", "🇮🇳 Veena (English - India)"),
    ("Tara", "🇮🇳 Tara (English - India)"),
    ("Aman", "🇮🇳 Aman (English - India)"),
    ("Isha", "🇮🇳 Isha (English - India)"),
    ("Samantha", "Samantha (English - US)"),
    ("Daniel", "Daniel (English - UK)"),
    ("Karen", "Karen (English - Australia)"),
    ("Moira", "Moira (English - Ireland)"),
]

PERSONA_PROMPTS = {
    "hiring_manager": "an experienced Hiring Manager assessing practical execution, clarity, ownership, and role fit",
    "recruiter": "a warm, sharp Technical Recruiter running a concise screening call focused on background, motivation, and communication clarity",
    "technical": "a senior Technical Interviewer probing system thinking, debugging, architecture trade-offs, and hands-on depth",
    "founder": "an early-stage Startup Founder focused on ownership, speed, ambiguity handling, and measurable impact",
}

FOCUS_PROMPTS = {
    "balanced": "Balanced real-interview mix: ~45% probing specific claims/projects from the candidate's resume and ~55% core domain, practical scenarios, and behavioral questions for the target role.",
    "resume_defense": "Resume Defense & Anti-Blank-Out Drill: probe every major role, project, skill, metric, and technical claim on the candidate's resume so they can defend every bullet confidently under follow-up questioning.",
    "technical": "Role-specific technical / domain deep-dive testing hands-on skills, tools, debugging, methodology, and edge cases required by the target role.",
    "system_case": "Practical case discussion, system/workflow design, prioritization trade-offs, metrics definition, and end-to-end problem solving for the target role.",
    "behavioral": "Behavioral STAR questions testing ownership, dealing with ambiguity, cross-functional disagreements, mistakes learned from, and motivation for the role.",
}

DIFFICULTY_PROMPTS = {
    "warmup": "Friendly, encouraging warm-up difficulty suitable for building camera confidence (35–50 second answers).",
    "standard": "Realistic interview bar matching the target role and candidate's experience level (45–60 second structured answers).",
    "challenging": "Sharp, probing final-round / hiring-bar difficulty testing structured thinking, edge cases, and trade-offs under pressure.",
}

TOPIC_STYLE_PROMPTS = {
    "concept_practical": "Mix of crystal-clear conceptual explanations ('how does X work and why?') and practical real-world usage/trade-off questions.",
    "scenarios": "Real-world design scenarios, architecture trade-offs, and 'what would you choose if...' questions.",
    "debugging": "Failure modes, edge cases, troubleshooting, and evaluation ('how would you detect and fix X?').",
    "rapid_fire": "Crisp, high-frequency interview fundamentals answerable cleanly in 35–45 seconds each.",
}

CLI_BINARIES = {
    "agy": "agy",
    "claude": "claude",
    "kiro": "kiro-cli",
}


def find_executable(name: str) -> str:
    """Find a CLI binary on PATH or standard user/Homebrew bin directories."""
    found = shutil.which(name)
    if found:
        return found
    for folder in (
        Path.home() / ".local" / "bin",
        Path("/opt/homebrew/bin"),
        Path("/usr/local/bin"),
    ):
        candidate = folder / name
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return ""

TTS_CACHE: OrderedDict[str, bytes] = OrderedDict()
TTS_CACHE_MAX = 60
_INSTALLED_MAC_VOICES = None


def get_installed_mac_voices():
    global _INSTALLED_MAC_VOICES
    if _INSTALLED_MAC_VOICES is not None:
        return _INSTALLED_MAC_VOICES
    if not shutil.which("say"):
        _INSTALLED_MAC_VOICES = []
        return _INSTALLED_MAC_VOICES
    try:
        res = subprocess.run(
            ["say", "-v", "?"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        names = set()
        for line in res.stdout.splitlines():
            if not line.strip():
                continue
            voice_name = line.split("  ", 1)[0].strip()
            if voice_name:
                names.add(voice_name)
        available = [
            {"name": name, "label": label}
            for name, label in PREFERRED_MAC_VOICES
            if name in names
        ]
        _INSTALLED_MAC_VOICES = available
    except Exception:
        _INSTALLED_MAC_VOICES = []
    return _INSTALLED_MAC_VOICES


def synthesize_mac_tts(text: str, voice: str = "", rate: float = 1.0) -> bytes:
    """Use macOS native `say` + `afconvert` to return crisp M4A audio."""
    installed = get_installed_mac_voices()
    valid_names = {v["name"] for v in installed}
    chosen_voice = voice if voice in valid_names else (installed[0]["name"] if installed else "Samantha")
    wpm = max(130, min(230, int(round(175 * rate))))
    clean_text = " ".join(text.strip().split())[:1000]

    cache_key = hashlib.sha256(f"{chosen_voice}|{wpm}|{clean_text}".encode("utf-8")).hexdigest()
    if cache_key in TTS_CACHE:
        TTS_CACHE.move_to_end(cache_key)
        return TTS_CACHE[cache_key]

    with tempfile.TemporaryDirectory() as tmpdir:
        aiff_path = Path(tmpdir) / "speech.aiff"
        m4a_path = Path(tmpdir) / "speech.m4a"
        subprocess.run(
            ["say", "-v", chosen_voice, "-r", str(wpm), "-o", str(aiff_path), clean_text],
            check=True,
            timeout=20,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        subprocess.run(
            ["afconvert", "-f", "m4af", "-d", "aac", "-b", "64000", str(aiff_path), str(m4a_path)],
            check=True,
            timeout=20,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        audio_bytes = m4a_path.read_bytes()

    TTS_CACHE[cache_key] = audio_bytes
    TTS_CACHE.move_to_end(cache_key)
    while len(TTS_CACHE) > TTS_CACHE_MAX:
        TTS_CACHE.popitem(last=False)
    return audio_bytes


def load_sessions():
    if not SESSIONS_FILE.exists():
        return []
    try:
        return json.loads(SESSIONS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return []


def save_sessions(sessions):
    USER_DIR.mkdir(parents=True, exist_ok=True)
    SESSIONS_FILE.write_text(
        json.dumps(sessions, indent=2, ensure_ascii=False), encoding="utf-8"
    )


def extract_resume_text(filename: str, content: bytes) -> str:
    """Extract readable plain text from PDF, TXT, or Markdown resumes."""
    if not content:
        raise ValueError("Uploaded file is empty.")
    if len(content) > MAX_RESUME_BYTES:
        raise ValueError("Resume file is too large (max 5 MB).")

    ext = Path(filename or "").suffix.lower()
    if ext in (".txt", ".md", ".markdown"):
        text = content.decode("utf-8", errors="replace").strip()
    elif ext == ".pdf":
        if not content.startswith(b"%PDF"):
            raise ValueError("File does not look like a valid PDF.")
        pdftotext_bin = find_executable("pdftotext")
        if pdftotext_bin:
            with tempfile.TemporaryDirectory() as tmpdir:
                pdf_path = Path(tmpdir) / "resume.pdf"
                pdf_path.write_bytes(content)
                res = subprocess.run(
                    [pdftotext_bin, "-layout", str(pdf_path), "-"],
                    capture_output=True,
                    text=True,
                    timeout=20,
                    check=False,
                )
                if res.returncode != 0:
                    raise ValueError(f"Could not read PDF with pdftotext: {res.stderr.strip()[:200]}")
                text = res.stdout.strip()
        else:
            raise ValueError(
                "PDF reading requires `pdftotext` (install via `brew install poppler` on macOS or `apt install poppler-utils` on Linux), or upload a .txt/.md resume."
            )
    else:
        raise ValueError("Unsupported file type. Please upload a .pdf, .txt, or .md resume.")

    cleaned_lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in text.splitlines()]
    cleaned = "\n".join(ln for ln in cleaned_lines if ln)
    if len(cleaned) < 40:
        raise ValueError(
            "Could not extract enough selectable text from this resume. If it is a scanned image PDF, please upload a text-based PDF or paste your resume text."
        )
    return cleaned


def provider_status():
    """Detect installed zero-key CLIs and configured API keys."""
    openai_base = os.environ.get("OPENAI_BASE_URL", "").strip()
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()
    openai_model = os.environ.get("OPENAI_MODEL", "").strip()
    local_openai_ready = bool(openai_base and openai_model and ("localhost" in openai_base or "127.0.0.1" in openai_base))
    available = {
        "agy": bool(find_executable("agy")),
        "claude": bool(find_executable("claude")),
        "kiro": bool(find_executable("kiro-cli")),
        "groq": bool(os.environ.get("GROQ_API_KEY", "").strip() or openai_key.startswith("gsk_")),
        "gemini": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
        "openai": bool(openai_key or local_openai_ready),
    }
    preferred = os.environ.get("LLM_PROVIDER", "").strip().lower()
    if preferred in available and available[preferred]:
        default_provider = preferred
    else:
        default_provider = next(
            (name for name in ("agy", "claude", "kiro", "groq", "gemini", "openai") if available[name]),
            "groq",
        )
    return available, default_provider


def resolve_api_key(provider: str, body_key: str = "") -> str:
    api_key = (body_key or "").strip()
    if api_key:
        return api_key
    if provider == "groq":
        return os.environ.get("GROQ_API_KEY", "").strip() or os.environ.get("OPENAI_API_KEY", "").strip()
    if provider == "openai":
        return os.environ.get("OPENAI_API_KEY", "").strip()
    if provider == "gemini":
        return os.environ.get("GEMINI_API_KEY", "").strip()
    return ""


def call_cli_provider(
    provider: str,
    prompt: str,
    system_prompt: str = "",
    json_mode: bool = False,
    timeout: int = 120,
    model: str = "",
) -> str:
    binary = CLI_BINARIES.get(provider)
    exe = find_executable(binary) if binary else ""
    if not exe:
        raise RuntimeError(f"CLI provider '{provider}' ({binary}) is not installed on PATH.")

    parts = []
    if system_prompt:
        parts.append(f"SYSTEM INSTRUCTIONS:\n{system_prompt}")
    parts.append(prompt)
    if json_mode:
        parts.append("IMPORTANT: Reply with ONE valid JSON object only. No markdown fences or extra commentary.")
    combined = "\n\n".join(parts)

    chosen_model = (model or os.environ.get("LLM_MODEL", "")).strip()

    if provider == "agy":
        cmd = [exe, "--disable-slash-commands", "--output-format", "text"]
        if chosen_model:
            cmd += ["--model", chosen_model]
        cmd += ["-p", combined]
        res = subprocess.run(
            cmd,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=timeout,
            check=False,
        )
    elif provider == "kiro":
        cmd = [exe, "chat", "--no-interactive", "--trust-tools="]
        if chosen_model:
            cmd += ["--model", chosen_model]
        cmd += [combined]
        res = subprocess.run(
            cmd,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=timeout,
            check=False,
        )
    elif provider == "claude":
        cmd = [exe, "-p", "--output-format", "text", "--no-session-persistence"]
        if chosen_model:
            cmd += ["--model", chosen_model]
        res = subprocess.run(
            cmd,
            input=combined,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=timeout,
            check=False,
        )
    else:
        raise ValueError(f"Unsupported CLI provider: {provider}")

    out = ANSI_RE.sub("", res.stdout or "").strip()
    if res.returncode != 0 and not out:
        err = ANSI_RE.sub("", res.stderr or "").strip()[:300]
        raise RuntimeError(f"{provider} exited with code {res.returncode}: {err or 'no output'}")
    if not out:
        raise RuntimeError(f"{provider} returned an empty response. Check your CLI sign-in.")
    return out


def call_gemini(
    api_key: str,
    prompt: str,
    system_prompt: str = "",
    temperature: float = 0.5,
    json_mode: bool = False,
    timeout: int = 60,
    model: str = "",
) -> str:
    chosen_model = (model or os.environ.get("GEMINI_MODEL") or "gemini-2.5-flash").strip()
    if api_key.startswith("AQ."):
        url = (
            "https://aiplatform.googleapis.com/v1/publishers/google/models/"
            f"{chosen_model}:generateContent?key={api_key}"
        )
    else:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{chosen_model}:generateContent?key={api_key}"
        )
    gen_config = {"temperature": temperature}
    if json_mode:
        gen_config["responseMimeType"] = "application/json"

    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": gen_config,
    }
    if system_prompt:
        payload["systemInstruction"] = {"parts": [{"text": system_prompt}]}

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["candidates"][0]["content"]["parts"][0]["text"]


def call_openai(
    api_key: str,
    prompt: str,
    system_prompt: str = "",
    temperature: float = 0.5,
    json_mode: bool = False,
    timeout: int = 60,
    base_url: str = "",
    model: str = "",
) -> str:
    resolved_base = (base_url or os.environ.get("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
    url = f"{resolved_base}/chat/completions"
    chosen_model = (model or os.environ.get("OPENAI_MODEL") or "gpt-4o-mini").strip()
    sys_content = (
        system_prompt
        or "You are a sharp, encouraging interview coach helping candidates speak clearly and concisely."
    )
    payload = {
        "model": chosen_model,
        "messages": [
            {"role": "system", "content": sys_content},
            {"role": "user", "content": prompt},
        ],
        "temperature": temperature,
    }
    if json_mode:
        payload["response_format"] = {"type": "json_object"}

    headers = {"Content-Type": "application/json", "User-Agent": "SpeakReady/1.0"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"]


def call_llm(
    provider: str,
    api_key: str,
    prompt: str,
    system_prompt: str = "",
    temperature: float = 0.5,
    json_mode: bool = False,
    timeout: int = 90,
    base_url: str = "",
    model: str = "",
) -> str:
    prov = (provider or "gemini").strip().lower()
    if prov in CLI_BINARIES:
        return call_cli_provider(
            prov,
            prompt,
            system_prompt=system_prompt,
            json_mode=json_mode,
            timeout=max(timeout, 120),
            model=model,
        )
    if prov == "groq" or (api_key or "").strip().startswith("gsk_"):
        groq_base = "https://api.groq.com/openai/v1"
        groq_model = (
            model.strip()
            if model and not model.strip().startswith(("gpt-", "gemini-"))
            else os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile")
        )
        try:
            return call_openai(
                api_key,
                prompt,
                system_prompt=system_prompt,
                temperature=temperature,
                json_mode=json_mode,
                timeout=timeout,
                base_url=groq_base,
                model=groq_model,
            )
        except urllib.error.HTTPError as exc:
            if exc.code not in (400, 404):
                raise
            # Auto-discover an active chat model from Groq /models if default was deprecated or unavailable.
            req = urllib.request.Request(
                f"{groq_base}/models",
                headers={"Authorization": f"Bearer {api_key}", "User-Agent": "SpeakReady/1.0"},
                method="GET",
            )
            discovered = ""
            try:
                with urllib.request.urlopen(req, timeout=20) as mresp:
                    mdata = json.loads(mresp.read().decode("utf-8"))
                ids = [
                    str(m.get("id", ""))
                    for m in mdata.get("data", [])
                    if m.get("id") and not re.search(r"(whisper|tts|orpheus|guard|safeguard|embed)", str(m.get("id")), re.I)
                ]
                for pref in (
                    "openai/gpt-oss-120b",
                    "openai/gpt-oss-20b",
                    "qwen/qwen3-32b",
                    "meta-llama/llama-4-scout-17b-16e-instruct",
                    "llama-3.1-8b-instant",
                ):
                    if pref in ids:
                        discovered = pref
                        break
                if not discovered and ids:
                    discovered = ids[0]
            except Exception:
                discovered = "openai/gpt-oss-20b"
            return call_openai(
                api_key,
                prompt,
                system_prompt=system_prompt,
                temperature=temperature,
                json_mode=False,
                timeout=timeout,
                base_url=groq_base,
                model=discovered or "openai/gpt-oss-20b",
            )
    if prov == "openai":
        return call_openai(
            api_key,
            prompt,
            system_prompt=system_prompt,
            temperature=temperature,
            json_mode=json_mode,
            timeout=timeout,
            base_url=base_url,
            model=model,
        )
    return call_gemini(
        api_key,
        prompt,
        system_prompt=system_prompt,
        temperature=temperature,
        json_mode=json_mode,
        timeout=timeout,
        model=model,
    )


def ensure_provider_ready(provider: str, api_key: str, base_url: str = "", model: str = ""):
    prov = (provider or "gemini").strip().lower()
    if prov in CLI_BINARIES:
        if not find_executable(CLI_BINARIES[prov]):
            return f"CLI '{CLI_BINARIES[prov]}' is not installed on PATH. Switch providers or install it first."
        return None
    if prov == "groq":
        if not api_key:
            return "Please enter a free Groq API key (get one at console.groq.com/keys)."
        return None
    if prov == "openai":
        resolved_base = (base_url or os.environ.get("OPENAI_BASE_URL") or "").strip()
        is_local = "localhost" in resolved_base or "127.0.0.1" in resolved_base
        if not api_key and not is_local:
            return "Please enter an OpenAI/Groq API key (or configure a local Ollama base URL in Settings / .env)."
        return None
    if not api_key:
        return "Please enter a Google Gemini API key (free at aistudio.google.com/apikey) or switch to a local CLI provider (agy / claude / kiro)."
    return None


def extract_json_payload(raw_text: str):
    """Robustly extract a JSON object or array from an LLM response."""
    text = (raw_text or "").strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    try:
        return json.loads(text)
    except Exception:
        pass
    for start_ch, end_ch in (("{", "}"), ("[", "]")):
        s = text.find(start_ch)
        e = text.rfind(end_ch)
        if s != -1 and e != -1 and e > s:
            try:
                return json.loads(text[s : e + 1])
            except Exception:
                continue
    raise ValueError("AI returned non-JSON output. Please try again.")


def normalize_generated_question(item: dict, fallback_id: str, is_followup: bool = False) -> dict:
    """Guarantee every AI-generated question matches the UI schema safely."""
    text = str(item.get("text") or "").strip()
    if not text:
        raise ValueError("Generated question missing text.")

    raw_cues = item.get("cues") or []
    cues = [str(c).strip()[:50] for c in raw_cues if str(c).strip()][:5]
    if not cues:
        cues = ["Direct answer first", "Concrete example", "Trade-off or metric", "Clear wrap-up"]

    raw_concepts = item.get("concepts") or []
    concepts = []
    for c in raw_concepts[:5]:
        if isinstance(c, dict):
            label = str(c.get("label") or "").strip()
            terms = [str(t).strip().lower() for t in (c.get("terms") or []) if str(t).strip()]
            if label and terms:
                concepts.append({"label": label[:70], "terms": terms[:8]})
    if not concepts:
        for cue in cues[:4]:
            words = [w.strip(".,?!()").lower() for w in cue.split() if len(w.strip(".,?!()")) >= 3]
            if words:
                concepts.append({"label": cue, "terms": words[:5]})

    return {
        "id": str(item.get("id") or fallback_id),
        "category": str(item.get("category") or ("AI Follow-Up" if is_followup else "AI Live")).strip()[:45],
        "text": text,
        "cues": cues,
        "structure": str(
            item.get("structure")
            or "1) Direct answer -> 2) Specific example from your work -> 3) Impact or takeaway."
        ).strip(),
        "tip": str(
            item.get("tip")
            or "Keep eye contact near the webcam lens, speak steadily, and structure your answer in 2–3 clear points."
        ).strip(),
        "sample": str(item.get("sample") or "").strip(),
        "concepts": concepts,
        "aiGenerated": True,
        "isFollowUp": is_followup,
    }


def format_rubric_feedback_text(parsed: dict) -> str:
    scores = parsed.get("scores") or {}
    lines = []
    overall = parsed.get("overallScore")
    if overall is not None:
        lines.append(f"Rubric Score: {overall}/100")
    if scores:
        lines.append(
            "Breakdown — "
            f"Structure: {scores.get('structure', '-')}/10 | "
            f"Depth: {scores.get('depth', '-')}/10 | "
            f"Evidence: {scores.get('grounding', '-')}/10 | "
            f"Delivery: {scores.get('delivery', '-')}/10"
        )
    strengths = [str(s).strip() for s in (parsed.get("strengths") or []) if str(s).strip()]
    if strengths:
        lines.append("\nStrengths:\n" + "\n".join(f"• {s}" for s in strengths[:3]))
    improvements = [str(s).strip() for s in (parsed.get("improvements") or []) if str(s).strip()]
    if improvements:
        lines.append("\nTop Improvements:\n" + "\n".join(f"• {s}" for s in improvements[:3]))
    rewrite = str(parsed.get("rewrite") or "").strip()
    if rewrite:
        lines.append(f"\nUpgraded Spoken Version:\n\"{rewrite}\"")
    followup = str(parsed.get("followupQuestion") or "").strip()
    if followup:
        lines.append(f"\nLikely Follow-Up:\n{followup}")
    return "\n".join(lines).strip()


class PracticeHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def _send_json(self, status_code: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        if self.path == "/api/health":
            self._send_json(200, {"ok": True, "app": "SpeakReady", "version": "2.0"})
            return

        if self.path == "/api/voices":
            voices = get_installed_mac_voices()
            self._send_json(200, {"ok": True, "available": bool(voices), "voices": voices})
            return

        if self.path == "/api/ai-status":
            available, default_provider = provider_status()
            self._send_json(
                200,
                {
                    "ok": True,
                    "serverKeys": available,
                    "defaultProvider": default_provider,
                    "pdfReader": bool(find_executable("pdftotext")),
                    "openaiBaseUrl": os.environ.get("OPENAI_BASE_URL", ""),
                    "openaiModel": os.environ.get("OPENAI_MODEL", ""),
                },
            )
            return

        if self.path == "/api/sessions":
            self._send_json(200, {"ok": True, "sessions": load_sessions()})
            return

        # Prevent serving private user data or secrets as static files
        clean_path = self.path.split("?", 1)[0].lstrip("/")
        if clean_path.startswith(("user/", ".env", ".git", "tests/")):
            self._send_json(403, {"ok": False, "error": "Forbidden"})
            return

        super().do_GET()

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_POST(self):
        if self.path == "/api/parse-resume":
            try:
                body = self._read_json()
                filename = str(body.get("filename") or "resume.pdf").strip()
                encoded = body.get("contentBase64") or ""
                if not isinstance(encoded, str) or not encoded:
                    self._send_json(400, {"ok": False, "error": "No resume file uploaded."})
                    return
                try:
                    raw_bytes = base64.b64decode(encoded, validate=True)
                except (ValueError, binascii.Error):
                    self._send_json(400, {"ok": False, "error": "Invalid base64 upload."})
                    return
                text = extract_resume_text(filename, raw_bytes)
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "filename": Path(filename).name,
                        "text": text,
                        "charCount": len(text),
                        "wordCount": len(text.split()),
                    },
                )
            except ValueError as exc:
                self._send_json(400, {"ok": False, "error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if self.path == "/api/fetch-study-url":
            try:
                body = self._read_json()
                raw_url = str(body.get("url") or "").strip()
                parsed_url = urllib.parse.urlparse(raw_url)
                if parsed_url.scheme not in ("http", "https") or not parsed_url.hostname:
                    self._send_json(400, {"ok": False, "error": "Please enter a valid https:// URL."})
                    return
                host = parsed_url.hostname.lower()
                if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1"):
                    self._send_json(400, {"ok": False, "error": "Local/private URLs are not allowed."})
                    return
                try:
                    addr_info = socket.getaddrinfo(host, None)
                    for item in addr_info:
                        ip_obj = ipaddress.ip_address(item[4][0])
                        if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved:
                            self._send_json(400, {"ok": False, "error": "Private network URLs are not allowed."})
                            return
                except socket.gaierror:
                    pass

                fetch_url = raw_url
                gh_blob = re.match(r"^https?://github\.com/([^/]+)/([^/]+)/blob/(.+)$", raw_url, re.I)
                gh_tree = re.match(r"^https?://github\.com/([^/]+)/([^/]+)/tree/([^/]+)/?(.*)$", raw_url, re.I)
                if gh_blob:
                    fetch_url = f"https://raw.githubusercontent.com/{gh_blob.group(1)}/{gh_blob.group(2)}/{gh_blob.group(3)}"
                elif gh_tree:
                    sub = f"{gh_tree.group(4).rstrip('/')}/README.md" if gh_tree.group(4) else "README.md"
                    fetch_url = f"https://raw.githubusercontent.com/{gh_tree.group(1)}/{gh_tree.group(2)}/{gh_tree.group(3)}/{sub}"

                req = urllib.request.Request(fetch_url, headers={"User-Agent": "SpeakReady/1.0"})
                with urllib.request.urlopen(req, timeout=20) as resp:
                    raw_text = resp.read(250_000).decode("utf-8", errors="replace").strip()

                cleaned = re.sub(r"<script[\s\S]*?</script>", " ", raw_text, flags=re.I)
                cleaned = re.sub(r"<style[\s\S]*?</style>", " ", cleaned, flags=re.I)
                cleaned = re.sub(r"<[^>]+>", " ", cleaned)
                cleaned = re.sub(r"[ \t]+", " ", cleaned)
                cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
                if len(cleaned) < 40:
                    self._send_json(400, {"ok": False, "error": "Could not extract enough readable text from that URL."})
                    return

                parts = [p for p in urllib.parse.urlparse(fetch_url).path.split("/") if p]
                tail = parts[-1] if parts else "study-notes.md"
                parent = parts[-2] if len(parts) >= 2 else ""
                if tail.lower() == "readme.md" and parent:
                    title = re.sub(r"[-_]+", " ", re.sub(r"^\d+[-_]", "", parent)).strip()
                else:
                    title = re.sub(r"[-_]+", " ", re.sub(r"\.[^.]+$", "", tail)).strip()

                self._send_json(
                    200,
                    {
                        "ok": True,
                        "url": fetch_url,
                        "title": title or "Study Notes",
                        "text": cleaned[:14000],
                        "wordCount": len(cleaned.split()),
                    },
                )
            except urllib.error.HTTPError as exc:
                self._send_json(400, {"ok": False, "error": f"Could not load URL (HTTP {exc.code})."})
            except Exception as exc:
                self._send_json(400, {"ok": False, "error": str(exc)})
            return

        if self.path == "/api/tts":
            try:
                body = self._read_json()
                text = (body.get("text") or "").strip()
                voice = (body.get("voice") or "").strip()
                rate = float(body.get("rate") or 1.0)
                if not text:
                    self._send_json(400, {"ok": False, "error": "Missing text"})
                    return
                audio = synthesize_mac_tts(text, voice=voice, rate=rate)
                self.send_response(200)
                self.send_header("Content-Type", "audio/mp4")
                self.send_header("Content-Length", str(len(audio)))
                self.send_header("Cache-Control", "private, max-age=3600")
                self.end_headers()
                self.wfile.write(audio)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if self.path == "/api/sessions":
            try:
                body = self._read_json()
                sessions = load_sessions()
                entry = {
                    "id": body.get("id") or f"sess_{int(datetime.now().timestamp())}",
                    "timestamp": datetime.now().isoformat(timespec="seconds"),
                    "packId": body.get("packId", ""),
                    "packName": body.get("packName", ""),
                    "targetRole": body.get("targetRole", ""),
                    "persona": body.get("persona", ""),
                    "mode": body.get("mode", "guided"),
                    "avgScore": body.get("avgScore", 0),
                    "completedCount": body.get("completedCount", 0),
                    "totalCount": body.get("totalCount", 0),
                    "avgWpm": body.get("avgWpm", 0),
                    "totalFillers": body.get("totalFillers", 0),
                    "answers": body.get("answers", []),
                }
                sessions.insert(0, entry)
                sessions = sessions[:50]
                save_sessions(sessions)
                self._send_json(200, {"ok": True, "session": entry})
            except Exception as exc:
                self._send_json(400, {"ok": False, "error": str(exc)})
            return

        if self.path == "/api/ai-gap-analysis":
            try:
                body = self._read_json()
                provider = (body.get("provider") or "agy").lower()
                api_key = resolve_api_key(provider, body.get("apiKey", ""))
                base_url = (body.get("baseUrl") or "").strip()
                model = (body.get("model") or "").strip()
                err = ensure_provider_ready(provider, api_key, base_url, model)
                if err:
                    self._send_json(400, {"ok": False, "error": err})
                    return

                resume_text = (body.get("resumeSummary") or "").strip()[:8000]
                target_role = (body.get("targetRole") or "").strip()[:300]
                job_desc = (body.get("jobDescription") or "").strip()[:4000]
                persona = (body.get("persona") or "hiring_manager").strip()

                if not resume_text:
                    self._send_json(400, {"ok": False, "error": "Please upload or paste your resume first."})
                    return
                if not target_role and not job_desc:
                    self._send_json(400, {"ok": False, "error": "Please enter a target job role or job description."})
                    return

                persona_desc = PERSONA_PROMPTS.get(persona, PERSONA_PROMPTS["hiring_manager"])
                system_prompt = f"You are {persona_desc}. Analyze a candidate's resume against their target role honestly and concisely. Return strictly valid JSON only."
                prompt = f"""Compare this candidate's resume against their target role and prepare a concise pre-interview gap & probe analysis.

CANDIDATE RESUME:
\"\"\"{resume_text}\"\"\"

TARGET ROLE:
\"\"\"{target_role or 'See Job Description'}\"\"\"

JOB DESCRIPTION (optional):
\"\"\"{job_desc or '(Not provided — infer standard bar for the target role)'}\"\"\"

RULES:
- Ground every claim strictly in the resume provided. Never invent experience.
- `strongMatches`: 3–5 concise strengths where the candidate directly matches the role.
- `grillAreas`: 3–5 specific resume claims, metrics, projects, or tools an interviewer is very likely to grill them on.
- `gapsToPrepare`: 2–4 skills, topics, or expectations for the target role that are missing or lightly covered in the resume.
- `prepStrategy`: 1–2 practical sentences summarizing how the candidate should position themselves in this interview.

Return strictly JSON:
{{
  "strongMatches": ["..."],
  "grillAreas": ["..."],
  "gapsToPrepare": ["..."],
  "prepStrategy": "..."
}}
"""
                raw = call_llm(
                    provider,
                    api_key,
                    prompt,
                    system_prompt=system_prompt,
                    temperature=0.3,
                    json_mode=True,
                    timeout=90,
                    base_url=base_url,
                    model=model,
                )
                parsed = extract_json_payload(raw)
                if not isinstance(parsed, dict):
                    raise ValueError("Unexpected gap analysis response format.")
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "analysis": {
                            "strongMatches": [str(x).strip() for x in (parsed.get("strongMatches") or []) if str(x).strip()][:6],
                            "grillAreas": [str(x).strip() for x in (parsed.get("grillAreas") or []) if str(x).strip()][:6],
                            "gapsToPrepare": [str(x).strip() for x in (parsed.get("gapsToPrepare") or []) if str(x).strip()][:6],
                            "prepStrategy": str(parsed.get("prepStrategy") or "").strip(),
                        },
                    },
                )
            except urllib.error.HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="ignore")[:300]
                self._send_json(502, {"ok": False, "error": f"Provider API error ({exc.code}): {err_body}"})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if self.path == "/api/ai-feedback":
            try:
                body = self._read_json()
                provider = (body.get("provider") or "agy").lower()
                api_key = resolve_api_key(provider, body.get("apiKey", ""))
                base_url = (body.get("baseUrl") or "").strip()
                model = (body.get("model") or "").strip()
                err = ensure_provider_ready(provider, api_key, base_url, model)
                if err:
                    self._send_json(400, {"ok": False, "error": err})
                    return

                question = (body.get("question") or "").strip()
                transcript = (body.get("transcript") or "").strip()
                duration = body.get("duration", 0)
                target_seconds = body.get("targetSeconds", 60)
                target_role = (body.get("targetRole") or "").strip()
                persona = (body.get("persona") or "hiring_manager").strip()
                resume_summary = (body.get("resumeSummary") or "").strip()[:3000]
                sample = (body.get("sampleAnswer") or "").strip()

                if not transcript:
                    self._send_json(400, {"ok": False, "error": "Record or enter your transcript first."})
                    return

                persona_desc = PERSONA_PROMPTS.get(persona, PERSONA_PROMPTS["hiring_manager"])
                system_prompt = f"You are {persona_desc} grading a spoken interview answer with an objective rubric. Return strictly valid JSON only."
                prompt = f"""Grade this candidate's spoken answer using an objective 4-dimension rubric and write an upgraded spoken rewrite grounded strictly in their real background.

TARGET ROLE: {target_role or 'General Technical / Product Role'}
QUESTION: {question}
CANDIDATE'S SPOKEN TRANSCRIPT ({duration}s, target ~{target_seconds}s):
\"\"\"{transcript}\"\"\"

CANDIDATE RESUME CONTEXT (do NOT invent facts outside this):
\"\"\"{resume_summary or '(Use only facts mentioned by the candidate)'}\"\"\"

REFERENCE ANSWER (for inspiration only):
\"\"\"{sample}\"\"\"

Score each dimension 1–10:
- `structure`: Clear opening, logical flow (e.g., STAR / numbered points), crisp close.
- `depth`: Role-appropriate technical/domain specificity and trade-offs.
- `grounding`: Concrete examples, real tools/actions, zero vague hand-waving.
- `delivery`: Natural spoken flow, conciseness, fits within ~{target_seconds}s.

Return strictly JSON:
{{
  "overallScore": 78,
  "scores": {{
    "structure": 8,
    "depth": 7,
    "grounding": 8,
    "delivery": 8
  }},
  "strengths": ["One concrete thing done well", "Second concrete strength"],
  "improvements": ["One specific fix for the next take", "Second specific fix"],
  "rewrite": "A natural, confident ~{max(40, int(target_seconds) - 10)}-{target_seconds} second spoken version in simple everyday English using ONLY the candidate's real facts.",
  "followupQuestion": "One realistic follow-up question an interviewer would ask next?"
}}
"""
                raw = call_llm(
                    provider,
                    api_key,
                    prompt,
                    system_prompt=system_prompt,
                    temperature=0.4,
                    json_mode=True,
                    timeout=90,
                    base_url=base_url,
                    model=model,
                )
                parsed = extract_json_payload(raw)
                if not isinstance(parsed, dict):
                    raise ValueError("AI returned an unexpected rubric format.")
                formatted_text = format_rubric_feedback_text(parsed)
                self._send_json(200, {"ok": True, "rubric": parsed, "feedback": formatted_text})
            except urllib.error.HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="ignore")[:300]
                self._send_json(502, {"ok": False, "error": f"Provider API error ({exc.code}): {err_body}"})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if self.path == "/api/ai-generate-questions":
            try:
                body = self._read_json()
                provider = (body.get("provider") or "agy").lower()
                api_key = resolve_api_key(provider, body.get("apiKey", ""))
                base_url = (body.get("baseUrl") or "").strip()
                model = (body.get("model") or "").strip()
                err = ensure_provider_ready(provider, api_key, base_url, model)
                if err:
                    self._send_json(400, {"ok": False, "error": err})
                    return

                count = max(1, min(12, int(body.get("count") or 8)))
                mode = (body.get("mode") or "resume").strip().lower()
                focus = (body.get("focus") or "balanced").strip()
                difficulty = (body.get("difficulty") or "standard").strip()
                persona = (body.get("persona") or "hiring_manager").strip()
                target_role = (body.get("targetRole") or "").strip()[:300]
                topic = (body.get("topic") or "").strip()[:300]
                subtopics = (body.get("subtopics") or "").strip()[:12000]
                topic_style = (body.get("topicStyle") or "concept_practical").strip()
                link_resume = bool(body.get("linkResume", False))
                strict_study_doc = bool(body.get("strictStudyDoc", False))
                include_intro = body.get("includeIntro", True) is not False
                target_seconds = max(30, min(180, int(body.get("targetSeconds") or 60)))
                resume_summary = (body.get("resumeSummary") or "").strip()[:8000]
                job_desc = (body.get("jobDescription") or "").strip()[:4000]
                existing = body.get("existingQuestions") or []
                avoid_block = "\n".join(f"- {str(q)[:160]}" for q in existing[:25])

                diff_desc = DIFFICULTY_PROMPTS.get(difficulty, DIFFICULTY_PROMPTS["standard"])

                if mode == "topic":
                    if not topic and not subtopics:
                        self._send_json(
                            400,
                            {"ok": False, "error": "Please pick or type a topic (e.g., RAG, Docker, SQL) to drill."},
                        )
                        return
                    style_desc = TOPIC_STYLE_PROMPTS.get(topic_style, TOPIC_STYLE_PROMPTS["concept_practical"])
                    resume_note = (
                        f'OPTIONAL CANDIDATE BACKGROUND (bridge 1–2 questions to this if natural; never invent facts):\n"""{resume_summary[:3000]}"""'
                        if (link_resume and resume_summary)
                        else "(Pure topic drill — do not assume specific past employers or resume projects.)"
                    )
                    intro_rule = (
                        f"- IMPORTANT (Q1): Question 1 MUST start with a warm, realistic interviewer greeting introducing yourself as the interviewer and asking the candidate to introduce themselves and share what they've been studying about '{topic or 'this topic'}'. Questions 2..{count} must then dive into the technical questions.\n"
                        if include_intro
                        else ""
                    )
                    strict_rule = (
                        "- STRICT STUDY-DOC RULE: Every technical question (Q2..QN) MUST be grounded strictly and exclusively in the concepts, definitions, workflows, and examples present in the provided STUDY DOCUMENT / NOTES above. Do NOT ask about outside concepts not covered in the document.\n"
                        if (strict_study_doc and subtopics)
                        else ""
                    )
                    system_prompt = (
                        f"You are a warm, sharp senior technical interviewer running a focused spoken mock interview specifically on '{topic or 'the provided study document'}'. "
                        "Return strictly valid JSON only."
                    )
                    prompt = f"""Generate {count} brand-new, realistic spoken interview questions to drill a candidate specifically on this topic.

TOPIC TO DRILL:
\"\"\"{topic or 'See study document below'}\"\"\"

STUDY DOCUMENT / SUBTOPICS / NOTES:
\"\"\"{subtopics or '(Cover the most important core concepts, trade-offs, and real-world failure modes for this topic.)'}\"\"\"

QUESTION STYLE: {style_desc}
DIFFICULTY: {diff_desc}
TARGET ANSWER LENGTH: ~{target_seconds} seconds spoken.

{resume_note}

DO NOT repeat or closely paraphrase these already-seen questions:
{avoid_block or '(none)'}

RULES:
{intro_rule}{strict_rule}- Every question MUST stay strictly focused on the requested topic and study notes.
- Keep questions natural to speak aloud (1–2 crisp sentences max).
- Write `sample` answers in clear, natural, confident spoken English (~{max(70, int(target_seconds * 1.8))}–{max(100, int(target_seconds * 2.2))} words) that teach the right mental model clearly.
- `cues` must be 3–4 short keyword chips (2–5 words each) the candidate can glance at near their webcam.
- `concepts` must be 3–4 checkable key points, each with a short `label` and 4–6 lowercase `terms`.

Return strictly a JSON object with this exact shape:
{{
  "packTitle": "Short descriptive title (e.g., RAG & Vector Search — Topic Drill)",
  "questions": [
    {{
      "category": "Short 2-3 word subtopic",
      "text": "The spoken interview question?",
      "cues": ["Short cue 1", "Short cue 2", "Short cue 3", "Short cue 4"],
      "structure": "1) Core idea -> 2) Practical example/trade-off -> 3) Failure mode or takeaway.",
      "tip": "One practical speaking tip for this question.",
      "sample": "A clear, natural spoken sample answer.",
      "concepts": [
        {{"label": "Key point 1", "terms": ["word1", "word2", "word3", "word4"]}}
      ]
    }}
  ]
}}
"""
                else:
                    if not resume_summary and not target_role and not job_desc:
                        self._send_json(
                            400,
                            {"ok": False, "error": "Please upload/paste a resume or enter a target role first."},
                        )
                        return

                    persona_desc = PERSONA_PROMPTS.get(persona, PERSONA_PROMPTS["hiring_manager"])
                    focus_desc = FOCUS_PROMPTS.get(focus, FOCUS_PROMPTS["balanced"])

                    system_prompt = (
                        f"You are {persona_desc}, conducting a spoken mock interview for the target role "
                        f"'{target_role or 'specified in the job description'}'. Return strictly valid JSON only."
                    )

                    intro_rule = (
                        f"- IMPORTANT (Q1): Question 1 MUST start with a warm, realistic interviewer greeting introducing yourself as the interviewer and asking the candidate to introduce themselves and walk through their background for '{target_role or 'this role'}'. Questions 2..{count} must then dive into tailored interview questions.\n"
                        if include_intro
                        else ""
                    )

                    prompt = f"""Generate {count} brand-new, realistic spoken interview questions tailored to this specific candidate's resume, target role, and interviewer persona.

CANDIDATE RESUME:
\"\"\"{resume_summary or '(No resume provided — ask general questions for the target role.)'}\"\"\"

TARGET JOB ROLE:
\"\"\"{target_role or '(Infer from job description)'}\"\"\"

JOB DESCRIPTION / EXTRA CONTEXT:
\"\"\"{job_desc or '(Not provided — use realistic industry expectations for the target role.)'}\"\"\"

INTERVIEW FOCUS: {focus_desc}
DIFFICULTY: {diff_desc}
TARGET ANSWER LENGTH: ~{target_seconds} seconds spoken.

DO NOT repeat or closely paraphrase these already-seen questions:
{avoid_block or '(none)'}

RULES:
{intro_rule}- Every question must sound natural when spoken aloud by a real interviewer (1–2 crisp sentences max).
- Directly reference specific projects, tools, or experiences from the candidate's resume where relevant.
- Write `sample` answers in simple, natural, confident spoken English (~{max(70, int(target_seconds * 1.8))}–{max(100, int(target_seconds * 2.2))} words) grounded ONLY in facts from the candidate's resume. NEVER invent fake companies, fake projects, or fake numbers.
- `cues` must be 3–4 short keyword chips (2–5 words each) the candidate can glance at near their webcam.
- `concepts` must be 3–4 checkable key points, each with a short `label` and 4–6 lowercase `terms`.

Return strictly a JSON object with this exact shape:
{{
  "packTitle": "Short descriptive title (e.g., AI Evaluation Engineer — Hiring Manager Mock)",
  "questions": [
    {{
      "category": "Short 2-3 word category",
      "text": "The spoken interview question?",
      "cues": ["Short cue 1", "Short cue 2", "Short cue 3", "Short cue 4"],
      "structure": "1) Step one -> 2) Step two -> 3) Step three.",
      "tip": "One encouraging, practical camera/speaking tip.",
      "sample": "A natural spoken sample answer grounded only in the candidate's resume.",
      "concepts": [
        {{"label": "Key point 1", "terms": ["word1", "word2", "word3", "word4"]}}
      ]
    }}
  ]
}}
"""
                raw = call_llm(
                    provider,
                    api_key,
                    prompt,
                    system_prompt=system_prompt,
                    temperature=0.7,
                    json_mode=True,
                    timeout=120,
                    base_url=base_url,
                    model=model,
                )
                parsed = extract_json_payload(raw)
                raw_qs = parsed.get("questions") if isinstance(parsed, dict) else parsed
                if not isinstance(raw_qs, list) or not raw_qs:
                    raise ValueError("AI returned an empty question list. Please try again.")

                ts = int(datetime.now().timestamp())
                normalized = []
                for idx, item in enumerate(raw_qs[:count]):
                    if isinstance(item, dict):
                        normalized.append(
                            normalize_generated_question(item, fallback_id=f"ai_{ts}_{idx + 1}", is_followup=False)
                        )
                if not normalized:
                    raise ValueError("Could not parse generated questions from AI response.")

                if include_intro and not re.search(
                    r"(welcome|hi|hello|introduc|about yourself|background)", normalized[0]["text"], re.I
                ):
                    subject = topic or "today's study topic" if mode == "topic" else (target_role or "this role")
                    intro_text = (
                        f"Hi, welcome to your mock interview! I'm your AI interviewer today. Before we dive into {subject}, could you briefly introduce yourself and tell me what you've been studying in this topic?"
                        if mode == "topic"
                        else f"Hi, welcome to today's interview for the {subject} role! I'm your AI interviewer. To kick things off, could you please introduce yourself and walk me through your background?"
                    )
                    intro_q = normalize_generated_question(
                        {
                            "category": "Welcome & Intro",
                            "text": intro_text,
                            "cues": ["Brief intro & role", "Relevant background", "What you studied", "Ready to dive in"],
                            "structure": "1) Present role/background -> 2) Key experience or study focus -> 3) What you want to highlight today.",
                            "tip": "Smile, look near the webcam lens, and keep your introduction crisp (45–60 seconds).",
                            "sample": f"Hi, thank you for having me! I'm a software engineer focusing on {subject}. Recently I've been strengthening my hands-on fundamentals and practical trade-offs in this area, and I'm excited to walk through the details with you today.",
                            "concepts": [
                                {"label": "Clear self-introduction", "terms": ["role", "engineer", "experience", "background"]},
                                {"label": "Connection to topic/role", "terms": ["focus", "studied", "project", "work"]},
                            ],
                        },
                        fallback_id=f"ai_{ts}_0",
                        is_followup=False,
                    )
                    normalized = [intro_q] + normalized[: max(0, count - 1)]

                pack_title = (
                    (parsed.get("packTitle") if isinstance(parsed, dict) else "")
                    or f"{topic or target_role or 'Custom'} Mock ({len(normalized)} Qs)"
                ).strip()
                self._send_json(200, {"ok": True, "packTitle": pack_title, "questions": normalized})
            except urllib.error.HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="ignore")[:300]
                self._send_json(502, {"ok": False, "error": f"Provider API error ({exc.code}): {err_body}"})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if self.path == "/api/ai-followup":
            try:
                body = self._read_json()
                provider = (body.get("provider") or "agy").lower()
                api_key = resolve_api_key(provider, body.get("apiKey", ""))
                base_url = (body.get("baseUrl") or "").strip()
                model = (body.get("model") or "").strip()
                err = ensure_provider_ready(provider, api_key, base_url, model)
                if err:
                    self._send_json(400, {"ok": False, "error": err})
                    return

                question = (body.get("question") or "").strip()
                transcript = (body.get("transcript") or "").strip()
                duration = body.get("duration", 0)
                target_role = (body.get("targetRole") or "").strip()
                persona = (body.get("persona") or "hiring_manager").strip()
                resume_summary = (body.get("resumeSummary") or "").strip()[:3000]
                job_desc = (body.get("jobDescription") or "").strip()[:2000]
                prev_qs = body.get("previousQuestions") or []
                prev_block = "\n".join(f"- {str(q)[:160]}" for q in prev_qs[-10:])

                if not transcript:
                    self._send_json(
                        400,
                        {"ok": False, "error": "Record or enter your answer first so the AI can follow up on what you said."},
                    )
                    return

                persona_desc = PERSONA_PROMPTS.get(persona, PERSONA_PROMPTS["hiring_manager"])
                system_prompt = (
                    f"You are {persona_desc} interviewing a candidate for '{target_role or 'their target role'}'. "
                    "Listen closely to what the candidate actually said and ask one natural, probing follow-up question. "
                    "Return strictly valid JSON only."
                )

                prompt = f"""The candidate just answered an interview question on camera. Generate ONE realistic, conversational follow-up question based DIRECTLY on what they said (dig deeper into a specific example they mentioned, challenge a trade-off, ask how they verified/measured it, or probe something left vague).

ORIGINAL QUESTION:
\"\"\"{question}\"\"\"

CANDIDATE'S SPOKEN ANSWER ({duration}s):
\"\"\"{transcript}\"\"\"

CANDIDATE RESUME:
\"\"\"{resume_summary}\"\"\"

TARGET ROLE & JD:
\"\"\"{target_role}\n{job_desc}\"\"\"

ALREADY ASKED QUESTIONS (do not repeat):
{prev_block or '(none)'}

Return strictly JSON:
{{
  "reaction": "A brief, natural 1-sentence spoken acknowledgement referencing something specific the candidate just said.",
  "category": "AI Follow-Up",
  "text": "One clear, crisp follow-up question?",
  "cues": ["Short cue 1", "Short cue 2", "Short cue 3", "Short cue 4"],
  "structure": "1) Direct answer -> 2) Concrete detail/trade-off -> 3) Verification or takeaway.",
  "tip": "One short, practical tip to nail this follow-up smoothly.",
  "sample": "A natural 45-60 second spoken answer grounded only in the candidate's real background.",
  "concepts": [
    {{"label": "Key point 1", "terms": ["word1", "word2", "word3", "word4"]}}
  ]
}}
"""
                raw = call_llm(
                    provider,
                    api_key,
                    prompt,
                    system_prompt=system_prompt,
                    temperature=0.65,
                    json_mode=True,
                    timeout=90,
                    base_url=base_url,
                    model=model,
                )
                parsed = extract_json_payload(raw)
                if not isinstance(parsed, dict):
                    raise ValueError("AI returned an unexpected format for follow-up.")

                ts = int(datetime.now().timestamp())
                q_obj = normalize_generated_question(parsed, fallback_id=f"ai_fu_{ts}", is_followup=True)
                reaction = str(parsed.get("reaction") or "Good point — let's dig a little deeper into that.").strip()
                q_obj["reaction"] = reaction
                q_obj["parentQuestion"] = question

                self._send_json(200, {"ok": True, "reaction": reaction, "question": q_obj})
            except urllib.error.HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="ignore")[:300]
                self._send_json(502, {"ok": False, "error": f"Provider API error ({exc.code}): {err_body}"})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if self.path == "/api/ai-session-report":
            try:
                body = self._read_json()
                provider = (body.get("provider") or "agy").lower()
                api_key = resolve_api_key(provider, body.get("apiKey", ""))
                base_url = (body.get("baseUrl") or "").strip()
                model = (body.get("model") or "").strip()
                err = ensure_provider_ready(provider, api_key, base_url, model)
                if err:
                    self._send_json(400, {"ok": False, "error": err})
                    return

                target_role = (body.get("targetRole") or "Target Role").strip()
                persona = (body.get("persona") or "hiring_manager").strip()
                answers = body.get("answers") or []
                if not answers:
                    self._send_json(400, {"ok": False, "error": "Answer at least one question before generating a Hiring Report."})
                    return

                transcript_block = []
                for idx, a in enumerate(answers[:12], start=1):
                    transcript_block.append(
                        f"Q{idx} ({a.get('category', 'General')}): {a.get('question', '')}\n"
                        f"Answer ({a.get('duration', 0)}s, {a.get('wpm', 0)} WPM, {a.get('fillers', 0)} fillers, local score {a.get('score', 0)}/100):\n"
                        f"{str(a.get('transcript', ''))[:800]}"
                    )

                persona_desc = PERSONA_PROMPTS.get(persona, PERSONA_PROMPTS["hiring_manager"])
                system_prompt = f"You are {persona_desc} writing an honest, constructive post-interview debrief report. Return strictly valid JSON only."
                prompt = f"""Write a concise Hiring Verdict Report for this mock interview session.

TARGET ROLE: {target_role}
QUESTIONS & SPOKEN ANSWERS:
{chr(10).join(transcript_block)}

Return strictly JSON:
{{
  "verdict": "Strong Hire | Hire | Lean Hire | Needs Practice",
  "overallScore": 78,
  "summary": "2-3 sentence honest summary of how the candidate came across overall.",
  "topStrengths": ["Strength 1", "Strength 2", "Strength 3"],
  "topImprovements": ["Actionable fix 1", "Actionable fix 2", "Actionable fix 3"],
  "nextDrill": "One specific 10-minute practice drill to do before the next mock."
}}
"""
                raw = call_llm(
                    provider,
                    api_key,
                    prompt,
                    system_prompt=system_prompt,
                    temperature=0.35,
                    json_mode=True,
                    timeout=90,
                    base_url=base_url,
                    model=model,
                )
                parsed = extract_json_payload(raw)
                if not isinstance(parsed, dict):
                    raise ValueError("Unexpected hiring report response.")
                self._send_json(200, {"ok": True, "report": parsed})
            except urllib.error.HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="ignore")[:300]
                self._send_json(502, {"ok": False, "error": f"Provider API error ({exc.code}): {err_body}"})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        self._send_json(404, {"ok": False, "error": "Not found"})

    def log_message(self, format, *args):
        pass


def main():
    USER_DIR.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer((HOST, PORT), PracticeHandler)
    print(f"SpeakReady Studio running at http://localhost:{PORT}", flush=True)
    print("Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down SpeakReady Studio.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

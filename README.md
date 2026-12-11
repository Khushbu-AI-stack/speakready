# SpeakReady — Universal AI Video Interview Practice Studio

A calm, local-first AI video interview studio where **anyone can upload their resume (PDF/TXT/MD), enter any target job role or study topic, and practice on camera** with live speech transcription, spoken AI interviewer voice, dynamic follow-up probing, objective 4-axis rubric grading, and an end-of-session hiring verdict report.

> ### 🚀 [Launch Live Mock Studio in Your Browser →](https://khushbu-ai-stack.github.io/speakready/)
> **Try it immediately with zero install!** Works directly on GitHub Pages (camera, mic, live captions, pace/filler scoring, starter packs, PDF/TXT resume upload, Topic Drill, and free Gemini / OpenAI BYOK AI).  
> Want zero-key local AI CLIs (`agy`, `claude`, `kiro-cli`) and native macOS voices? Run `bash setup.sh` locally below.

![SpeakReady Warm Studio Dashboard](./assets/studio-preview.png)

> **100% Local & Private:** Your webcam recordings stay inside your browser and are never uploaded. Your practice history and `.env` live locally under `user/` and are excluded from Git.

---

## Quick Start

```bash
git clone https://github.com/Khushbu-AI-stack/speakready.git
cd speakready
bash setup.sh
```

That's it! `setup.sh` checks Python 3.9+ and `pdftotext`, auto-detects any installed local AI CLI (`agy`, `claude`, `kiro-cli`), prepares `.env`, and opens **`http://127.0.0.1:8765`**.

### Setup flags
| Flag | Effect |
|---|---|
| `--provider agy\|claude\|kiro\|gemini\|openai` | Choose your default AI engine |
| `--port 8765` | Run on a custom local port |
| `--no-start` | Configure `.env` without starting the server |
| `--no-open` | Start the server without opening a browser tab |
| `--check` | Check prerequisites only |

---

## What It Does

1. **Upload Any Resume (`.pdf`, `.txt`, `.md`) + Any Target Role**
   - Extracts selectable resume text locally via `pdftotext` (no external upload).
   - Pick an **Interviewer Persona** (*Hiring Manager*, *Strict Technical Deep-Diver*, *Recruiter Screen*, *Startup Founder*) and **Focus** (*Balanced Mix*, *Resume Defense / Anti-Blank-Out*, *Technical Deep-Dive*, *System/Case Design*, *Behavioral STAR*).
2. **Topic Drill Mode (No Resume Needed)**
   - Just learned a new topic like **RAG**, **LangGraph**, **Docker**, **SQL**, or **System Design**? Click **📚 Topic Drill**, pick a quick preset chip or paste your study notes, choose a style (*Concept + Practical*, *Design Scenarios*, *Debugging & Failure Modes*, *Rapid-Fire*), and practice spoken answers immediately.
3. **Pre-Interview Resume-vs-Role Gap Analysis**
   - Before you record, see your **Strong Matches**, **Likely Interview Grill Areas** (resume bullets interviewers will probe), **Gaps to Brush Up**, and a tailored prep strategy.
3. **Camera, Voice & Live Transcript Stage**
   - Eye-level webcam cues, prep countdown, 45/60/90s pace bar, live speech-to-text captions, and natural macOS voice TTS (`say` + `afconvert`) with browser fallback.
   - Tracks speaking pace (WPM), filler words (`um`, `uh`, `like`, `actually`...), duration, and concept coverage completely offline.
4. **Live AI Follow-Up Probing**
   - After you finish speaking, the AI interviewer reacts to what you actually said and asks a tailored follow-up question aloud.
5. **Objective 4-Axis Rubric Coach & Grounded Rewrite**
   - Grades every spoken answer across **Structure & Clarity**, **Role/Technical Depth**, **Evidence & Grounding**, and **Delivery & Pace** (each `/10` + overall `/100`), plus an upgraded spoken version grounded strictly in your real resume facts.
6. **End-of-Session Hiring Verdict Report**
   - Generates a **Hiring Verdict** (*Strong Hire / Hire / Lean Hire / Needs Practice*), top strengths, top improvements, next 10-minute drill, and 1-click Markdown copy.

---

## Supported AI Backends

Zero Python package installs required (100% Python standard library):

| Provider | API Key Needed? | How to Configure |
|---|---|---|
| **Antigravity CLI (`agy`)** | No | Sign in to `agy`; auto-detected by `setup.sh` |
| **Claude Code (`claude`)** | No | Sign in to `claude`; auto-detected by `setup.sh` |
| **Kiro CLI (`kiro-cli`)** | No | Sign in to `kiro-cli`; auto-detected by `setup.sh` |
| **Google Gemini** | Free key | Set `GEMINI_API_KEY` in `.env` or Settings UI |
| **OpenAI / Groq / Ollama** | Key (or none for Ollama) | Set `OPENAI_BASE_URL`, `OPENAI_MODEL`, `OPENAI_API_KEY` in `.env` or Settings UI |

See [.env.example](.env.example) for Groq and Ollama examples.

---

## Verify & Run Tests

```bash
bash setup.sh --check
python3 -m unittest discover -s tests -v
```

---

## License

Released under the [MIT License](LICENSE).

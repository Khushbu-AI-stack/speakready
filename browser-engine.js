/**
 * SpeakReady Static Browser Engine (GitHub Pages Fallback)
 *
 * When SpeakReady runs locally via `server.py`, all /api/* calls go to Python
 * (supporting zero-key local CLIs like agy/claude/kiro, pdftotext, and macOS voices).
 * When hosted statically on GitHub Pages (no Python server), this lightweight engine
 * handles session history (localStorage), TXT/MD/PDF resume parsing, and direct
 * browser calls to Google Gemini or OpenAI-compatible APIs (Groq/OpenAI).
 */
(() => {
  "use strict";

  const LOCAL_SESSIONS_KEY = "speakready_static_sessions_v2";
  const PERSONAS = {
    hiring_manager: "an experienced Hiring Manager assessing practical execution, clarity, ownership, and role fit",
    recruiter: "a warm, sharp Technical Recruiter focused on background, motivation, and communication clarity",
    technical: "a senior Technical Interviewer probing system thinking, debugging, trade-offs, and hands-on depth",
    founder: "an early-stage Startup Founder focused on ownership, speed, ambiguity handling, and measurable impact",
  };

  function loadLocalSessions() {
    try {
      const list = JSON.parse(localStorage.getItem(LOCAL_SESSIONS_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function saveLocalSession(payload) {
    const list = loadLocalSessions();
    const entry = {
      id: `sess_${Date.now()}`,
      timestamp: new Date().toISOString().slice(0, 19),
      packName: payload.packName || "Practice Session",
      mode: payload.mode || "guided",
      avgScore: payload.avgScore || 0,
      completedCount: payload.completedCount || 0,
      totalCount: payload.totalQuestions || payload.totalCount || 0,
      avgWpm: payload.avgWpm || 0,
      totalFillers: payload.totalFillers || 0,
      answers: payload.answers || [],
    };
    list.unshift(entry);
    localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(list.slice(0, 30)));
    return { ok: true, session: entry };
  }

  function extractJson(raw) {
    let text = String(raw || "").trim();
    if (text.startsWith("```")) {
      const lines = text.split("\n");
      if (lines[0].startsWith("```")) lines.shift();
      if (lines.length && lines[lines.length - 1].trim() === "```") lines.pop();
      text = lines.join("\n").trim();
    }
    try {
      return JSON.parse(text);
    } catch {
      const s = text.indexOf("{");
      const e = text.lastIndexOf("}");
      if (s !== -1 && e > s) return JSON.parse(text.slice(s, e + 1));
      throw new Error("AI returned non-JSON output. Please try again.");
    }
  }

  let cachedGroqModel = "";

  async function discoverGroqModel(base, key) {
    if (cachedGroqModel) return cachedGroqModel;
    const resp = await fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!resp.ok) return "";
    const payload = await resp.json();
    const ids = (payload.data || [])
      .map((m) => String(m.id || ""))
      .filter((id) => id && !/(whisper|tts|orpheus|guard|safeguard|embed|vision-preview)/i.test(id));
    if (!ids.length) return "";
    const preferred = [
      "llama-3.3-70b-versatile",
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
      "qwen/qwen3-32b",
      "meta-llama/llama-4-scout-17b-16e-instruct",
      "llama-3.1-8b-instant",
    ];
    const match = preferred.find((p) => ids.includes(p)) || ids[0];
    cachedGroqModel = match;
    return match;
  }

  async function callBrowserLLM({ provider, apiKey, baseUrl, model, systemPrompt, prompt, temperature = 0.5 }) {
    const prov = (provider || "gemini").toLowerCase();
    if (prov === "agy" || prov === "claude" || prov === "kiro") {
      throw new Error(
        `Local CLI '${prov}' only runs when you start SpeakReady locally (bash setup.sh). On GitHub Pages, switch Provider to Groq (free key at console.groq.com/keys) or Google Gemini.`
      );
    }
    const key = (apiKey || "").trim();
    const isGroq = prov === "groq" || key.startsWith("gsk_");
    if (isGroq || prov === "openai") {
      const base = isGroq
        ? "https://api.groq.com/openai/v1"
        : (baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
      if (!key && !base.includes("localhost") && !base.includes("127.0.0.1")) {
        throw new Error(
          isGroq
            ? "Please enter a free Groq API key (get one at console.groq.com/keys)."
            : "Please enter an OpenAI or Groq API key (or switch to free Groq / Gemini)."
        );
      }
      let chosenModel = isGroq
        ? (model && !model.startsWith("gpt-") && !model.startsWith("gemini-")
            ? model.trim()
            : cachedGroqModel || "llama-3.3-70b-versatile")
        : (model || "gpt-4o-mini").trim();

      const doChat = async (targetModel, useJsonFormat = true) => {
        const body = {
          model: targetModel,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt },
          ],
          temperature,
        };
        if (useJsonFormat) body.response_format = { type: "json_object" };
        return fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(key ? { Authorization: `Bearer ${key}` } : {}),
          },
          body: JSON.stringify(body),
        });
      };

      let resp = await doChat(chosenModel, true);
      if (isGroq && (resp.status === 404 || resp.status === 400)) {
        const errPreview = await resp.clone().text();
        if (resp.status === 404 || /model_not_found|does not exist/i.test(errPreview)) {
          cachedGroqModel = "";
          const discovered = await discoverGroqModel(base, key);
          if (discovered && discovered !== chosenModel) {
            chosenModel = discovered;
            resp = await doChat(chosenModel, true);
          }
        }
        if (resp.status === 400) {
          resp = await doChat(chosenModel, false);
        }
      }
      if (!resp.ok) {
        const err = await resp.text();
        throw new Error(`${isGroq ? "Groq" : "Provider"} API error (${resp.status}): ${err.slice(0, 220)}`);
      }
      const data = await resp.json();
      return data.choices?.[0]?.message?.content || "";
    }

    if (!key) {
      throw new Error("Please paste a free Google Gemini API key (get one at aistudio.google.com/apikey) to generate live AI questions on GitHub Pages.");
    }
    const chosenModel = (model || "gemini-2.5-flash").trim();
    const isVertexExpress = key.startsWith("AQ.");
    const url = isVertexExpress
      ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${chosenModel}:generateContent?key=${encodeURIComponent(key)}`
      : `https://generativelanguage.googleapis.com/v1beta/models/${chosenModel}:generateContent?key=${encodeURIComponent(key)}`;
    const bodyPayload = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature, responseMimeType: "application/json" },
    };
    if (systemPrompt) {
      bodyPayload.systemInstruction = { parts: [{ text: systemPrompt }] };
    }
    let resp;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
    } catch (netErr) {
      if (isVertexExpress) {
        throw new Error(
          "Your AQ... key is a Vertex AI Express key, which Google blocks from browser-only (GitHub Pages) requests via CORS. Use a standard AIza... key from aistudio.google.com/apikey, or run SpeakReady locally (bash start.sh) where both agy CLI and AQ keys work!"
        );
      }
      throw new Error(`Network/CORS error calling Gemini API: ${netErr.message || "Failed to fetch"}`);
    }
    if (!resp.ok) {
      const err = await resp.text();
      throw new Error(`Gemini API error (${resp.status}): ${err.slice(0, 220)}`);
    }
    const data = await resp.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  }

  let pdfjsReady = null;
  async function loadPdfJs() {
    if (window.pdfjsLib) return window.pdfjsLib;
    if (!pdfjsReady) {
      pdfjsReady = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js";
        script.onload = () => {
          if (window.pdfjsLib) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc =
              "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
            resolve(window.pdfjsLib);
          } else {
            reject(new Error("Could not initialize PDF reader."));
          }
        };
        script.onerror = () => reject(new Error("Could not load browser PDF reader. Paste your resume text or upload a .txt/.md file."));
        document.head.appendChild(script);
      });
    }
    return pdfjsReady;
  }

  async function parseResumeInBrowser(file) {
    const name = file.name || "resume.txt";
    const lower = name.toLowerCase();
    let text = "";
    if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".markdown")) {
      text = (await file.text()).trim();
    } else if (lower.endsWith(".pdf")) {
      const pdfjs = await loadPdfJs();
      const buf = await file.arrayBuffer();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
      const pages = [];
      for (let i = 1; i <= Math.min(doc.numPages, 25); i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        pages.push(content.items.map((it) => it.str).join(" "));
      }
      text = pages.join("\n").replace(/[ \t]+/g, " ").trim();
    } else {
      throw new Error("Unsupported file type. Upload a .pdf, .txt, or .md resume.");
    }
    if (text.length < 40) {
      throw new Error("Could not extract enough selectable text. Please paste your resume text directly.");
    }
    return { ok: true, filename: name, text, charCount: text.length, wordCount: text.split(/\s+/).length };
  }

  function normalizeQuestion(item, fallbackId, isFollowUp = false) {
    const text = String(item.text || "").trim();
    if (!text) throw new Error("Generated question missing text.");
    const cues = (item.cues || []).map((c) => String(c).trim()).filter(Boolean).slice(0, 5);
    const concepts = (item.concepts || [])
      .filter((c) => c && c.label && Array.isArray(c.terms) && c.terms.length)
      .slice(0, 5)
      .map((c) => ({ label: String(c.label).trim(), terms: c.terms.map((t) => String(t).toLowerCase()) }));
    return {
      id: String(item.id || fallbackId),
      category: String(item.category || (isFollowUp ? "AI Follow-Up" : "AI Tailored")).trim(),
      text,
      cues: cues.length ? cues : ["Direct answer", "Concrete example", "Trade-off or impact"],
      structure: String(item.structure || "1) Direct answer -> 2) Concrete example -> 3) Takeaway.").trim(),
      tip: String(item.tip || "Look near your webcam lens and speak steadily in 2–3 clear points.").trim(),
      sample: String(item.sample || "").trim(),
      concepts,
      aiGenerated: true,
      isFollowUp,
    };
  }

  async function handleStaticPost(endpoint, body) {
    if (endpoint === "/api/sessions") {
      return saveLocalSession(body);
    }

    const personaDesc = PERSONAS[body.persona] || PERSONAS.hiring_manager;

    if (endpoint === "/api/ai-gap-analysis") {
      const raw = await callBrowserLLM({
        ...body,
        temperature: 0.3,
        systemPrompt: `You are ${personaDesc}. Analyze a candidate's resume against their target role concisely. Return strictly valid JSON only.`,
        prompt: `Compare this resume against the target role. Ground every point strictly in the resume.\n\nRESUME:\n"""${(body.resumeSummary || "").slice(0, 8000)}"""\n\nTARGET ROLE: ${body.targetRole || "See JD"}\nJD: ${(body.jobDescription || "").slice(0, 3000)}\n\nReturn strictly JSON:\n{"strongMatches":["..."],"grillAreas":["..."],"gapsToPrepare":["..."],"prepStrategy":"..."}`,
      });
      const parsed = extractJson(raw);
      return { ok: true, analysis: parsed };
    }

    if (endpoint === "/api/ai-generate-questions") {
      const count = Math.max(1, Math.min(12, Number(body.count) || 5));
      const isTopic = body.mode === "topic";
      const strictStudyDoc = Boolean(body.strictStudyDoc);
      const includeIntro = body.includeIntro !== false;
      const studyNotes = String(body.subtopics || "").slice(0, 12000);
      const introRule = includeIntro
        ? `\n- IMPORTANT (Q1): Question 1 MUST start with a warm, realistic interviewer greeting introducing yourself as the interviewer and asking the candidate to introduce themselves (and briefly mention their experience or what they just studied about ${isTopic ? body.topic || "this topic" : body.targetRole || "this role"}). Questions 2..${count} must then dive into the technical/interview questions.`
        : "";
      const strictRule =
        isTopic && strictStudyDoc && studyNotes
          ? "\n- STRICT STUDY-DOC RULE: Every technical question (Q2..QN) MUST come strictly and exclusively from the concepts, definitions, workflows, and examples inside the provided STUDY DOCUMENT / NOTES below. Do NOT ask about external topics not mentioned in the notes."
          : "";
      const systemPrompt = isTopic
        ? `You are a warm, sharp senior technical interviewer running a focused spoken mock specifically on '${body.topic || "the uploaded study notes"}'. Return strictly valid JSON only.`
        : `You are ${personaDesc} conducting a spoken mock interview for '${body.targetRole || "the target role"}'. Return strictly valid JSON only.`;
      const prompt = isTopic
        ? `Generate ${count} realistic spoken interview questions strictly on topic "${body.topic || "the provided study document"}".\nSTUDY DOCUMENT / NOTES:\n"""${studyNotes || "(core concepts, trade-offs, failure modes)"}"""\nSTYLE: ${body.topicStyle || "concept_practical"}\nDIFFICULTY: ${body.difficulty || "standard"}\nTARGET LENGTH: ~${body.targetSeconds || 60}s spoken.\n${body.linkResume && body.resumeSummary ? `OPTIONAL RESUME CONTEXT: ${body.resumeSummary.slice(0, 2500)}` : ""}${introRule}${strictRule}\nReturn JSON: {"packTitle":"...","questions":[{"category":"...","text":"...?","cues":["..."],"structure":"...","tip":"...","sample":"...","concepts":[{"label":"...","terms":["..."]}]}]}`
        : `Generate ${count} realistic spoken interview questions tailored to this candidate.\nRESUME:\n"""${(body.resumeSummary || "").slice(0, 8000)}"""\nTARGET ROLE: ${body.targetRole || "See JD"}\nJD: ${(body.jobDescription || "").slice(0, 3000)}\nFOCUS: ${body.focus || "balanced"}\nDIFFICULTY: ${body.difficulty || "standard"}\nTARGET LENGTH: ~${body.targetSeconds || 60}s spoken.${introRule}\nGround sample answers ONLY in resume facts—never invent employers or metrics.\nReturn JSON: {"packTitle":"...","questions":[{"category":"...","text":"...?","cues":["..."],"structure":"...","tip":"...","sample":"...","concepts":[{"label":"...","terms":["..."]}]}]}`;
      const raw = await callBrowserLLM({ ...body, temperature: 0.7, systemPrompt, prompt });
      const parsed = extractJson(raw);
      const ts = Math.floor(Date.now() / 1000);
      let questions = (parsed.questions || []).slice(0, count).map((q, i) => normalizeQuestion(q, `ai_${ts}_${i + 1}`, false));
      if (includeIntro && questions.length && !/(welcome|hi|hello|introduc|about yourself|background)/i.test(questions[0].text)) {
        const subject = isTopic ? (body.topic || "today's study topic") : (body.targetRole || "this role");
        const introQ = normalizeQuestion(
          {
            category: "Welcome & Intro",
            text: isTopic
              ? `Hi, welcome to your mock interview! I'm your AI interviewer today. Before we dive into ${subject}, could you briefly introduce yourself and tell me what you've been studying in this topic?`
              : `Hi, welcome to today's interview for the ${subject} role! I'm your AI interviewer. To kick things off, could you please introduce yourself and walk me through your background?`,
            cues: ["Brief intro & role", "Relevant background", "Key focus / what you studied", "Ready to dive in"],
            structure: "1) Present role/background -> 2) Key experience or study focus -> 3) What you want to highlight today.",
            tip: "Smile, look near the webcam lens, and keep your introduction crisp (45–60 seconds).",
            sample: `Hi, thank you for having me! I'm a software engineer focusing on ${subject}. Recently I've been strengthening my hands-on fundamentals and practical trade-offs in this area, and I'm excited to walk through the details with you today.`,
            concepts: [
              { label: "Clear self-introduction", terms: ["role", "engineer", "experience", "background"] },
              { label: "Connection to topic/role", terms: ["focus", "studied", "project", "work"] },
            ],
          },
          `ai_${ts}_0`,
          false
        );
        questions = [introQ, ...questions.slice(0, Math.max(0, count - 1))];
      }
      return { ok: true, packTitle: parsed.packTitle || `${body.topic || body.targetRole || "Custom"} Mock`, questions };
    }

    if (endpoint === "/api/ai-followup") {
      const raw = await callBrowserLLM({
        ...body,
        temperature: 0.65,
        systemPrompt: `You are ${personaDesc}. React warmly to what the candidate just said and ask one sharp probing follow-up question. Return strictly valid JSON only.`,
        prompt: `ORIGINAL QUESTION: ${body.question}\nSPOKEN ANSWER (${body.duration || 45}s): """${body.transcript}"""\nTARGET ROLE: ${body.targetRole || ""}\nRESUME: ${(body.resumeSummary || "").slice(0, 2500)}\nReturn JSON: {"reaction":"1-sentence warm reaction","category":"AI Follow-Up","text":"Follow-up question?","cues":["..."],"structure":"...","tip":"...","sample":"...","concepts":[{"label":"...","terms":["..."]}]}`,
      });
      const parsed = extractJson(raw);
      const q = normalizeQuestion(parsed, `ai_fu_${Date.now()}`, true);
      q.reaction = String(parsed.reaction || "Good point — let's dig a bit deeper.").trim();
      return { ok: true, reaction: q.reaction, question: q };
    }

    if (endpoint === "/api/ai-feedback") {
      const raw = await callBrowserLLM({
        ...body,
        temperature: 0.4,
        systemPrompt: `You are ${personaDesc} grading a spoken interview answer with an objective 4-dimension rubric. Return strictly valid JSON only.`,
        prompt: `TARGET ROLE: ${body.targetRole || "General"}\nQUESTION: ${body.question}\nTRANSCRIPT (${body.duration || 0}s, target ${body.targetSeconds || 60}s): """${body.transcript}"""\nRESUME: ${(body.resumeSummary || "").slice(0, 2500)}\nScore each 1-10 (structure, depth, grounding, delivery) and overall 0-100.\nReturn JSON: {"overallScore":80,"scores":{"structure":8,"depth":8,"grounding":8,"delivery":8},"strengths":["..."],"improvements":["..."],"rewrite":"Natural 50s spoken rewrite using only real facts","followupQuestion":"One likely follow-up?"}`,
      });
      const parsed = extractJson(raw);
      return { ok: true, rubric: parsed, feedback: `Rubric Score: ${parsed.overallScore ?? "—"}/100` };
    }

    if (endpoint === "/api/ai-session-report") {
      const block = (body.answers || [])
        .map((a, i) => `Q${i + 1}: ${a.question}\nAnswer (${a.duration}s, ${a.wpm} WPM, score ${a.score}/100): ${a.transcript}`)
        .join("\n\n");
      const raw = await callBrowserLLM({
        ...body,
        temperature: 0.35,
        systemPrompt: `You are ${personaDesc} writing a constructive post-interview debrief report. Return strictly valid JSON only.`,
        prompt: `TARGET ROLE: ${body.targetRole || "Target Role"}\nANSWERS:\n${block}\nReturn JSON: {"verdict":"Strong Hire | Hire | Lean Hire | Needs Practice","overallScore":80,"summary":"2-3 sentence summary","topStrengths":["..."],"topImprovements":["..."],"nextDrill":"One specific 10-minute practice drill"}`,
      });
      const parsed = extractJson(raw);
      return { ok: true, report: parsed };
    }

    throw new Error(`Endpoint ${endpoint} is not supported in static browser mode.`);
  }

  function normalizeStudyUrl(rawUrl) {
    const trimmed = String(rawUrl || "").trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      throw new Error("Please enter a valid https:// URL (e.g., a GitHub .md file link).");
    }
    const ghBlob = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i);
    if (ghBlob) {
      return `https://raw.githubusercontent.com/${ghBlob[1]}/${ghBlob[2]}/${ghBlob[3]}`;
    }
    const ghTree = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/]+)\/?(.*)$/i);
    if (ghTree) {
      const sub = ghTree[4] ? `${ghTree[4].replace(/\/+$/, "")}/README.md` : "README.md";
      return `https://raw.githubusercontent.com/${ghTree[1]}/${ghTree[2]}/${ghTree[3]}/${sub}`;
    }
    return trimmed;
  }

  async function fetchStudyUrlInBrowser(rawUrl) {
    const fetchUrl = normalizeStudyUrl(rawUrl);
    let resp;
    try {
      resp = await fetch(fetchUrl);
    } catch {
      throw new Error("Could not fetch that URL from the browser (CORS blocked). Use a public GitHub .md / raw link or upload the file directly.");
    }
    if (!resp.ok) {
      throw new Error(`Could not load link (HTTP ${resp.status}). Check that the file is public.`);
    }
    const rawText = (await resp.text()).trim();
    const cleaned = rawText
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (cleaned.length < 40) {
      throw new Error("The link did not contain enough readable study text.");
    }
    const parts = fetchUrl.split("/").filter(Boolean);
    const tail = parts[parts.length - 1] || "study-notes.md";
    const parent = parts.length >= 2 ? parts[parts.length - 2] : "";
    const suggestedTitle =
      /^readme\.md$/i.test(tail) && parent
        ? parent.replace(/^\d+[-_]/, "").replace(/[-_]+/g, " ")
        : tail.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
    return {
      ok: true,
      url: fetchUrl,
      title: suggestedTitle.trim() || "Study Notes",
      text: cleaned.slice(0, 14000),
      wordCount: cleaned.split(/\s+/).length,
    };
  }

  window.SpeakReadyBrowserEngine = {
    loadLocalSessions,
    parseResumeInBrowser,
    fetchStudyUrlInBrowser,
    handleStaticPost,
  };
})();

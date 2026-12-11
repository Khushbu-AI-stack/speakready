(() => {
  "use strict";

  // ---------------------------------------------------------------------------
  // State & Settings
  // ---------------------------------------------------------------------------
  const STORAGE_SETTINGS_KEY = "speakready_settings_v2";
  const STORAGE_CUSTOM_QS_KEY = "speakready_custom_qs_v2";
  const STORAGE_AI_PACKS_KEY = "speakready_ai_packs_v2";
  const STORAGE_PROFILE_KEY = "speakready_profile_v2";
  const CLI_PROVIDERS = new Set(["agy", "claude", "kiro"]);

  const DEFAULT_PROFILE = {
    resumeFilename: "",
    resumeSummary: "",
    targetRole: "",
    persona: "hiring_manager",
    jobDescription: "",
    lastTopic: "",
    lastSubtopics: "",
  };

  const defaultSettings = {
    voiceURI: "",
    voiceRate: 1.05,
    prepSeconds: 10,
    targetSeconds: 60,
    autoSpeak: true,
    handsFree: false,
    aiProvider: "agy",
    aiApiKey: "",
    aiBaseUrl: "",
    aiModel: "",
  };

  let settings = loadSettings();
  let userProfile = loadUserProfile();
  let serverAiKeys = { agy: false, claude: false, kiro: false, gemini: false, openai: false };
  let isStaticMode = false;
  let lastHiringReportMd = "";
  let activeBuilderMode = "resume"; // resume | topic
  let packs = deepClone(window.QUESTION_PACKS);
  mergeSavedAiPacks();
  mergeCustomQuestions();

  let currentPackId = "warmup_general";
  let currentMode = "guided"; // guided | cue | exam
  let currentIndex = 0;

  // Per-question recorded attempt data (in-memory for current session)
  // shape: { [questionId]: { attempts, blobUrl, duration, transcript, analysis, aiFeedback } }
  let sessionAnswers = {};

  // Media & Recording state
  let mediaStream = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let isRecording = false;
  let isCountingDown = false;
  let countdownInterval = null;
  let recordTimerInterval = null;
  let recordStartTime = 0;
  let elapsedSeconds = 0;
  let showingPlayback = false;

  // Audio meter
  let audioCtx = null;
  let analyser = null;
  let micAnimFrame = null;

  // Speech Recognition
  const SpeechRecognitionAPI =
    window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let recognition = null;
  let finalTranscript = "";
  let interimTranscript = "";

  // Speech Synthesis & Local TTS Audio
  let availableVoices = [];
  let serverVoices = [];
  let activeAudio = null;
  let activeAudioUrl = null;
  let activeUtterance = null;
  let speakRequestId = 0;

  // ---------------------------------------------------------------------------
  // DOM References
  // ---------------------------------------------------------------------------
  const el = {
    packSelect: document.getElementById("packSelect"),
    modeSelect: document.getElementById("modeSelect"),
    aiGenBtn: document.getElementById("aiGenBtn"),
    topicDrillBtn: document.getElementById("topicDrillBtn"),
    addQuestionBtn: document.getElementById("addQuestionBtn"),
    historyBtn: document.getElementById("historyBtn"),
    settingsBtn: document.getElementById("settingsBtn"),

    liveVideo: document.getElementById("liveVideo"),
    playbackVideo: document.getElementById("playbackVideo"),
    cameraPlaceholder: document.getElementById("cameraPlaceholder"),
    enableCameraBtn: document.getElementById("enableCameraBtn"),
    heroBuildMockBtn: document.getElementById("heroBuildMockBtn"),
    heroTopicDrillBtn: document.getElementById("heroTopicDrillBtn"),
    countdownOverlay: document.getElementById("countdownOverlay"),
    countdownNumber: document.getElementById("countdownNumber"),
    skipPrepBtn: document.getElementById("skipPrepBtn"),
    stageBadge: document.getElementById("stageBadge"),
    stageBadgeText: document.getElementById("stageBadgeText"),
    timerOverlay: document.getElementById("timerOverlay"),
    timerText: document.getElementById("timerText"),
    timerTarget: document.getElementById("timerTarget"),
    micMeterFill: document.getElementById("micMeterFill"),
    topCueOverlay: document.getElementById("topCueOverlay"),

    paceBarFill: document.getElementById("paceBarFill"),
    paceHintText: document.getElementById("paceHintText"),
    paceMaxLabel: document.getElementById("paceMaxLabel"),

    prevBtn: document.getElementById("prevBtn"),
    nextBtn: document.getElementById("nextBtn"),
    recordBtn: document.getElementById("recordBtn"),
    recordBtnLabel: document.getElementById("recordBtnLabel"),
    stopBtn: document.getElementById("stopBtn"),
    rerecordBtn: document.getElementById("rerecordBtn"),
    toggleViewBtn: document.getElementById("toggleViewBtn"),
    downloadVideoBtn: document.getElementById("downloadVideoBtn"),

    transcriptBox: document.getElementById("transcriptBox"),
    speechSupportTag: document.getElementById("speechSupportTag"),
    liveWordCount: document.getElementById("liveWordCount"),
    reanalyzeBtn: document.getElementById("reanalyzeBtn"),

    questionProgress: document.getElementById("questionProgress"),
    questionCategory: document.getElementById("questionCategory"),
    aiBadge: document.getElementById("aiBadge"),
    attemptBadge: document.getElementById("attemptBadge"),
    aiReactionBox: document.getElementById("aiReactionBox"),
    questionText: document.getElementById("questionText"),
    speakQuestionBtn: document.getElementById("speakQuestionBtn"),
    stopSpeakBtn: document.getElementById("stopSpeakBtn"),
    aiWave: document.getElementById("aiWave"),
    handsFreeToggle: document.getElementById("handsFreeToggle"),
    handsFreeBanner: document.getElementById("handsFreeBanner"),
    handsFreeText: document.getElementById("handsFreeText"),
    handsFreeFollowUpBtn: document.getElementById("handsFreeFollowUpBtn"),
    handsFreeNextNowBtn: document.getElementById("handsFreeNextNowBtn"),
    handsFreeStayBtn: document.getElementById("handsFreeStayBtn"),
    autoSpeakToggle: document.getElementById("autoSpeakToggle"),

    tabBtns: document.querySelectorAll(".tab-btn"),
    tabPanels: document.querySelectorAll(".tab-panel"),
    feedbackTabScore: document.getElementById("feedbackTabScore"),
    completedCountBadge: document.getElementById("completedCountBadge"),
    totalCountBadge: document.getElementById("totalCountBadge"),

    examHiddenNotice: document.getElementById("examHiddenNotice"),
    prepContent: document.getElementById("prepContent"),
    cueChips: document.getElementById("cueChips"),
    structureHint: document.getElementById("structureHint"),
    sampleAnswerBlock: document.getElementById("sampleAnswerBlock"),
    toggleSampleBtn: document.getElementById("toggleSampleBtn"),
    sampleAnswerText: document.getElementById("sampleAnswerText"),
    speakingTipText: document.getElementById("speakingTipText"),

    feedbackEmpty: document.getElementById("feedbackEmpty"),
    feedbackContent: document.getElementById("feedbackContent"),
    scoreRing: document.getElementById("scoreRing"),
    overallScoreNum: document.getElementById("overallScoreNum"),
    scoreVerdict: document.getElementById("scoreVerdict"),
    scoreSubtext: document.getElementById("scoreSubtext"),
    metricDuration: document.getElementById("metricDuration"),
    metricDurationNote: document.getElementById("metricDurationNote"),
    metricWpm: document.getElementById("metricWpm"),
    metricWpmNote: document.getElementById("metricWpmNote"),
    metricFillers: document.getElementById("metricFillers"),
    metricFillersNote: document.getElementById("metricFillersNote"),
    metricKeywords: document.getElementById("metricKeywords"),
    metricStructureNote: document.getElementById("metricStructureNote"),
    paceGaugeBadge: document.getElementById("paceGaugeBadge"),
    paceGaugeMarker: document.getElementById("paceGaugeMarker"),
    tipsList: document.getElementById("tipsList"),
    keywordReviewChips: document.getElementById("keywordReviewChips"),
    highlightedTranscript: document.getElementById("highlightedTranscript"),
    aiFollowUpBtn: document.getElementById("aiFollowUpBtn"),
    aiCoachBtn: document.getElementById("aiCoachBtn"),
    aiRubricCard: document.getElementById("aiRubricCard"),
    aiCoachOutput: document.getElementById("aiCoachOutput"),
    aiCoachHint: document.getElementById("aiCoachHint"),

    sessionAvgScore: document.getElementById("sessionAvgScore"),
    sessionAvgWpm: document.getElementById("sessionAvgWpm"),
    sessionTotalFillers: document.getElementById("sessionTotalFillers"),
    questionListContainer: document.getElementById("questionListContainer"),
    hiringReportBtn: document.getElementById("hiringReportBtn"),
    saveSessionBtn: document.getElementById("saveSessionBtn"),
    deleteAiPackBtn: document.getElementById("deleteAiPackBtn"),
    resetSessionBtn: document.getElementById("resetSessionBtn"),

    settingsModal: document.getElementById("settingsModal"),
    voiceSelect: document.getElementById("voiceSelect"),
    inlineVoiceSelect: document.getElementById("inlineVoiceSelect"),
    testVoiceBtn: document.getElementById("testVoiceBtn"),
    voiceRate: document.getElementById("voiceRate"),
    voiceRateVal: document.getElementById("voiceRateVal"),
    inlineVoiceRate: document.getElementById("inlineVoiceRate"),
    inlineVoiceRateVal: document.getElementById("inlineVoiceRateVal"),
    prepSeconds: document.getElementById("prepSeconds"),
    targetSeconds: document.getElementById("targetSeconds"),
    aiProvider: document.getElementById("aiProvider"),
    aiApiKey: document.getElementById("aiApiKey"),
    aiBaseUrl: document.getElementById("aiBaseUrl"),
    aiModel: document.getElementById("aiModel"),
    settingsApiKeyRow: document.getElementById("settingsApiKeyRow"),
    settingsOpenAiExtra: document.getElementById("settingsOpenAiExtra"),
    saveSettingsBtn: document.getElementById("saveSettingsBtn"),

    addQuestionModal: document.getElementById("addQuestionModal"),
    customQText: document.getElementById("customQText"),
    customQCategory: document.getElementById("customQCategory"),
    customQCues: document.getElementById("customQCues"),
    customQSample: document.getElementById("customQSample"),
    confirmAddQuestionBtn: document.getElementById("confirmAddQuestionBtn"),

    historyModal: document.getElementById("historyModal"),
    historyList: document.getElementById("historyList"),

    aiGenModal: document.getElementById("aiGenModal"),
    builderTabResume: document.getElementById("builderTabResume"),
    builderTabTopic: document.getElementById("builderTabTopic"),
    builderPanelResume: document.getElementById("builderPanelResume"),
    builderPanelTopic: document.getElementById("builderPanelTopic"),
    topicPresetChips: document.getElementById("topicPresetChips"),
    aiTopicInput: document.getElementById("aiTopicInput"),
    aiTopicStyle: document.getElementById("aiTopicStyle"),
    aiTopicSubtopics: document.getElementById("aiTopicSubtopics"),
    studyDocFileInput: document.getElementById("studyDocFileInput"),
    studyDocMeta: document.getElementById("studyDocMeta"),
    studyUrlInput: document.getElementById("studyUrlInput"),
    fetchStudyUrlBtn: document.getElementById("fetchStudyUrlBtn"),
    aiTopicStrictDoc: document.getElementById("aiTopicStrictDoc"),
    aiTopicLinkResume: document.getElementById("aiTopicLinkResume"),
    aiIncludeIntro: document.getElementById("aiIncludeIntro"),
    resumeFileInput: document.getElementById("resumeFileInput"),
    resumeUploadMeta: document.getElementById("resumeUploadMeta"),
    aiTargetRole: document.getElementById("aiTargetRole"),
    aiPersona: document.getElementById("aiPersona"),
    analyzeGapBtn: document.getElementById("analyzeGapBtn"),
    gapAnalysisResult: document.getElementById("gapAnalysisResult"),
    aiGenFocus: document.getElementById("aiGenFocus"),
    aiGenCount: document.getElementById("aiGenCount"),
    aiGenDifficulty: document.getElementById("aiGenDifficulty"),
    aiGenKeyStatus: document.getElementById("aiGenKeyStatus"),
    aiGenProvider: document.getElementById("aiGenProvider"),
    aiGenKeyWrap: document.getElementById("aiGenKeyWrap"),
    aiGenApiKey: document.getElementById("aiGenApiKey"),
    aiResumeContext: document.getElementById("aiResumeContext"),
    aiJdContext: document.getElementById("aiJdContext"),
    aiGenError: document.getElementById("aiGenError"),
    confirmAiGenBtn: document.getElementById("confirmAiGenBtn"),

    hiringReportModal: document.getElementById("hiringReportModal"),
    hiringReportBody: document.getElementById("hiringReportBody"),
    printReportBtn: document.getElementById("printReportBtn"),
    copyReportMdBtn: document.getElementById("copyReportMdBtn"),

    toast: document.getElementById("toast"),
  };

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_SETTINGS_KEY) || "{}");
      return { ...defaultSettings, ...saved };
    } catch {
      return { ...defaultSettings };
    }
  }

  function persistSettings() {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
  }

  function loadUserProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_PROFILE_KEY) || "{}");
      return { ...DEFAULT_PROFILE, ...saved };
    } catch {
      return { ...DEFAULT_PROFILE };
    }
  }

  function persistUserProfile() {
    localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(userProfile));
  }

  function loadSavedAiPacksList() {
    try {
      const arr = JSON.parse(localStorage.getItem(STORAGE_AI_PACKS_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function persistSavedAiPacksList(arr) {
    localStorage.setItem(STORAGE_AI_PACKS_KEY, JSON.stringify(arr.slice(0, 8)));
  }

  function mergeSavedAiPacks() {
    const aiPacks = loadSavedAiPacksList();
    aiPacks.forEach((p) => {
      if (p && p.id && Array.isArray(p.questions) && p.questions.length > 0) {
        packs[p.id] = p;
      }
    });
  }

  function upsertSavedAiPack(packObj) {
    const list = loadSavedAiPacksList().filter((p) => p.id !== packObj.id);
    list.unshift(packObj);
    persistSavedAiPacksList(list);
  }

  function removeSavedAiPack(packId) {
    const list = loadSavedAiPacksList().filter((p) => p.id !== packId);
    persistSavedAiPacksList(list);
    delete packs[packId];
  }

  function hasActiveApiKey(provider = settings.aiProvider) {
    const p = (provider || "agy").toLowerCase();
    if (CLI_PROVIDERS.has(p)) return Boolean(serverAiKeys[p]);
    if (p === "openai") {
      const base = (settings.aiBaseUrl || "").toLowerCase();
      if (base.includes("localhost") || base.includes("127.0.0.1")) return true;
    }
    if ((settings.aiApiKey || "").trim()) return true;
    return Boolean(serverAiKeys[p]);
  }

  function mergeCustomQuestions() {
    try {
      const customMap = JSON.parse(localStorage.getItem(STORAGE_CUSTOM_QS_KEY) || "{}");
      for (const [packId, qs] of Object.entries(customMap)) {
        if (packs[packId] && Array.isArray(qs)) {
          packs[packId].questions.push(...qs);
        }
      }
    } catch {
      // ignore
    }
  }

  function saveCustomQuestion(packId, questionObj) {
    const customMap = JSON.parse(localStorage.getItem(STORAGE_CUSTOM_QS_KEY) || "{}");
    if (!customMap[packId]) customMap[packId] = [];
    customMap[packId].push(questionObj);
    localStorage.setItem(STORAGE_CUSTOM_QS_KEY, JSON.stringify(customMap));
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(s / 60)).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add("hidden"), 3200);
  }

  function currentPack() {
    return packs[currentPackId];
  }

  function currentQuestion() {
    return currentPack().questions[currentIndex];
  }

  // ---------------------------------------------------------------------------
  // Speech Synthesis & Local macOS TTS (AI Voice Asking Questions)
  // ---------------------------------------------------------------------------
  const NOVELTY_VOICE_RE = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox)$/i;

  function populateVoiceDropdown() {
    el.voiceSelect.innerHTML = "";
    if (el.inlineVoiceSelect) el.inlineVoiceSelect.innerHTML = "";

    const addOption = (parent, value, label, selected) => {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = label;
      if (selected) opt.selected = true;
      parent.appendChild(opt);
    };

    if (serverVoices.length > 0) {
      const macGroup = document.createElement("optgroup");
      macGroup.label = "Studio Local Voices (Recommended)";
      serverVoices.forEach((v) => {
        const val = `mac:${v.id}`;
        addOption(macGroup, val, v.label, val === settings.voiceURI);
        if (el.inlineVoiceSelect) addOption(el.inlineVoiceSelect, val, v.label, val === settings.voiceURI);
      });
      el.voiceSelect.appendChild(macGroup);

      if (!settings.voiceURI) {
        settings.voiceURI = `mac:${serverVoices[0].id}`;
      }
    }

    const englishVoices = availableVoices.filter(
      (v) => /^en/i.test(v.lang) && !NOVELTY_VOICE_RE.test(v.name.trim())
    );
    const sorted = (englishVoices.length ? englishVoices : availableVoices).slice().sort((a, b) => {
      const aIn = /en[-_]IN/i.test(a.lang) ? 0 : 1;
      const bIn = /en[-_]IN/i.test(b.lang) ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;
      const aNat = /Natural|Neural|Online|Google|Neerja|Prabhat|Rishi|Veena|Isha|Tara/i.test(a.name) ? 0 : 1;
      const bNat = /Natural|Neural|Online|Google|Neerja|Prabhat|Rishi|Veena|Isha|Tara/i.test(b.name) ? 0 : 1;
      if (aNat !== bNat) return aNat - bNat;
      return a.name.localeCompare(b.name);
    });
    if (sorted.length > 0) {
      const browserGroup = document.createElement("optgroup");
      browserGroup.label = "Browser Voices (Indian English first)";
      const preferred = pickPreferredBrowserVoice(sorted);
      const savedClean = (settings.voiceURI || "").replace(/^browser:/, "");
      const savedIsNovelty = NOVELTY_VOICE_RE.test(savedClean);
      const savedMissing =
        settings.voiceURI &&
        !settings.voiceURI.startsWith("mac:") &&
        !sorted.some((v) => v.voiceURI === savedClean || `browser:${v.voiceURI}` === settings.voiceURI);
      if ((!settings.voiceURI || savedIsNovelty || savedMissing) && serverVoices.length === 0 && preferred) {
        settings.voiceURI = `browser:${preferred.voiceURI}`;
        persistSettings();
      }
      sorted.forEach((v) => {
        const val = `browser:${v.voiceURI}`;
        const isIndian = /en[-_]IN/i.test(v.lang);
        const label = `${isIndian ? "🇮🇳 " : ""}${v.name} (${v.lang})`;
        const isSel = val === settings.voiceURI || v.voiceURI === settings.voiceURI;
        addOption(browserGroup, val, label, isSel);
        if (el.inlineVoiceSelect) addOption(el.inlineVoiceSelect, val, label, isSel);
      });
      el.voiceSelect.appendChild(browserGroup);
    }

    if (el.voiceSelect.options.length === 0) {
      addOption(el.voiceSelect, "", "Default English Voice", true);
      if (el.inlineVoiceSelect) addOption(el.inlineVoiceSelect, "", "Default English Voice", true);
    }
    if (settings.voiceURI) {
      el.voiceSelect.value = settings.voiceURI;
      if (el.inlineVoiceSelect) el.inlineVoiceSelect.value = settings.voiceURI;
    }
  }

  async function loadServerVoices() {
    try {
      const resp = await fetch("/api/voices");
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data.voices)) {
        serverVoices = data.voices;
        populateVoiceDropdown();
      }
    } catch {
      // Fallback to browser voices silently
    }
  }

  function loadVoices() {
    if ("speechSynthesis" in window) {
      availableVoices = window.speechSynthesis.getVoices() || [];
    }
    populateVoiceDropdown();
  }

  function setSpeakingUI(state) {
    // state: "idle" | "loading" | "speaking"
    if (state === "loading") {
      el.speakQuestionBtn.textContent = "🔊 Loading Voice...";
      el.aiWave.classList.remove("hidden");
      el.stopSpeakBtn.classList.remove("hidden");
    } else if (state === "speaking") {
      el.speakQuestionBtn.textContent = "🔊 Speaking...";
      el.aiWave.classList.remove("hidden");
      el.stopSpeakBtn.classList.remove("hidden");
    } else {
      el.speakQuestionBtn.textContent = "🔊 AI Ask Question";
      el.aiWave.classList.add("hidden");
      el.stopSpeakBtn.classList.add("hidden");
    }
  }

  function pickPreferredBrowserVoice(voices = availableVoices) {
    if (!voices || !voices.length) return null;
    return (
      voices.find((v) => /en[-_]IN/i.test(v.lang) && /Natural|Neural|Online|Neerja|Prabhat|Google/i.test(v.name)) ||
      voices.find((v) => /en[-_]IN/i.test(v.lang) && /Rishi|Veena|Tara|Aman|Isha|Sangeeta/i.test(v.name)) ||
      voices.find((v) => /en[-_]IN/i.test(v.lang)) ||
      voices.find((v) => /en[-_](GB|US)/i.test(v.lang) && /Natural|Neural|Online|Google|Samantha|Daniel/i.test(v.name)) ||
      voices.find((v) => /^en/i.test(v.lang) && !NOVELTY_VOICE_RE.test(v.name.trim())) ||
      voices[0]
    );
  }

  let handsFreeTimer = null;

  function clearHandsFreeTimer() {
    if (handsFreeTimer) {
      clearInterval(handsFreeTimer);
      handsFreeTimer = null;
    }
    if (el.handsFreeBanner) el.handsFreeBanner.classList.add("hidden");
  }

  function isAnyModalOpen() {
    return Array.from(document.querySelectorAll(".modal")).some((m) => !m.classList.contains("hidden"));
  }

  function onQuestionSpeechFinished(autoRecordIfHandsFree) {
    if (!autoRecordIfHandsFree || !settings.handsFree) return;
    if (isRecording || !mediaStream || isAnyModalOpen()) return;
    showToast("Hands-Free: AI finished asking — starting your answer!");
    setTimeout(() => {
      if (settings.handsFree && !isRecording && mediaStream && !isAnyModalOpen()) {
        handleRecordClick();
      }
    }, 500);
  }

  function triggerHandsFreeAfterAnswer() {
    clearHandsFreeTimer();
    if (!settings.handsFree || isAnyModalOpen()) return;
    const pack = currentPack();
    const hasNext = currentIndex < pack.questions.length - 1;
    if (!hasNext) {
      showToast("Hands-Free: You finished all questions! Open Hiring Report to see your full debrief.");
      return;
    }
    let remaining = 4;
    if (el.handsFreeText) {
      el.handsFreeText.textContent = `Hands-Free: Moving to Question ${currentIndex + 2} in ${remaining}s…`;
    }
    if (el.handsFreeBanner) el.handsFreeBanner.classList.remove("hidden");
    handsFreeTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearHandsFreeTimer();
        if (settings.handsFree && !isRecording && currentIndex < currentPack().questions.length - 1) {
          currentIndex += 1;
          renderQuestion({ autoRead: true });
        }
      } else if (el.handsFreeText) {
        el.handsFreeText.textContent = `Hands-Free: Moving to Question ${currentIndex + 2} in ${remaining}s…`;
      }
    }, 1000);
  }

  function speakWithBrowserTTS(text, voiceURI, rate, reqId, autoRecordIfHandsFree = false) {
    if (!("speechSynthesis" in window)) {
      setSpeakingUI("idle");
      showToast("Voice playback is not supported in this browser.");
      return;
    }

    const wasBusy = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
    } catch {
      // ignore
    }

    const run = () => {
      if (reqId !== speakRequestId) return;
      if (!availableVoices.length) {
        availableVoices = window.speechSynthesis.getVoices() || [];
      }
      const utter = new SpeechSynthesisUtterance(text);
      activeUtterance = utter;
      utter.rate = Number(rate) || 1.05;

      const cleanURI = (voiceURI || "").replace(/^browser:/, "");
      let chosen = null;
      if (cleanURI) {
        chosen = availableVoices.find((v) => v.voiceURI === cleanURI) || null;
      }
      if (!chosen) {
        chosen = pickPreferredBrowserVoice(availableVoices);
      }
      if (chosen) {
        utter.voice = chosen;
        utter.lang = chosen.lang || "en-IN";
      } else {
        utter.lang = "en-IN";
      }

      utter.onstart = () => {
        if (reqId !== speakRequestId) return;
        setSpeakingUI("speaking");
      };
      utter.onend = () => {
        if (reqId !== speakRequestId) return;
        activeUtterance = null;
        setSpeakingUI("idle");
        onQuestionSpeechFinished(autoRecordIfHandsFree);
      };
      utter.onerror = () => {
        if (reqId !== speakRequestId) return;
        activeUtterance = null;
        setSpeakingUI("idle");
      };
      window.speechSynthesis.speak(utter);
    };

    if (wasBusy) {
      setTimeout(run, 80);
    } else {
      run();
    }
  }

  async function speakText(text, overrideVoice = null, overrideRate = null, opts = {}) {
    if (!text || !text.trim()) return;
    stopSpeaking();
    const reqId = ++speakRequestId;
    const autoRecordIfHandsFree = Boolean(opts && opts.autoRecordIfHandsFree);

    const chosenVal = overrideVoice !== null ? overrideVoice : settings.voiceURI || "";
    const rate = overrideRate !== null ? Number(overrideRate) : Number(settings.voiceRate) || 1.05;

    const useServerTTS =
      serverVoices.length > 0 && (!chosenVal || chosenVal.startsWith("mac:"));

    if (useServerTTS) {
      const macVoice = chosenVal.startsWith("mac:")
        ? chosenVal.slice(4)
        : serverVoices[0].id;
      setSpeakingUI("loading");
      try {
        const resp = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, voice: macVoice, rate }),
        });
        if (!resp.ok) throw new Error(`TTS HTTP ${resp.status}`);
        const blob = await resp.blob();
        if (reqId !== speakRequestId) return;

        const url = URL.createObjectURL(blob);
        activeAudioUrl = url;
        const audio = new Audio(url);
        activeAudio = audio;

        audio.onplay = () => {
          if (reqId === speakRequestId) setSpeakingUI("speaking");
        };
        audio.onended = () => {
          if (reqId === speakRequestId) {
            stopSpeaking();
            onQuestionSpeechFinished(autoRecordIfHandsFree);
          }
        };
        audio.onerror = () => {
          if (reqId === speakRequestId) {
            stopSpeaking();
            speakWithBrowserTTS(text, "", rate, reqId, autoRecordIfHandsFree);
          }
        };

        await audio.play();
        return;
      } catch (err) {
        if (reqId !== speakRequestId) return;
        console.warn("Local TTS failed, falling back to browser voice:", err);
      }
    }

    speakWithBrowserTTS(text, chosenVal, rate, reqId, autoRecordIfHandsFree);
  }

  function stopSpeaking() {
    speakRequestId += 1;
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.src = "";
      } catch {
        // ignore
      }
      activeAudio = null;
    }
    if (activeAudioUrl) {
      URL.revokeObjectURL(activeAudioUrl);
      activeAudioUrl = null;
    }
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    activeUtterance = null;
    setSpeakingUI("idle");
  }

  // ---------------------------------------------------------------------------
  // Camera & Microphone Setup
  // ---------------------------------------------------------------------------
  async function enableCamera() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showToast("Camera API unavailable. Open this app via http://localhost:8765.");
        return;
      }
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      el.liveVideo.srcObject = mediaStream;
      el.cameraPlaceholder.classList.add("hidden");
      el.stageBadge.classList.remove("hidden");
      el.stageBadge.classList.remove("recording");
      el.stageBadgeText.textContent = "CAMERA READY";
      el.timerOverlay.classList.remove("hidden");
      el.recordBtn.disabled = false;

      setupMicVisualizer(mediaStream);
      showToast("Camera & microphone ready! Listen to Question 1, then click Start Recording.");
      if (settings.autoSpeak) {
        speakText(currentQuestion().text);
      }
    } catch (err) {
      console.error(err);
      showToast("Could not access camera/mic. Please allow browser permissions and retry.");
    }
  }

  function setupMicVisualizer(stream) {
    try {
      const AudioContextAPI = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextAPI) return;
      audioCtx = new AudioContextAPI();
      const source = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const pct = Math.min(100, Math.max(4, Math.round((avg / 95) * 100)));
        el.micMeterFill.style.width = `${pct}%`;
        micAnimFrame = requestAnimationFrame(loop);
      };
      loop();
    } catch {
      // Ignore audio visualizer errors
    }
  }

  function chooseRecorderOptions() {
    const candidates = [
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
      "video/mp4",
    ];
    for (const mime of candidates) {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) {
        return { mimeType: mime };
      }
    }
    return {};
  }

  // ---------------------------------------------------------------------------
  // Live Speech Recognition
  // ---------------------------------------------------------------------------
  function startSpeechRecognition() {
    if (!SpeechRecognitionAPI) return;
    stopSpeechRecognition();

    finalTranscript = "";
    interimTranscript = "";

    recognition = new SpeechRecognitionAPI();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-IN";

    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          finalTranscript += res[0].transcript + " ";
        } else {
          interim += res[0].transcript;
        }
      }
      interimTranscript = interim;
      const combined = (finalTranscript + interimTranscript).trim();
      el.transcriptBox.value = combined;
      updateLiveWordCount(combined);
    };

    recognition.onerror = (event) => {
      if (event.error === "not-allowed") {
        el.speechSupportTag.textContent = "Speech mic blocked (edit manually)";
      }
    };

    recognition.onend = () => {
      // Chrome stops recognition after pauses; restart seamlessly while recording
      if (isRecording && recognition) {
        try {
          recognition.start();
        } catch {
          // ignore already-started errors
        }
      }
    };

    try {
      recognition.start();
    } catch {
      // ignore
    }
  }

  function stopSpeechRecognition() {
    if (recognition) {
      const r = recognition;
      recognition = null;
      r.onend = null;
      try {
        r.stop();
      } catch {
        // ignore
      }
    }
  }

  function updateLiveWordCount(text) {
    const count = countWords(text);
    el.liveWordCount.textContent = `${count} word${count === 1 ? "" : "s"}`;
  }

  function countWords(text) {
    const clean = (text || "").trim();
    if (!clean) return 0;
    return clean.split(/\s+/).filter(Boolean).length;
  }

  // ---------------------------------------------------------------------------
  // Recording Flow (Prep Countdown -> Record -> Stop & Analyze)
  // ---------------------------------------------------------------------------
  function handleRecordClick() {
    if (!mediaStream) {
      showToast("Turn on your camera first.");
      return;
    }
    stopSpeaking();
    switchToLiveView();

    const needsCountdown =
      (currentMode === "cue" || currentMode === "exam") && Number(settings.prepSeconds) > 0;

    if (needsCountdown) {
      startPrepCountdown(Number(settings.prepSeconds));
    } else {
      beginActualRecording();
    }
  }

  function startPrepCountdown(seconds) {
    isCountingDown = true;
    let remaining = seconds;
    el.countdownNumber.textContent = String(remaining);
    el.countdownOverlay.classList.remove("hidden");
    el.recordBtn.disabled = true;

    clearInterval(countdownInterval);
    countdownInterval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        cancelPrepCountdown();
        beginActualRecording();
      } else {
        el.countdownNumber.textContent = String(remaining);
      }
    }, 1000);
  }

  function cancelPrepCountdown() {
    isCountingDown = false;
    clearInterval(countdownInterval);
    el.countdownOverlay.classList.add("hidden");
  }

  function beginActualRecording() {
    cancelPrepCountdown();
    recordedChunks = [];
    el.transcriptBox.value = "";
    updateLiveWordCount("");

    const opts = chooseRecorderOptions();
    try {
      mediaRecorder = new MediaRecorder(mediaStream, opts);
    } catch (err) {
      console.error(err);
      showToast("Could not start video recorder in this browser.");
      el.recordBtn.disabled = false;
      return;
    }

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      finishRecordingSession();
    };

    isRecording = true;
    recordStartTime = Date.now();
    elapsedSeconds = 0;

    mediaRecorder.start(250);
    startSpeechRecognition();

    // Update UI
    el.stageBadge.classList.add("recording");
    el.stageBadgeText.textContent = "RECORDING";
    el.recordBtn.classList.add("hidden");
    el.rerecordBtn.classList.add("hidden");
    el.stopBtn.classList.remove("hidden");
    el.toggleViewBtn.classList.add("hidden");
    el.downloadVideoBtn.classList.add("hidden");
    el.prevBtn.disabled = true;
    el.nextBtn.disabled = true;
    el.reanalyzeBtn.classList.add("hidden");

    updateTimerDisplay(0);
    clearInterval(recordTimerInterval);
    recordTimerInterval = setInterval(() => {
      elapsedSeconds = (Date.now() - recordStartTime) / 1000;
      updateTimerDisplay(elapsedSeconds);

      const target = Number(settings.targetSeconds) || 60;
      if (currentMode === "exam" && elapsedSeconds >= target) {
        showToast("Time's up for this question — analyzing your answer!");
        stopRecording();
      }
    }, 200);
  }

  function stopRecording() {
    if (!isRecording) return;
    isRecording = false;
    clearInterval(recordTimerInterval);
    stopSpeechRecognition();

    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    } else {
      finishRecordingSession();
    }
  }

  function finishRecordingSession() {
    const duration = Math.max(1, Math.round((Date.now() - recordStartTime) / 1000));
    const q = currentQuestion();

    // Create video playback blob
    const mime = mediaRecorder?.mimeType || "video/webm";
    const blob = new Blob(recordedChunks, { type: mime });
    const prev = sessionAnswers[q.id];
    if (prev && prev.blobUrl) {
      URL.revokeObjectURL(prev.blobUrl);
    }
    const blobUrl = blob.size > 0 ? URL.createObjectURL(blob) : null;

    // Slight delay lets final speech recognition chunk settle
    setTimeout(() => {
      const transcript = (el.transcriptBox.value || finalTranscript || "").trim();
      const analysis = analyzeAnswer(transcript, duration, q);

      const attempts = (prev ? prev.attempts : 0) + 1;
      sessionAnswers[q.id] = {
        attempts,
        blobUrl,
        duration,
        transcript,
        analysis,
        aiFeedback: null,
      };

      // Update UI to Playback + Feedback
      el.stageBadge.classList.remove("recording");
      el.stopBtn.classList.add("hidden");
      el.recordBtn.classList.add("hidden");
      el.rerecordBtn.classList.remove("hidden");
      el.prevBtn.disabled = currentIndex === 0;
      el.nextBtn.disabled = currentIndex >= currentPack().questions.length - 1;
      el.reanalyzeBtn.classList.remove("hidden");

      if (blobUrl) {
        el.playbackVideo.src = blobUrl;
        switchToPlaybackView();
        el.toggleViewBtn.classList.remove("hidden");
        el.downloadVideoBtn.href = blobUrl;
        const ext = mime.includes("mp4") ? "mp4" : "webm";
        el.downloadVideoBtn.download = `${q.id}-attempt-${attempts}.${ext}`;
        el.downloadVideoBtn.classList.remove("hidden");
      } else {
        el.stageBadgeText.textContent = "CAMERA READY";
      }

      renderFeedback(sessionAnswers[q.id], q);
      renderSessionOverview();
      updateAttemptBadge();
      activateTab("feedback");
      triggerHandsFreeAfterAnswer();
    }, 350);
  }

  function switchToPlaybackView() {
    showingPlayback = true;
    el.liveVideo.classList.add("hidden");
    el.playbackVideo.classList.remove("hidden");
    el.stageBadgeText.textContent = "PLAYBACK";
    el.toggleViewBtn.textContent = "Show Live Camera";
  }

  function switchToLiveView() {
    showingPlayback = false;
    el.playbackVideo.pause();
    el.playbackVideo.classList.add("hidden");
    el.liveVideo.classList.remove("hidden");
    if (mediaStream) {
      el.stageBadgeText.textContent = "CAMERA READY";
    }
    el.toggleViewBtn.textContent = "Replay My Video";
  }

  function updateTimerDisplay(sec) {
    const target = Number(settings.targetSeconds) || 60;
    el.timerText.textContent = formatTime(sec);
    el.timerTarget.textContent = formatTime(target);
    el.paceMaxLabel.textContent = `${target}s`;

    const pct = Math.min(100, (sec / target) * 100);
    el.paceBarFill.style.width = `${pct}%`;

    el.timerOverlay.classList.remove("in-sweet-spot", "over-time");
    if (sec >= target * 0.72 && sec <= target + 6) {
      el.timerOverlay.classList.add("in-sweet-spot");
    } else if (sec > target + 6) {
      el.timerOverlay.classList.add("over-time");
    }
  }

  // ---------------------------------------------------------------------------
  // Built-In Smart Speaking Coach (100% Free, Zero API Key Required)
  // ---------------------------------------------------------------------------
  const FILLER_PATTERNS = [
    /\b(um+|uh+|umm+|uhh+|erm+|hmm+)\b/gi,
    /\b(you know|sort of|kind of|i mean|so yeah|like yeah)\b/gi,
    /\b(basically|actually|literally)\b/gi,
  ];

  // Standalone "like" filler heuristic: ", like," or "like um" or repeated "like"
  const STRUCTURE_SIGNPOSTS = [
    "first",
    "second",
    "third",
    "finally",
    "lastly",
    "for example",
    "for instance",
    "because",
    "therefore",
    "as a result",
    "overall",
    "to summarize",
    "in summary",
    "step",
    "metric",
    "measure",
    "impact",
    "problem",
    "solution",
  ];

  function analyzeAnswer(transcript, duration, question) {
    const target = Number(settings.targetSeconds) || 60;
    const words = countWords(transcript);
    const wpm = duration > 0 ? Math.round((words / duration) * 60) : 0;
    const lower = (transcript || "").toLowerCase();

    // 1. Filler word counting
    const fillerCounts = {};
    let totalFillers = 0;

    for (const regex of FILLER_PATTERNS) {
      const matches = lower.match(regex) || [];
      matches.forEach((m) => {
        const key = m.trim().toLowerCase();
        fillerCounts[key] = (fillerCounts[key] || 0) + 1;
        totalFillers += 1;
      });
    }

    // Check filler "like" (not preceded by "would", "looks", "feel", "feels", "something", "such")
    const likeRegex = /\b(?<!would\s)(?<!looks\s)(?<!look\s)(?<!feel\s)(?<!feels\s)(?<!something\s)like\b/gi;
    let likeHits = 0;
    try {
      const likes = lower.match(likeRegex) || [];
      // Only penalize excess "like" beyond 1 natural use
      if (likes.length > 1) {
        likeHits = likes.length - 1;
        fillerCounts["like"] = likeHits;
        totalFillers += likeHits;
      }
    } catch {
      // Fallback if lookbehind unsupported
    }

    // 2. Structure signposts
    const signpostsHit = STRUCTURE_SIGNPOSTS.filter((s) =>
      new RegExp(`\\b${s.replace(/\s+/g, "\\s+")}\\b`, "i").test(lower)
    );

    // 3. Key concept coverage
    const concepts = question.concepts || [];
    const conceptResults = concepts.map((c) => {
      const hit = (c.terms || []).some((term) => lower.includes(term.toLowerCase()));
      return { label: c.label, hit };
    });
    const conceptsHitCount = conceptResults.filter((c) => c.hit).length;

    // 4. Component scores
    // Duration score (max 25)
    let durationScore = 0;
    let durationNote = "Ideal length";
    const idealMin = Math.round(target * 0.65);
    const idealMax = target + 8;
    if (duration >= idealMin && duration <= idealMax) {
      durationScore = 25;
      durationNote = "Ideal length!";
    } else if (duration >= idealMin - 15 && duration < idealMin) {
      durationScore = 18;
      durationNote = "Slightly short — add 1 example";
    } else if (duration > idealMax && duration <= target + 25) {
      durationScore = 18;
      durationNote = "Slightly long — trim 10s";
    } else if (duration < idealMin - 15) {
      durationScore = 10;
      durationNote = "Too brief — aim for 45–60s";
    } else {
      durationScore = 12;
      durationNote = "Too long — tighten intro";
    }

    // Pace / WPM score (max 20)
    let wpmScore = 0;
    let wpmNote = "Great natural pace";
    if (words < 12) {
      wpmScore = 4;
      wpmNote = "Too few words captured";
    } else if (wpm >= 105 && wpm <= 155) {
      wpmScore = 20;
      wpmNote = "Clear & natural pace";
    } else if ((wpm >= 85 && wpm < 105) || (wpm > 155 && wpm <= 175)) {
      wpmScore = 14;
      wpmNote = wpm < 105 ? "A bit slow — keep energy up" : "A bit fast — pause between points";
    } else {
      wpmScore = 8;
      wpmNote = wpm < 85 ? "Very slow / long pauses" : "Rushing — slow down slightly";
    }

    // Fluency / Fillers score (max 20)
    const fillerRatio = words > 0 ? totalFillers / words : 0;
    let fluencyScore = 20;
    let fillersNote = "Super clean delivery!";
    if (words < 10) {
      fluencyScore = 6;
      fillersNote = "Record a full answer";
    } else if (totalFillers === 0) {
      fluencyScore = 20;
      fillersNote = "Zero filler words!";
    } else if (totalFillers <= 2 || fillerRatio < 0.025) {
      fluencyScore = 17;
      fillersNote = "Very natural & clean";
    } else if (totalFillers <= 5 || fillerRatio < 0.05) {
      fluencyScore = 12;
      fillersNote = "A few fillers — try silent pauses";
    } else {
      fluencyScore = 6;
      fillersNote = "Pause silently instead of fillers";
    }

    // Content & Structure score (max 35)
    let structureScore = Math.min(12, signpostsHit.length * 4);
    let conceptScore = 0;
    if (concepts.length > 0) {
      conceptScore = Math.round((conceptsHitCount / concepts.length) * 23);
    } else {
      conceptScore = words >= 50 ? 20 : Math.round((words / 50) * 20);
    }
    const contentScore = words < 10 ? 4 : Math.min(35, structureScore + conceptScore);

    const totalScore = Math.min(100, Math.round(durationScore + wpmScore + fluencyScore + contentScore));

    // Build personalized, encouraging tips
    const tips = [];
    if (words < 15) {
      tips.push(
        "Your mic didn't capture many words. Check the green mic bar on the bottom-left of the video, speak a bit closer, or type/edit your transcript below and click Re-score."
      );
    } else {
      if (wpm > 155) {
        tips.push(`You spoke at ${wpm} WPM (a bit fast). Take a tiny breath after each point so your words land clearly.`);
      } else if (wpm < 100) {
        tips.push(`Your pace was ${wpm} WPM. Try looking at the 3–4 top cue words so you move smoothly from one point to the next without long pauses.`);
      } else {
        tips.push(`Great speaking pace at ${wpm} WPM — easy to follow on video.`);
      }

      if (totalFillers > 2) {
        const topFiller = Object.entries(fillerCounts).sort((a, b) => b[1] - a[1])[0];
        tips.push(
          `You used ${totalFillers} filler words (most common: "${topFiller[0]}" × ${topFiller[1]}). Next take, try pausing silently for 0.5 seconds instead — silence actually sounds confident on camera.`
        );
      }

      const missed = conceptResults.filter((c) => !c.hit).map((c) => c.label);
      if (missed.length > 0) {
        tips.push(`To make this answer stronger on your next try, weave in: ${missed.slice(0, 2).join(" and ")}.`);
      } else if (concepts.length > 0) {
        tips.push("You covered every key talking point for this question!");
      }

      if (signpostsHit.length < 2) {
        tips.push(`Use simple signposts like "First...", "Second...", and "Finally..." — interviewers love structured spoken answers.`);
      }

      if (duration < idealMin) {
        tips.push(`Your answer was ${duration}s. Adding one concrete example or metric will bring you right into the ideal 45–60s zone.`);
      } else if (duration > idealMax) {
        tips.push(`Your answer ran ${duration}s. Trim your opening setup by 10 seconds so you don't get cut off in a 60-second video assessment.`);
      }
    }

    let verdict = "Strong Take!";
    let subtext = "Clear, structured, and confident. You're ready for the real camera!";
    if (totalScore < 55) {
      verdict = "Great First Warm-Up!";
      subtext = "Every take gets smoother. Glance at the 2 tips below and try once more.";
    } else if (totalScore < 78) {
      verdict = "Good Progress!";
      subtext = "Solid foundation — one more quick take will make this feel effortless.";
    }

    return {
      score: totalScore,
      verdict,
      subtext,
      duration,
      durationNote,
      words,
      wpm,
      wpmNote,
      totalFillers,
      fillersNote,
      fillerCounts,
      signpostsHit,
      conceptResults,
      conceptsHitCount,
      conceptsTotal: concepts.length,
      tips: tips.slice(0, 4),
    };
  }

  function highlightFillers(text, conceptResults = []) {
    if (!text) return '<span class="muted">No transcript captured.</span>';
    let safe = escapeHtml(text);
    const conceptTerms = [];
    (conceptResults || []).forEach((c) => {
      if (c && c.hit && Array.isArray(c.terms)) {
        c.terms.forEach((t) => {
          const clean = String(t || "").trim();
          if (clean.length >= 3) conceptTerms.push(clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        });
      }
    });
    if (conceptTerms.length) {
      const uniqueTerms = Array.from(new Set(conceptTerms)).sort((a, b) => b.length - a.length).slice(0, 24);
      const conceptRe = new RegExp(`\\b(${uniqueTerms.join("|")})\\b`, "gi");
      safe = safe.replace(conceptRe, '<span class="concept-mark">$1</span>');
    }
    const combinedRegex = /\b(um+|uh+|umm+|uhh+|erm+|hmm+|you know|sort of|kind of|i mean|so yeah|basically|actually|literally)\b/gi;
    safe = safe.replace(combinedRegex, '<span class="filler-mark">$1</span>');
    return safe;
  }

  // ---------------------------------------------------------------------------
  // Rendering Functions
  // ---------------------------------------------------------------------------
  function populatePackSelector() {
    el.packSelect.innerHTML = "";
    const allPacks = Object.values(packs);
    const aiPacks = allPacks.filter((p) => p.isAiPack);
    const builtinPacks = allPacks.filter((p) => !p.isAiPack);

    const appendOpts = (parent, list) => {
      list.forEach((p) => {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = p.name;
        if (p.id === currentPackId) opt.selected = true;
        parent.appendChild(opt);
      });
    };

    if (aiPacks.length > 0) {
      const aiGroup = document.createElement("optgroup");
      aiGroup.label = "✨ Live AI Sessions";
      appendOpts(aiGroup, aiPacks);
      el.packSelect.appendChild(aiGroup);

      const baseGroup = document.createElement("optgroup");
      baseGroup.label = "Preloaded Practice Packs";
      appendOpts(baseGroup, builtinPacks);
      el.packSelect.appendChild(baseGroup);
    } else {
      appendOpts(el.packSelect, builtinPacks);
    }
  }

  function questionSpeechText(q) {
    if (!q) return "";
    if (q.reaction) {
      return `${q.reaction} ${q.text}`;
    }
    return q.text;
  }

  function renderQuestion({ autoRead = false } = {}) {
    stopSpeaking();
    cancelPrepCountdown();
    switchToLiveView();

    const pack = currentPack();
    const q = currentQuestion();
    const saved = sessionAnswers[q.id];

    // Header & Question text
    el.questionProgress.textContent = `Question ${currentIndex + 1} of ${pack.questions.length}`;
    el.questionCategory.textContent = q.category || "Interview";
    el.questionText.textContent = q.text;
    el.totalCountBadge.textContent = String(pack.questions.length);

    if (q.isFollowUp) {
      el.aiBadge.textContent = "↩ AI Follow-Up";
      el.aiBadge.classList.remove("hidden");
    } else if (q.isAiGenerated) {
      el.aiBadge.textContent = "✨ AI Live";
      el.aiBadge.classList.remove("hidden");
    } else {
      el.aiBadge.classList.add("hidden");
    }

    if (q.reaction) {
      el.aiReactionBox.textContent = `AI Interviewer: "${q.reaction}"`;
      el.aiReactionBox.classList.remove("hidden");
    } else {
      el.aiReactionBox.textContent = "";
      el.aiReactionBox.classList.add("hidden");
    }

    if (el.deleteAiPackBtn) {
      el.deleteAiPackBtn.classList.toggle("hidden", !pack.isAiPack);
    }

    el.prevBtn.disabled = currentIndex === 0;
    el.nextBtn.disabled = currentIndex >= pack.questions.length - 1;

    // Top cue overlay right below camera lens
    el.topCueOverlay.innerHTML = "";
    if (currentMode !== "exam" && Array.isArray(q.cues)) {
      q.cues.forEach((cue) => {
        const span = document.createElement("span");
        span.className = "top-cue-chip";
        span.textContent = cue;
        el.topCueOverlay.appendChild(span);
      });
    }

    // Prep tab content depending on mode
    if (currentMode === "exam") {
      el.examHiddenNotice.classList.remove("hidden");
      el.prepContent.classList.add("hidden");
    } else {
      el.examHiddenNotice.classList.add("hidden");
      el.prepContent.classList.remove("hidden");

      el.cueChips.innerHTML = "";
      (q.cues || []).forEach((cue) => {
        const chip = document.createElement("span");
        chip.className = "chip";
        chip.textContent = cue;
        el.cueChips.appendChild(chip);
      });

      el.structureHint.textContent =
        q.structure || "Context -> Action -> Outcome / Metric.";
      el.speakingTipText.textContent =
        q.tip || "Speak slowly, smile, and use numbered points (First... Second... Third...).";

      // Hide sample in Cue-Card mode, show collapsible in Guided mode
      if (currentMode === "guided" && q.sample) {
        el.sampleAnswerBlock.classList.remove("hidden");
        el.sampleAnswerText.textContent = q.sample;
        el.sampleAnswerText.classList.add("hidden");
        el.toggleSampleBtn.textContent = "Show Sample";
      } else {
        el.sampleAnswerBlock.classList.add("hidden");
      }
    }

    // Record button wording based on mode
    const prepSec = Number(settings.prepSeconds) || 0;
    if ((currentMode === "cue" || currentMode === "exam") && prepSec > 0) {
      el.recordBtnLabel.textContent = `Start (${prepSec}s Prep + Record)`;
    } else {
      el.recordBtnLabel.textContent = "Start Recording";
    }

    // Restore saved attempt if user already recorded this question
    updateAttemptBadge();
    if (saved) {
      el.transcriptBox.value = saved.transcript || "";
      updateLiveWordCount(saved.transcript || "");
      el.reanalyzeBtn.classList.remove("hidden");
      el.recordBtn.classList.add("hidden");
      el.rerecordBtn.classList.remove("hidden");
      el.stopBtn.classList.add("hidden");
      updateTimerDisplay(saved.duration);

      if (saved.blobUrl) {
        el.playbackVideo.src = saved.blobUrl;
        el.toggleViewBtn.classList.remove("hidden");
        el.toggleViewBtn.textContent = "Replay My Video";
        el.downloadVideoBtn.href = saved.blobUrl;
        el.downloadVideoBtn.classList.remove("hidden");
      } else {
        el.toggleViewBtn.classList.add("hidden");
        el.downloadVideoBtn.classList.add("hidden");
      }

      renderFeedback(saved, q);
    } else {
      el.transcriptBox.value = "";
      updateLiveWordCount("");
      el.reanalyzeBtn.classList.add("hidden");
      el.recordBtn.classList.remove("hidden");
      el.rerecordBtn.classList.add("hidden");
      el.stopBtn.classList.add("hidden");
      el.toggleViewBtn.classList.add("hidden");
      el.downloadVideoBtn.classList.add("hidden");
      updateTimerDisplay(0);
      renderFeedback(null, q);
      activateTab("prep");
    }

    renderSessionOverview();
    clearHandsFreeTimer();

    if (autoRead && settings.autoSpeak) {
      speakText(questionSpeechText(q), null, null, { autoRecordIfHandsFree: true });
    }
  }

  function updateAttemptBadge() {
    const saved = sessionAnswers[currentQuestion().id];
    if (saved && saved.attempts > 0) {
      el.attemptBadge.textContent = `Attempt #${saved.attempts} • ${saved.analysis.score}/100`;
      el.attemptBadge.classList.remove("hidden");
    } else {
      el.attemptBadge.classList.add("hidden");
    }
  }

  function renderFeedback(saved, question) {
    if (!saved || !saved.analysis) {
      el.feedbackEmpty.classList.remove("hidden");
      el.feedbackContent.classList.add("hidden");
      el.feedbackTabScore.classList.add("hidden");
      return;
    }

    const a = saved.analysis;
    el.feedbackEmpty.classList.add("hidden");
    el.feedbackContent.classList.remove("hidden");

    el.feedbackTabScore.textContent = `${a.score}`;
    el.feedbackTabScore.classList.remove("hidden");

    el.overallScoreNum.textContent = String(a.score);
    el.scoreRing.classList.remove("high", "mid", "low");
    if (a.score >= 78) el.scoreRing.classList.add("high");
    else if (a.score >= 55) el.scoreRing.classList.add("mid");
    else el.scoreRing.classList.add("low");

    el.scoreVerdict.textContent = a.verdict;
    el.scoreSubtext.textContent = a.subtext;

    el.metricDuration.textContent = `${a.duration}s`;
    el.metricDurationNote.textContent = a.durationNote;
    el.metricWpm.textContent = `${a.wpm} WPM`;
    el.metricWpmNote.textContent = a.wpmNote;
    if (el.paceGaugeMarker && el.paceGaugeBadge) {
      const pct = Math.max(4, Math.min(96, ((a.wpm - 70) / 140) * 100));
      el.paceGaugeMarker.style.left = `${pct}%`;
      if (a.wpm === 0) {
        el.paceGaugeBadge.textContent = "No speech detected";
      } else if (a.wpm < 110) {
        el.paceGaugeBadge.textContent = `${a.wpm} WPM · Slightly slow`;
      } else if (a.wpm <= 155) {
        el.paceGaugeBadge.textContent = `${a.wpm} WPM · Sweet Spot ✓`;
      } else {
        el.paceGaugeBadge.textContent = `${a.wpm} WPM · Slow down slightly`;
      }
    }
    el.metricFillers.textContent = String(a.totalFillers);
    el.metricFillersNote.textContent = a.fillersNote;

    if (a.conceptsTotal > 0) {
      el.metricKeywords.textContent = `${a.conceptsHitCount} / ${a.conceptsTotal}`;
      el.metricStructureNote.textContent = `${a.signpostsHit.length} structure cues`;
    } else {
      el.metricKeywords.textContent = `${a.words} words`;
      el.metricStructureNote.textContent = `${a.signpostsHit.length} structure cues`;
    }

    el.tipsList.innerHTML = "";
    a.tips.forEach((tip) => {
      const li = document.createElement("li");
      li.textContent = tip;
      el.tipsList.appendChild(li);
    });

    el.keywordReviewChips.innerHTML = "";
    if (a.conceptResults.length > 0) {
      a.conceptResults.forEach((c) => {
        const chip = document.createElement("span");
        chip.className = `chip ${c.hit ? "chip-hit" : "chip-miss"}`;
        chip.textContent = `${c.hit ? "✓" : "○"} ${c.label}`;
        el.keywordReviewChips.appendChild(chip);
      });
    } else {
      el.keywordReviewChips.innerHTML =
        '<span class="micro-note">Custom question — add comma-separated key points to track coverage.</span>';
    }

    el.highlightedTranscript.innerHTML = highlightFillers(saved.transcript, a.conceptResults);

    if (saved.aiRubric) {
      renderRubricCard(saved.aiRubric);
      el.aiCoachOutput.classList.add("hidden");
    } else if (saved.aiFeedback) {
      el.aiRubricCard.classList.add("hidden");
      el.aiCoachOutput.textContent = saved.aiFeedback;
      el.aiCoachOutput.classList.remove("hidden");
    } else {
      el.aiRubricCard.classList.add("hidden");
      el.aiRubricCard.innerHTML = "";
      el.aiCoachOutput.textContent = "";
      el.aiCoachOutput.classList.add("hidden");
    }
  }

  function renderSessionOverview() {
    const pack = currentPack();
    const qs = pack.questions;

    let completed = 0;
    let scoreSum = 0;
    let wpmSum = 0;
    let fillerSum = 0;

    el.questionListContainer.innerHTML = "";

    qs.forEach((q, idx) => {
      const ans = sessionAnswers[q.id];
      if (ans && ans.analysis) {
        completed += 1;
        scoreSum += ans.analysis.score;
        wpmSum += ans.analysis.wpm;
        fillerSum += ans.analysis.totalFillers;
      }

      const btn = document.createElement("button");
      btn.className = `q-list-item ${idx === currentIndex ? "current" : ""}`;
      btn.innerHTML = `
        <span class="q-list-text"><strong>Q${idx + 1}.</strong> ${escapeHtml(q.text)}</span>
        <span class="q-list-score ${ans ? "done" : ""}">
          ${ans ? `${ans.analysis.score}/100` : "Not done"}
        </span>
      `;
      btn.addEventListener("click", () => {
        if (isRecording) return;
        currentIndex = idx;
        renderQuestion({ autoRead: true });
      });
      el.questionListContainer.appendChild(btn);
    });

    el.completedCountBadge.textContent = String(completed);
    el.totalCountBadge.textContent = String(qs.length);
    el.sessionAvgScore.textContent = completed ? `${Math.round(scoreSum / completed)}/100` : "—";
    el.sessionAvgWpm.textContent = completed ? `${Math.round(wpmSum / completed)} WPM` : "—";
    el.sessionTotalFillers.textContent = String(fillerSum);
  }

  function activateTab(tabName) {
    el.tabBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    el.tabPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tabName}`);
    });
  }

  // ---------------------------------------------------------------------------
  // Server Integrations: Save Session, History, Optional AI Deep Coach
  // ---------------------------------------------------------------------------
  async function apiPostJson(endpoint, payload) {
    if (isStaticMode && window.SpeakReadyBrowserEngine) {
      return window.SpeakReadyBrowserEngine.handleStaticPost(endpoint, payload);
    }
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return resp.json();
  }

  async function saveCurrentSession() {
    const pack = currentPack();
    const answers = pack.questions
      .filter((q) => sessionAnswers[q.id])
      .map((q) => {
        const s = sessionAnswers[q.id];
        return {
          questionId: q.id,
          question: q.text,
          duration: s.duration,
          score: s.analysis.score,
          wpm: s.analysis.wpm,
          fillers: s.analysis.totalFillers,
          transcript: s.transcript,
        };
      });

    if (answers.length === 0) {
      showToast("Record at least one question before saving the session.");
      return;
    }

    const avgScore = Math.round(answers.reduce((a, b) => a + b.score, 0) / answers.length);
    const avgWpm = Math.round(answers.reduce((a, b) => a + b.wpm, 0) / answers.length);
    const totalFillers = answers.reduce((a, b) => a + b.fillers, 0);

    try {
      const data = await apiPostJson("/api/sessions", {
        packName: pack.name,
        mode: currentMode,
        avgScore,
        avgWpm,
        totalFillers,
        completedCount: answers.length,
        totalQuestions: pack.questions.length,
        answers,
      });
      if (data.ok) {
        showToast(`Session saved! Avg Score: ${avgScore}/100 (${answers.length}/${pack.questions.length} Qs)`);
      } else {
        showToast(`Could not save: ${data.error || "Unknown error"}`);
      }
    } catch {
      showToast("Could not save practice session.");
    }
  }

  async function openHistoryModal() {
    el.historyModal.classList.remove("hidden");
    el.historyList.innerHTML = '<p class="muted">Loading saved sessions...</p>';
    try {
      let sessions = [];
      if (isStaticMode && window.SpeakReadyBrowserEngine) {
        sessions = window.SpeakReadyBrowserEngine.loadLocalSessions();
      } else {
        const resp = await fetch("/api/sessions");
        const data = await resp.json();
        sessions = data.sessions || [];
      }
      if (!sessions.length) {
        el.historyList.innerHTML =
          '<p class="muted">No saved sessions yet. Complete a few questions and click "Save Session to History" in the All Questions tab.</p>';
        return;
      }

      el.historyList.innerHTML = "";
      sessions.forEach((s) => {
        const div = document.createElement("div");
        div.className = "history-item";
        div.innerHTML = `
          <div class="history-item-top">
            <strong>${escapeHtml(s.packName)}</strong>
            <span class="pill pill-success">Avg ${s.avgScore}/100</span>
          </div>
          <div class="history-meta">
            ${escapeHtml(s.timestamp)} • Mode: ${escapeHtml(s.mode)} •
            Completed: ${s.completedCount}/${s.totalQuestions} •
            Pace: ${s.avgWpm} WPM • Fillers: ${s.totalFillers}
          </div>
        `;
        el.historyList.appendChild(div);
      });
    } catch {
      el.historyList.innerHTML =
        '<p class="muted">Could not load sessions from local server.</p>';
    }
  }

  async function loadServerAiStatus() {
    try {
      const resp = await fetch("/api/ai-status");
      if (!resp.ok) throw new Error("static");
      const contentType = resp.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) throw new Error("static");
      const data = await resp.json();
      if (!data.ok) throw new Error("static");
      isStaticMode = false;
      if (data.serverKeys) {
        serverAiKeys = data.serverKeys;
      }
      // If current provider isn't ready and server detected an installed CLI/key, switch smoothly.
      if (!hasActiveApiKey(settings.aiProvider) && data.defaultProvider && serverAiKeys[data.defaultProvider]) {
        settings.aiProvider = data.defaultProvider;
        persistSettings();
        syncSettingsForm();
      }
      if (!settings.aiBaseUrl && data.openaiBaseUrl) {
        settings.aiBaseUrl = data.openaiBaseUrl;
      }
      if (!settings.aiModel && data.openaiModel) {
        settings.aiModel = data.openaiModel;
      }
    } catch {
      // Static web hosting (e.g., GitHub Pages) without Python backend
      isStaticMode = true;
      serverAiKeys = { agy: false, claude: false, kiro: false, gemini: false, openai: false };
      if (CLI_PROVIDERS.has(settings.aiProvider)) {
        settings.aiProvider = "gemini";
        persistSettings();
        syncSettingsForm();
      }
    }
  }

  function updateAiGenKeyStatus() {
    const provider = el.aiGenProvider.value || "agy";
    const typedKey = (el.aiGenApiKey.value || "").trim();
    const isCli = CLI_PROVIDERS.has(provider);
    if (el.aiGenKeyWrap) {
      el.aiGenKeyWrap.style.opacity = isCli ? "0.45" : "1";
      el.aiGenApiKey.disabled = isCli;
      el.aiGenApiKey.placeholder = isCli
        ? "No API key needed for local CLI"
        : "Paste API key (or leave blank if set in .env)...";
    }
    if (isCli) {
      if (serverAiKeys[provider]) {
        el.aiGenKeyStatus.textContent = `Ready (${provider} CLI)`;
        el.aiGenKeyStatus.className = "pill pill-success";
      } else {
        el.aiGenKeyStatus.textContent = `${provider} CLI not found`;
        el.aiGenKeyStatus.className = "pill pill-subtle";
      }
    } else if (typedKey) {
      el.aiGenKeyStatus.textContent = "Ready (key entered)";
      el.aiGenKeyStatus.className = "pill pill-success";
    } else if (serverAiKeys[provider]) {
      el.aiGenKeyStatus.textContent = "Ready (server .env)";
      el.aiGenKeyStatus.className = "pill pill-success";
    } else {
      el.aiGenKeyStatus.textContent = "API key needed";
      el.aiGenKeyStatus.className = "pill pill-subtle";
    }
  }

  function setBuilderMode(mode = "resume", clearError = true) {
    activeBuilderMode = mode === "topic" ? "topic" : "resume";
    const isTopic = activeBuilderMode === "topic";
    if (el.builderTabResume) el.builderTabResume.classList.toggle("active", !isTopic);
    if (el.builderTabTopic) el.builderTabTopic.classList.toggle("active", isTopic);
    if (el.builderPanelResume) el.builderPanelResume.classList.toggle("hidden", isTopic);
    if (el.builderPanelTopic) el.builderPanelTopic.classList.toggle("hidden", !isTopic);
    if (el.confirmAiGenBtn) {
      el.confirmAiGenBtn.textContent = isTopic
        ? "📚 Generate Topic Mock Interview"
        : "✨ Generate Custom Mock Interview";
    }
    if (clearError) el.aiGenError.classList.add("hidden");
  }

  function openAiGenModal(focusKeyInput = false, mode = "resume") {
    el.aiGenProvider.value = settings.aiProvider || "agy";
    el.aiGenApiKey.value = settings.aiApiKey || "";
    el.aiResumeContext.value = userProfile.resumeSummary || "";
    el.aiTargetRole.value = userProfile.targetRole || "";
    el.aiPersona.value = userProfile.persona || "hiring_manager";
    el.aiJdContext.value = userProfile.jobDescription || "";
    if (el.aiTopicInput) el.aiTopicInput.value = userProfile.lastTopic || "";
    if (el.aiTopicSubtopics) el.aiTopicSubtopics.value = userProfile.lastSubtopics || "";
    if (userProfile.resumeFilename) {
      el.resumeUploadMeta.textContent = `Loaded resume: ${userProfile.resumeFilename}`;
      el.resumeUploadMeta.classList.remove("hidden");
    } else {
      el.resumeUploadMeta.classList.add("hidden");
    }
    setBuilderMode(mode);
    el.aiGenError.classList.add("hidden");
    el.aiGenError.textContent = "";
    updateAiGenKeyStatus();
    el.aiGenModal.classList.remove("hidden");
    if (focusKeyInput && !CLI_PROVIDERS.has(el.aiGenProvider.value)) {
      setTimeout(() => el.aiGenApiKey.focus(), 60);
    } else if (mode === "topic" && el.aiTopicInput) {
      setTimeout(() => el.aiTopicInput.focus(), 60);
    }
  }

  async function handleResumeUpload(file) {
    if (!file) return;
    el.aiGenError.classList.add("hidden");
    el.resumeUploadMeta.textContent = `Reading ${file.name}...`;
    el.resumeUploadMeta.classList.remove("hidden");
    try {
      let data;
      if (isStaticMode && window.SpeakReadyBrowserEngine) {
        data = await window.SpeakReadyBrowserEngine.parseResumeInBrowser(file);
      } else {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const raw = String(reader.result || "");
            resolve(raw.includes(",") ? raw.split(",", 2)[1] : raw);
          };
          reader.onerror = () => reject(new Error("Could not read selected file."));
          reader.readAsDataURL(file);
        });
        const resp = await fetch("/api/parse-resume", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: file.name, contentBase64: base64 }),
        });
        data = await resp.json();
      }
      if (!data.ok || !data.text) {
        throw new Error(data.error || "Could not extract text from resume.");
      }
      el.aiResumeContext.value = data.text;
      userProfile.resumeFilename = data.filename;
      userProfile.resumeSummary = data.text;
      persistUserProfile();
      el.resumeUploadMeta.textContent = `✓ Extracted ${data.wordCount} words from ${data.filename}`;
      showToast(`Resume loaded (${data.wordCount} words)!`);
    } catch (err) {
      el.resumeUploadMeta.classList.add("hidden");
      el.aiGenError.textContent = err.message || "Could not parse resume file.";
      el.aiGenError.classList.remove("hidden");
    } finally {
      el.resumeFileInput.value = "";
    }
  }

  async function handleStudyDocUpload(file) {
    if (!file) return;
    el.aiGenError.classList.add("hidden");
    if (el.studyDocMeta) {
      el.studyDocMeta.textContent = `Reading ${file.name}...`;
      el.studyDocMeta.classList.remove("hidden");
    }
    try {
      let data;
      if (isStaticMode && window.SpeakReadyBrowserEngine) {
        data = await window.SpeakReadyBrowserEngine.parseResumeInBrowser(file);
      } else {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const raw = String(reader.result || "");
            resolve(raw.includes(",") ? raw.split(",", 2)[1] : raw);
          };
          reader.onerror = () => reject(new Error("Could not read file."));
          reader.readAsDataURL(file);
        });
        data = await apiPostJson("/api/parse-resume", {
          filename: file.name,
          contentBase64: base64,
        });
      }
      if (!data.ok || !data.text) {
        throw new Error(data.error || "Could not extract text from study document.");
      }
      if (el.aiTopicSubtopics) el.aiTopicSubtopics.value = data.text;
      if (el.aiTopicInput && !el.aiTopicInput.value.trim()) {
        const cleanTitle = data.filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
        el.aiTopicInput.value = cleanTitle || "Uploaded Study Document";
      }
      if (el.aiTopicStrictDoc) el.aiTopicStrictDoc.checked = true;
      userProfile.lastTopic = el.aiTopicInput ? el.aiTopicInput.value.trim() : userProfile.lastTopic;
      userProfile.lastSubtopics = data.text;
      persistUserProfile();
      if (el.studyDocMeta) {
        el.studyDocMeta.textContent = `✓ Loaded ${data.wordCount} words from ${data.filename} (strict doc mode enabled)`;
        el.studyDocMeta.classList.remove("hidden");
      }
      showToast(`Study doc loaded (${data.wordCount} words)! Questions will be based strictly on it.`);
    } catch (err) {
      if (el.studyDocMeta) el.studyDocMeta.classList.add("hidden");
      el.aiGenError.textContent = err.message || "Could not parse study document.";
      el.aiGenError.classList.remove("hidden");
    } finally {
      if (el.studyDocFileInput) el.studyDocFileInput.value = "";
    }
  }

  async function handleFetchStudyUrl() {
    const rawUrl = (el.studyUrlInput ? el.studyUrlInput.value : "").trim();
    if (!rawUrl) {
      el.aiGenError.textContent = "Paste a public GitHub .md or raw notes URL first.";
      el.aiGenError.classList.remove("hidden");
      return;
    }
    el.aiGenError.classList.add("hidden");
    if (el.fetchStudyUrlBtn) {
      el.fetchStudyUrlBtn.disabled = true;
      el.fetchStudyUrlBtn.textContent = "Loading...";
    }
    try {
      let data;
      if (isStaticMode && window.SpeakReadyBrowserEngine) {
        data = await window.SpeakReadyBrowserEngine.fetchStudyUrlInBrowser(rawUrl);
      } else {
        data = await apiPostJson("/api/fetch-study-url", { url: rawUrl });
      }
      if (!data.ok || !data.text) {
        throw new Error(data.error || "Could not load notes from URL.");
      }
      if (el.aiTopicSubtopics) el.aiTopicSubtopics.value = data.text;
      if (el.aiTopicInput && !el.aiTopicInput.value.trim()) {
        el.aiTopicInput.value = data.title || "Loaded Study Notes";
      }
      if (el.aiTopicStrictDoc) el.aiTopicStrictDoc.checked = true;
      userProfile.lastTopic = el.aiTopicInput ? el.aiTopicInput.value.trim() : userProfile.lastTopic;
      userProfile.lastSubtopics = data.text;
      persistUserProfile();
      if (el.studyDocMeta) {
        el.studyDocMeta.textContent = `✓ Loaded ${data.wordCount} words from link (strict doc mode enabled)`;
        el.studyDocMeta.classList.remove("hidden");
      }
      showToast(`Loaded ${data.wordCount} words from link!`);
    } catch (err) {
      el.aiGenError.textContent = err.message || "Could not load study link.";
      el.aiGenError.classList.remove("hidden");
    } finally {
      if (el.fetchStudyUrlBtn) {
        el.fetchStudyUrlBtn.disabled = false;
        el.fetchStudyUrlBtn.textContent = "🔗 Load Link";
      }
    }
  }

  function renderGapAnalysisCard(analysis) {
    const mkList = (title, items) => {
      if (!items || !items.length) return "";
      const lis = items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
      return `<div class="gap-section"><h5>${title}</h5><ul class="gap-list">${lis}</ul></div>`;
    };
    const strategy = analysis.prepStrategy
      ? `<div class="gap-strategy"><strong>Prep Strategy:</strong> ${escapeHtml(analysis.prepStrategy)}</div>`
      : "";
    el.gapAnalysisResult.innerHTML =
      mkList("Strong Matches", analysis.strongMatches) +
      mkList("Likely Interview Grill Areas", analysis.grillAreas) +
      mkList("Gaps / Topics to Brush Up", analysis.gapsToPrepare) +
      strategy;
    el.gapAnalysisResult.classList.remove("hidden");
  }

  async function analyzeResumeGap() {
    const provider = el.aiGenProvider.value || "agy";
    const apiKey = el.aiGenApiKey.value.trim();
    settings.aiProvider = provider;
    settings.aiApiKey = apiKey;
    persistSettings();

    userProfile.resumeSummary = el.aiResumeContext.value.trim();
    userProfile.targetRole = el.aiTargetRole.value.trim();
    userProfile.persona = el.aiPersona.value || "hiring_manager";
    userProfile.jobDescription = el.aiJdContext.value.trim();
    persistUserProfile();

    if (!userProfile.resumeSummary) {
      el.aiGenError.textContent = "Please upload or paste your resume first.";
      el.aiGenError.classList.remove("hidden");
      return;
    }
    if (!userProfile.targetRole && !userProfile.jobDescription) {
      el.aiGenError.textContent = "Please enter your target job role (or job description) first.";
      el.aiGenError.classList.remove("hidden");
      el.aiTargetRole.focus();
      return;
    }

    el.aiGenError.classList.add("hidden");
    el.analyzeGapBtn.disabled = true;
    el.analyzeGapBtn.textContent = "🔍 Analyzing resume vs. role...";
    try {
      const data = await apiPostJson("/api/ai-gap-analysis", {
        provider,
        apiKey,
        baseUrl: settings.aiBaseUrl,
        model: settings.aiModel,
        resumeSummary: userProfile.resumeSummary,
        targetRole: userProfile.targetRole,
        jobDescription: userProfile.jobDescription,
        persona: userProfile.persona,
      });
      if (!data.ok || !data.analysis) {
        throw new Error(data.error || "Gap analysis failed.");
      }
      renderGapAnalysisCard(data.analysis);
    } catch (err) {
      el.aiGenError.textContent = err.message || "Could not analyze resume vs. role.";
      el.aiGenError.classList.remove("hidden");
    } finally {
      el.analyzeGapBtn.disabled = false;
      el.analyzeGapBtn.textContent = "🔍 Analyze Resume vs. Target Role (Gap & Grill Areas)";
    }
  }

  function renderRubricCard(rubric) {
    if (!rubric || typeof rubric !== "object") return;
    const s = rubric.scores || {};
    const dims = [
      ["Structure & Clarity", s.structure],
      ["Role / Technical Depth", s.depth],
      ["Evidence & Grounding", s.grounding],
      ["Delivery & Pace", s.delivery],
    ];
    const barsHtml = dims
      .map(([label, val]) => {
        const num = Math.max(0, Math.min(10, Number(val) || 0));
        return `<div class="rubric-bar-item">
          <div class="rubric-bar-label"><span>${escapeHtml(label)}</span><strong>${num}/10</strong></div>
          <div class="rubric-bar-track"><div class="rubric-bar-fill" style="width:${num * 10}%"></div></div>
        </div>`;
      })
      .join("");
    const strengths = (rubric.strengths || [])
      .map((x) => `<li>${escapeHtml(x)}</li>`)
      .join("");
    const improvements = (rubric.improvements || [])
      .map((x) => `<li>${escapeHtml(x)}</li>`)
      .join("");
    const rewrite = rubric.rewrite
      ? `<div class="rubric-rewrite"><strong>Upgraded Spoken Rewrite:</strong><br/>"${escapeHtml(rubric.rewrite)}"</div>`
      : "";
    const followup = rubric.followupQuestion
      ? `<div class="micro-note"><strong>Likely Next Follow-Up:</strong> ${escapeHtml(rubric.followupQuestion)}</div>`
      : "";

    el.aiRubricCard.innerHTML = `
      <div class="rubric-header">
        <span>Objective Rubric Score</span>
        <span class="pill pill-accent">${escapeHtml(String(rubric.overallScore ?? "—"))}/100</span>
      </div>
      <div class="rubric-bars">${barsHtml}</div>
      ${strengths ? `<div class="gap-section"><h5>Strengths</h5><ul class="gap-list">${strengths}</ul></div>` : ""}
      ${improvements ? `<div class="gap-section"><h5>Improvements</h5><ul class="gap-list">${improvements}</ul></div>` : ""}
      ${rewrite}
      ${followup}
    `;
    el.aiRubricCard.classList.remove("hidden");
  }

  function collectExistingQuestionTexts() {
    const seen = new Set();
    Object.values(packs).forEach((p) => {
      (p.questions || []).forEach((q) => {
        if (q && q.text) seen.add(q.text);
      });
    });
    return Array.from(seen).slice(-25);
  }

  async function generateAiQuestions() {
    const provider = el.aiGenProvider.value || "agy";
    const apiKey = el.aiGenApiKey.value.trim();

    settings.aiProvider = provider;
    settings.aiApiKey = apiKey;
    persistSettings();
    syncSettingsForm();

    userProfile.resumeSummary = el.aiResumeContext.value.trim();
    userProfile.targetRole = el.aiTargetRole.value.trim();
    userProfile.persona = el.aiPersona.value || "hiring_manager";
    userProfile.jobDescription = el.aiJdContext.value.trim();
    userProfile.lastTopic = el.aiTopicInput ? el.aiTopicInput.value.trim() : "";
    userProfile.lastSubtopics = el.aiTopicSubtopics ? el.aiTopicSubtopics.value.trim() : "";
    persistUserProfile();

    const isTopic = activeBuilderMode === "topic";
    if (isTopic) {
      if (!userProfile.lastTopic && !userProfile.lastSubtopics) {
        el.aiGenError.textContent = "Pick a topic chip or type any topic you want to practice (e.g., RAG, Docker, SQL).";
        el.aiGenError.classList.remove("hidden");
        el.aiTopicInput?.focus();
        return;
      }
    } else if (!userProfile.resumeSummary && !userProfile.targetRole && !userProfile.jobDescription) {
      el.aiGenError.textContent = "Please upload/paste your resume or enter a target job role first.";
      el.aiGenError.classList.remove("hidden");
      el.aiTargetRole.focus();
      return;
    }

    if (!hasActiveApiKey(provider)) {
      el.aiGenError.textContent = CLI_PROVIDERS.has(provider)
        ? `${provider} CLI was not found on PATH. Switch to an installed CLI or enter a Gemini/OpenAI API key.`
        : "Please enter an API key above (or switch to a local CLI like agy / claude / kiro).";
      el.aiGenError.classList.remove("hidden");
      return;
    }

    const count = Number(el.aiGenCount.value) || 5;
    const focus = el.aiGenFocus.value || "balanced";
    const difficulty = el.aiGenDifficulty.value || "standard";
    const topicStyle = el.aiTopicStyle ? el.aiTopicStyle.value : "concept_practical";
    const linkResume = Boolean(el.aiTopicLinkResume && el.aiTopicLinkResume.checked);
    const strictStudyDoc = Boolean(el.aiTopicStrictDoc && el.aiTopicStrictDoc.checked);
    const includeIntro = el.aiIncludeIntro ? Boolean(el.aiIncludeIntro.checked) : true;

    el.aiGenError.classList.add("hidden");
    el.confirmAiGenBtn.disabled = true;
    el.confirmAiGenBtn.textContent = isTopic
      ? `📚 Building ${count} ${userProfile.lastTopic || "topic"} questions...`
      : `✨ Building ${count} tailored questions...`;
    showToast("Contacting AI engine to build your mock questions...");

    try {
      const data = await apiPostJson("/api/ai-generate-questions", {
        mode: activeBuilderMode,
        provider,
        apiKey,
        baseUrl: settings.aiBaseUrl,
        model: settings.aiModel,
        count,
        focus,
        difficulty,
        persona: userProfile.persona,
        targetRole: isTopic ? userProfile.lastTopic : userProfile.targetRole,
        topic: userProfile.lastTopic,
        subtopics: userProfile.lastSubtopics,
        topicStyle,
        linkResume,
        strictStudyDoc,
        includeIntro,
        targetSeconds: settings.targetSeconds,
        resumeSummary: userProfile.resumeSummary,
        jobDescription: userProfile.jobDescription,
        existingQuestions: collectExistingQuestionTexts(),
      });
      if (!data.ok || !Array.isArray(data.questions) || !data.questions.length) {
        throw new Error(data.error || "Failed to generate questions.");
      }

      const now = new Date();
      const timeLabel = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const packId = `ai_pack_${Date.now()}`;
      const packObj = {
        id: packId,
        name: `${isTopic ? "📚" : "✨"} ${data.packTitle} (${timeLabel})`,
        description: isTopic
          ? `Focused topic drill on ${userProfile.lastTopic || "custom topic"} (${difficulty}).`
          : `Tailored ${focus} mock for ${userProfile.targetRole || "your target role"} (${difficulty}).`,
        targetRole: isTopic ? `${userProfile.lastTopic} (Topic Drill)` : userProfile.targetRole,
        persona: isTopic ? "technical" : userProfile.persona,
        isAiPack: true,
        questions: data.questions,
      };

      packs[packId] = packObj;
      upsertSavedAiPack(packObj);
      currentPackId = packId;
      currentIndex = 0;

      populatePackSelector();
      el.aiGenModal.classList.add("hidden");
      renderQuestion({ autoRead: true });
      showToast(`Generated ${data.questions.length} tailored questions! Listen to Q1.`);
    } catch (err) {
      el.aiGenError.textContent = err.message || "Could not generate questions. Check your AI engine settings.";
      el.aiGenError.classList.remove("hidden");
      el.aiGenError.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } finally {
      el.confirmAiGenBtn.disabled = false;
      setBuilderMode(activeBuilderMode, false);
    }
  }

  async function requestAiFollowUp() {
    if (isRecording) return;
    const q = currentQuestion();
    const saved = sessionAnswers[q.id];
    const transcript = (saved?.transcript || el.transcriptBox.value || "").trim();

    if (!transcript) {
      showToast("Record or enter your answer first so the AI can ask a follow-up.");
      return;
    }

    if (!hasActiveApiKey(settings.aiProvider)) {
      showToast("Configure an AI provider (agy CLI or API key) in Build Mock / Settings first.");
      openAiGenModal(true);
      return;
    }

    el.aiFollowUpBtn.disabled = true;
    el.aiFollowUpBtn.textContent = "🤖 Thinking...";

    try {
      const pack = currentPack();
      const data = await apiPostJson("/api/ai-followup", {
        provider: settings.aiProvider,
        apiKey: settings.aiApiKey,
        baseUrl: settings.aiBaseUrl,
        model: settings.aiModel,
        question: q.text,
        transcript,
        duration: saved?.duration || 45,
        targetRole: pack.targetRole || userProfile.targetRole,
        persona: pack.persona || userProfile.persona,
        resumeSummary: userProfile.resumeSummary,
        jobDescription: userProfile.jobDescription,
        previousQuestions: pack.questions.map((item) => item.text),
      });
      if (!data.ok || !data.question) {
        throw new Error(data.error || "Could not generate follow-up question.");
      }

      const insertAt = currentIndex + 1;
      pack.questions.splice(insertAt, 0, data.question);
      if (pack.isAiPack) {
        upsertSavedAiPack(pack);
      }

      currentIndex = insertAt;
      renderQuestion({ autoRead: true });
      showToast("AI Interviewer asked a live follow-up based on your answer!");
    } catch (err) {
      showToast(err.message || "Could not get AI follow-up.");
    } finally {
      el.aiFollowUpBtn.disabled = false;
      el.aiFollowUpBtn.textContent = "🤖 Ask Follow-Up";
    }
  }

  function deleteCurrentAiPack() {
    const pack = currentPack();
    if (!pack || !pack.isAiPack) return;
    pack.questions.forEach((q) => {
      if (sessionAnswers[q.id]?.blobUrl) {
        URL.revokeObjectURL(sessionAnswers[q.id].blobUrl);
      }
      delete sessionAnswers[q.id];
    });
    removeSavedAiPack(pack.id);
    currentPackId = "warmup_general";
    currentIndex = 0;
    populatePackSelector();
    renderQuestion({ autoRead: false });
    showToast("Deleted custom AI pack.");
  }

  async function requestAiDeepCoach() {
    const q = currentQuestion();
    const saved = sessionAnswers[q.id];
    if (!saved || !saved.transcript) {
      showToast("Record or enter your answer transcript first.");
      return;
    }

    el.aiCoachBtn.disabled = true;
    el.aiCoachBtn.textContent = "Grading...";
    el.aiRubricCard.classList.add("hidden");
    el.aiCoachOutput.classList.remove("hidden");
    el.aiCoachOutput.textContent = "Grading your answer against the 4-dimension rubric...";

    try {
      const pack = currentPack();
      const data = await apiPostJson("/api/ai-feedback", {
        provider: settings.aiProvider,
        apiKey: settings.aiApiKey,
        baseUrl: settings.aiBaseUrl,
        model: settings.aiModel,
        question: q.text,
        transcript: saved.transcript,
        duration: saved.duration,
        targetSeconds: settings.targetSeconds,
        targetRole: pack.targetRole || userProfile.targetRole,
        persona: pack.persona || userProfile.persona,
        resumeSummary: userProfile.resumeSummary,
        sampleAnswer: q.sample || "",
      });
      if (data.ok) {
        saved.aiFeedback = data.feedback;
        saved.aiRubric = data.rubric || null;
        if (data.rubric) {
          renderRubricCard(data.rubric);
          el.aiCoachOutput.classList.add("hidden");
        } else {
          el.aiCoachOutput.textContent = data.feedback;
        }
      } else {
        el.aiCoachOutput.textContent = `Note: ${data.error}`;
      }
    } catch {
      el.aiCoachOutput.textContent =
        "Could not reach /api/ai-feedback. Make sure server.py is running.";
    } finally {
      el.aiCoachBtn.disabled = false;
      el.aiCoachBtn.textContent = "✨ Grade With AI Rubric";
    }
  }

  async function generateHiringReport() {
    const pack = currentPack();
    const answered = (pack.questions || [])
      .filter((q) => sessionAnswers[q.id] && sessionAnswers[q.id].transcript)
      .map((q) => {
        const s = sessionAnswers[q.id];
        return {
          question: q.text,
          category: q.category,
          transcript: s.transcript,
          duration: s.duration || 0,
          wpm: s.analysis?.wpm || 0,
          fillers: s.analysis?.fillerCount || 0,
          score: s.analysis?.overallScore || 0,
        };
      });

    if (!answered.length) {
      showToast("Answer at least one question before generating a Hiring Report.");
      return;
    }

    el.hiringReportBody.innerHTML = '<p class="muted">Analyzing your session and preparing your Hiring Verdict Report...</p>';
    el.hiringReportModal.classList.remove("hidden");
    lastHiringReportMd = "";

    try {
      const data = await apiPostJson("/api/ai-session-report", {
        provider: settings.aiProvider,
        apiKey: settings.aiApiKey,
        baseUrl: settings.aiBaseUrl,
        model: settings.aiModel,
        targetRole: pack.targetRole || userProfile.targetRole || pack.name,
        persona: pack.persona || userProfile.persona,
        answers: answered,
      });
      if (!data.ok || !data.report) {
        throw new Error(data.error || "Could not generate report.");
      }
      const r = data.report;
      const strengths = (r.topStrengths || []).map((x) => `<li>${escapeHtml(x)}</li>`).join("");
      const imps = (r.topImprovements || []).map((x) => `<li>${escapeHtml(x)}</li>`).join("");
      el.hiringReportBody.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
          <span class="verdict-pill">${escapeHtml(r.verdict || "Reviewed")}</span>
          <span class="pill pill-accent">Overall: ${escapeHtml(String(r.overallScore ?? "—"))}/100</span>
        </div>
        <p>${escapeHtml(r.summary || "")}</p>
        ${strengths ? `<div class="gap-section"><h5>Top Strengths</h5><ul class="gap-list">${strengths}</ul></div>` : ""}
        ${imps ? `<div class="gap-section"><h5>Top Improvements</h5><ul class="gap-list">${imps}</ul></div>` : ""}
        ${r.nextDrill ? `<div class="gap-strategy"><strong>Recommended 10-Min Next Drill:</strong> ${escapeHtml(r.nextDrill)}</div>` : ""}
      `;
      lastHiringReportMd = [
        `# SpeakReady Hiring Report — ${pack.targetRole || userProfile.targetRole || pack.name}`,
        `**Verdict:** ${r.verdict || "Reviewed"} (${r.overallScore ?? "—"}/100)`,
        "",
        r.summary || "",
        "",
        "## Top Strengths",
        ...(r.topStrengths || []).map((x) => `- ${x}`),
        "",
        "## Top Improvements",
        ...(r.topImprovements || []).map((x) => `- ${x}`),
        "",
        r.nextDrill ? `## Next 10-Min Drill\n${r.nextDrill}` : "",
      ].join("\n");
    } catch (err) {
      el.hiringReportBody.innerHTML = `<p class="muted">${escapeHtml(err.message || "Could not generate report.")}</p>`;
    }
  }

  // ---------------------------------------------------------------------------
  // Event Wiring & Init
  // ---------------------------------------------------------------------------
  function syncSettingsForm() {
    const fmtRate = `${Number(settings.voiceRate).toFixed(2).replace(/0$/, "")}x`;
    el.voiceRate.value = settings.voiceRate;
    el.voiceRateVal.textContent = fmtRate;
    if (el.inlineVoiceRate) el.inlineVoiceRate.value = settings.voiceRate;
    if (el.inlineVoiceRateVal) el.inlineVoiceRateVal.textContent = fmtRate;
    el.prepSeconds.value = String(settings.prepSeconds);
    el.targetSeconds.value = String(settings.targetSeconds);
    el.autoSpeakToggle.checked = Boolean(settings.autoSpeak);
    if (el.handsFreeToggle) el.handsFreeToggle.checked = Boolean(settings.handsFree);
    el.aiProvider.value = settings.aiProvider || "agy";
    el.aiApiKey.value = settings.aiApiKey || "";
    if (el.aiBaseUrl) el.aiBaseUrl.value = settings.aiBaseUrl || "";
    if (el.aiModel) el.aiModel.value = settings.aiModel || "";
  }

  function wireEvents() {
    el.enableCameraBtn.addEventListener("click", enableCamera);
    if (el.heroBuildMockBtn) {
      el.heroBuildMockBtn.addEventListener("click", () => openAiGenModal(false, "resume"));
    }
    if (el.heroTopicDrillBtn) {
      el.heroTopicDrillBtn.addEventListener("click", () => openAiGenModal(false, "topic"));
    }
    el.recordBtn.addEventListener("click", handleRecordClick);
    el.rerecordBtn.addEventListener("click", handleRecordClick);
    el.stopBtn.addEventListener("click", stopRecording);
    el.skipPrepBtn.addEventListener("click", beginActualRecording);

    el.toggleViewBtn.addEventListener("click", () => {
      if (showingPlayback) switchToLiveView();
      else switchToPlaybackView();
    });

    el.prevBtn.addEventListener("click", () => {
      if (isRecording || currentIndex <= 0) return;
      currentIndex -= 1;
      renderQuestion({ autoRead: true });
    });

    el.nextBtn.addEventListener("click", () => {
      if (isRecording || currentIndex >= currentPack().questions.length - 1) return;
      currentIndex += 1;
      renderQuestion({ autoRead: true });
    });

    el.packSelect.addEventListener("change", (e) => {
      if (isRecording) return;
      currentPackId = e.target.value;
      currentIndex = 0;
      renderQuestion({ autoRead: true });
      showToast(`Switched to: ${currentPack().name}`);
    });

    el.modeSelect.addEventListener("change", (e) => {
      currentMode = e.target.value;
      renderQuestion({ autoRead: false });
      const labels = {
        guided: "Guided Mode: cues + collapsible sample answer shown.",
        cue: "Cue-Card Mode: short keywords pinned below your webcam lens.",
        exam: "Real Exam Mode: hints hidden + auto-stop at timer limit!",
      };
      showToast(labels[currentMode]);
    });

    el.speakQuestionBtn.addEventListener("click", () =>
      speakText(questionSpeechText(currentQuestion()), null, null, { autoRecordIfHandsFree: true })
    );
    el.stopSpeakBtn.addEventListener("click", () => {
      clearHandsFreeTimer();
      stopSpeaking();
    });

    if (el.handsFreeToggle) {
      el.handsFreeToggle.addEventListener("change", (e) => {
        settings.handsFree = e.target.checked;
        persistSettings();
        if (!settings.handsFree) {
          clearHandsFreeTimer();
          showToast("Hands-Free Flow turned off.");
        } else {
          if (!settings.autoSpeak) {
            settings.autoSpeak = true;
            el.autoSpeakToggle.checked = true;
            persistSettings();
          }
          showToast("Hands-Free Flow ON: turn on Camera & Mic, and recording starts automatically after AI finishes asking!");
        }
      });
    }
    if (el.handsFreeStayBtn) {
      el.handsFreeStayBtn.addEventListener("click", () => {
        clearHandsFreeTimer();
        showToast("Paused auto-advance — review your feedback anytime.");
      });
    }
    if (el.handsFreeNextNowBtn) {
      el.handsFreeNextNowBtn.addEventListener("click", () => {
        clearHandsFreeTimer();
        if (currentIndex < currentPack().questions.length - 1) {
          currentIndex += 1;
          renderQuestion({ autoRead: true });
        }
      });
    }
    if (el.handsFreeFollowUpBtn) {
      el.handsFreeFollowUpBtn.addEventListener("click", () => {
        clearHandsFreeTimer();
        requestAiFollowUp();
      });
    }

    el.autoSpeakToggle.addEventListener("change", (e) => {
      settings.autoSpeak = e.target.checked;
      persistSettings();
    });

    el.toggleSampleBtn.addEventListener("click", () => {
      const hidden = el.sampleAnswerText.classList.toggle("hidden");
      el.toggleSampleBtn.textContent = hidden ? "Show Sample" : "Hide Sample";
    });

    el.tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => activateTab(btn.dataset.tab));
    });

    el.transcriptBox.addEventListener("input", () => {
      updateLiveWordCount(el.transcriptBox.value);
      if (!isRecording && el.transcriptBox.value.trim().length > 0) {
        el.reanalyzeBtn.classList.remove("hidden");
      }
    });

    el.reanalyzeBtn.addEventListener("click", () => {
      const q = currentQuestion();
      const text = el.transcriptBox.value.trim();
      const existing = sessionAnswers[q.id];
      const duration = existing ? existing.duration : Math.max(15, Math.round(countWords(text) / 2.2));
      const analysis = analyzeAnswer(text, duration, q);

      sessionAnswers[q.id] = {
        attempts: existing ? existing.attempts : 1,
        blobUrl: existing ? existing.blobUrl : null,
        duration,
        transcript: text,
        analysis,
        aiFeedback: null,
      };
      renderFeedback(sessionAnswers[q.id], q);
      renderSessionOverview();
      updateAttemptBadge();
      activateTab("feedback");
      showToast("Feedback updated from edited transcript!");
    });

    el.aiFollowUpBtn.addEventListener("click", requestAiFollowUp);
    el.aiCoachBtn.addEventListener("click", requestAiDeepCoach);
    if (el.hiringReportBtn) el.hiringReportBtn.addEventListener("click", generateHiringReport);
    if (el.printReportBtn) {
      el.printReportBtn.addEventListener("click", () => window.print());
    }
    if (el.copyReportMdBtn) {
      el.copyReportMdBtn.addEventListener("click", async () => {
        if (!lastHiringReportMd) return;
        try {
          await navigator.clipboard.writeText(lastHiringReportMd);
          showToast("Copied Markdown report to clipboard!");
        } catch {
          showToast("Could not copy automatically.");
        }
      });
    }
    el.saveSessionBtn.addEventListener("click", saveCurrentSession);
    el.deleteAiPackBtn.addEventListener("click", deleteCurrentAiPack);

    // Universal Resume + Topic Drill Builder Modal
    el.aiGenBtn.addEventListener("click", () => openAiGenModal(false, "resume"));
    if (el.topicDrillBtn) {
      el.topicDrillBtn.addEventListener("click", () => openAiGenModal(false, "topic"));
    }
    if (el.builderTabResume) {
      el.builderTabResume.addEventListener("click", () => setBuilderMode("resume"));
    }
    if (el.builderTabTopic) {
      el.builderTabTopic.addEventListener("click", () => setBuilderMode("topic"));
    }
    if (el.topicPresetChips) {
      el.topicPresetChips.querySelectorAll(".topic-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
          el.topicPresetChips.querySelectorAll(".topic-chip").forEach((c) => c.classList.remove("selected"));
          chip.classList.add("selected");
          if (el.aiTopicInput) el.aiTopicInput.value = chip.dataset.topic || "";
          if (el.aiTopicSubtopics) el.aiTopicSubtopics.value = chip.dataset.subtopics || "";
          el.aiGenError.classList.add("hidden");
        });
      });
    }
    el.aiGenProvider.addEventListener("change", updateAiGenKeyStatus);
    el.aiGenApiKey.addEventListener("input", updateAiGenKeyStatus);
    if (el.resumeFileInput) {
      el.resumeFileInput.addEventListener("change", (e) => handleResumeUpload(e.target.files?.[0]));
    }
    if (el.studyDocFileInput) {
      el.studyDocFileInput.addEventListener("change", (e) => handleStudyDocUpload(e.target.files?.[0]));
    }
    if (el.fetchStudyUrlBtn) {
      el.fetchStudyUrlBtn.addEventListener("click", handleFetchStudyUrl);
    }
    if (el.analyzeGapBtn) {
      el.analyzeGapBtn.addEventListener("click", analyzeResumeGap);
    }
    el.confirmAiGenBtn.addEventListener("click", generateAiQuestions);

    el.resetSessionBtn.addEventListener("click", () => {
      currentPack().questions.forEach((q) => {
        if (sessionAnswers[q.id]?.blobUrl) {
          URL.revokeObjectURL(sessionAnswers[q.id].blobUrl);
        }
        delete sessionAnswers[q.id];
      });
      currentIndex = 0;
      renderQuestion({ autoRead: false });
      showToast("Cleared recordings for this pack.");
    });

    // Modals
    el.settingsBtn.addEventListener("click", () => {
      syncSettingsForm();
      el.settingsModal.classList.remove("hidden");
    });

    const formatRateLabel = (val) => `${Number(val).toFixed(2).replace(/0$/, "")}x`;

    if (el.inlineVoiceSelect) {
      el.inlineVoiceSelect.addEventListener("change", () => {
        settings.voiceURI = el.inlineVoiceSelect.value;
        el.voiceSelect.value = settings.voiceURI;
        persistSettings();
        speakText(currentQuestion().text);
      });
    }

    if (el.inlineVoiceRate) {
      el.inlineVoiceRate.addEventListener("input", () => {
        const rate = Number(el.inlineVoiceRate.value);
        const label = formatRateLabel(rate);
        if (el.inlineVoiceRateVal) el.inlineVoiceRateVal.textContent = label;
        el.voiceRate.value = rate;
        el.voiceRateVal.textContent = label;
        settings.voiceRate = rate;
        persistSettings();
      });
      el.inlineVoiceRate.addEventListener("change", () => {
        const speakingNow =
          ("speechSynthesis" in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) ||
          (activeAudio && !activeAudio.paused);
        if (speakingNow) {
          speakText(currentQuestion().text);
        }
      });
    }

    el.voiceRate.addEventListener("input", () => {
      const label = formatRateLabel(el.voiceRate.value);
      el.voiceRateVal.textContent = label;
      if (el.inlineVoiceRate) el.inlineVoiceRate.value = el.voiceRate.value;
      if (el.inlineVoiceRateVal) el.inlineVoiceRateVal.textContent = label;
    });

    if (el.testVoiceBtn) {
      el.testVoiceBtn.addEventListener("click", () => {
        speakText(
          "Hello! I am your AI interviewer. Take a deep breath and answer clearly in about sixty seconds.",
          el.voiceSelect.value,
          Number(el.voiceRate.value)
        );
      });
    }

    el.saveSettingsBtn.addEventListener("click", () => {
      settings.voiceURI = el.voiceSelect.value;
      if (el.inlineVoiceSelect) el.inlineVoiceSelect.value = settings.voiceURI;
      settings.voiceRate = Number(el.voiceRate.value);
      if (el.inlineVoiceRate) el.inlineVoiceRate.value = settings.voiceRate;
      if (el.inlineVoiceRateVal) el.inlineVoiceRateVal.textContent = formatRateLabel(settings.voiceRate);
      settings.prepSeconds = Number(el.prepSeconds.value);
      settings.targetSeconds = Number(el.targetSeconds.value);
      settings.aiProvider = el.aiProvider.value;
      settings.aiApiKey = el.aiApiKey.value.trim();
      if (el.aiBaseUrl) settings.aiBaseUrl = el.aiBaseUrl.value.trim();
      if (el.aiModel) settings.aiModel = el.aiModel.value.trim();
      persistSettings();
      renderQuestion({ autoRead: false });
      showToast("Settings saved!");
    });

    el.addQuestionBtn.addEventListener("click", () => {
      el.customQText.value = "";
      el.customQCues.value = "";
      el.customQSample.value = "";
      el.addQuestionModal.classList.remove("hidden");
    });

    el.confirmAddQuestionBtn.addEventListener("click", () => {
      const text = el.customQText.value.trim();
      if (!text) {
        showToast("Please enter a question.");
        return;
      }
      const cues = el.customQCues.value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const qObj = {
        id: `custom_${Date.now()}`,
        category: el.customQCategory.value.trim() || "Custom",
        text,
        cues: cues.length ? cues : ["Clear opening", "Concrete example", "Wrap up in 60s"],
        structure: "Context -> Key Points -> Example -> Takeaway.",
        tip: "Keep your answer focused and under 60 seconds.",
        sample: el.customQSample.value.trim(),
        concepts: cues.map((c) => ({
          label: c,
          terms: c
            .toLowerCase()
            .split(/\s+/)
            .filter((w) => w.length > 2),
        })),
      };

      packs[currentPackId].questions.push(qObj);
      saveCustomQuestion(currentPackId, qObj);
      currentIndex = packs[currentPackId].questions.length - 1;
      el.addQuestionModal.classList.add("hidden");
      renderQuestion({ autoRead: false });
      showToast("Custom question added!");
    });

    el.historyBtn.addEventListener("click", openHistoryModal);

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById(btn.dataset.close)?.classList.add("hidden");
      });
    });

    // Keyboard shortcut: Space to stop while recording (when not typing in textarea)
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        el.settingsModal.classList.add("hidden");
        el.addQuestionModal.classList.add("hidden");
        el.historyModal.classList.add("hidden");
        el.aiGenModal.classList.add("hidden");
        if (el.hiringReportModal) el.hiringReportModal.classList.add("hidden");
      }
    });
  }

  function init() {
    if (!SpeechRecognitionAPI) {
      el.speechSupportTag.textContent = "Live captions need Chrome/Edge (manual edit works)";
    }

    if ("speechSynthesis" in window) {
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
    loadServerVoices();
    loadServerAiStatus();

    populatePackSelector();
    syncSettingsForm();
    wireEvents();
    renderQuestion({ autoRead: false });
  }

  init();
})();

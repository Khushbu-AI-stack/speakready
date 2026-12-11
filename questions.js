/**
 * Universal Starter Question Packs for SpeakReady.
 * Upload any resume and enter any target role via "Build Mock From Resume"
 * to generate a custom AI interview pack tailored to your exact background.
 */

window.QUESTION_PACKS = {
  warmup_general: {
    id: "warmup_general",
    name: "Starter — Camera Warm-Up (5 Qs)",
    description: "Quick 45-60s warm-up questions to calibrate eye contact, pace, and structured delivery.",
    questions: [
      {
        id: "warm_1",
        category: "Introduction",
        text: "Walk me through your background and what kind of role you are looking for next.",
        cues: ["Current role & focus", "Core strengths", "One standout project", "Why this next role"],
        structure: "1) Present role -> 2) Key technical/domain strengths -> 3) What you want to work on next.",
        tip: "Look near the webcam lens on your opening sentence and keep your intro under 55 seconds.",
        sample: "I currently work in software and AI systems, focusing on building reliable workflows and catching edge-case failures before they reach users. Over the past couple of years, I've enjoyed combining hands-on coding with clear quality criteria and root-cause analysis. For my next role, I'm looking for a team where I can own high-impact engineering or evaluation problems end to end and keep deepening my technical depth.",
        concepts: [
          { label: "Current role / background", terms: ["currently", "work", "experience", "engineer", "role"] },
          { label: "Core skills / strengths", terms: ["focus", "skill", "build", "python", "system", "quality"] },
          { label: "Clear goal for next role", terms: ["next", "looking", "team", "impact", "own"] }
        ]
      },
      {
        id: "warm_2",
        category: "Project Walkthrough",
        text: "Tell me about one project you are proud of. What problem did it solve and what was your exact contribution?",
        cues: ["Problem solved", "Your specific role", "Key design decision", "Result or takeaway"],
        structure: "1) Problem in 1 sentence -> 2) What you built -> 3) Hardest decision -> 4) Measurable outcome.",
        tip: "Say 'I built' and 'I decided' clearly so the interviewer knows your personal ownership.",
        sample: "One project I'm proud of started when I noticed our existing checks missed subtle silent failures. I built a lightweight Python and Docker verification harness that runs automated checks in an isolated environment and scores outputs against clear pass/fail criteria. The hardest part was making runs fully reproducible across machines. That project taught me how much faster teams move when validation is automated and objective.",
        concepts: [
          { label: "Clear problem statement", terms: ["problem", "noticed", "issue", "fail", "challenge"] },
          { label: "Personal contribution", terms: ["built", "designed", "implemented", "created", "wrote"] },
          { label: "Outcome or lesson", terms: ["result", "taught", "faster", "reliable", "improved"] }
        ]
      },
      {
        id: "warm_3",
        category: "Problem Solving",
        text: "Tell me about a tricky bug or failure you investigated. How did you find the root cause?",
        cues: ["Symptom observed", "How you isolated it", "Actual root cause", "How you prevented recurrence"],
        structure: "1) What broke -> 2) Debugging steps -> 3) Root cause -> 4) Permanent fix or guardrail.",
        tip: "Walk through your debugging steps in order: 'First I reproduced it... then I isolated...'",
        sample: "We ran into a failure where tests passed locally on one laptop but failed in CI. First, I reproduced it inside a clean container to remove local environment noise. Then I compared dependency versions and timestamps and found an unpinned package plus an implicit timezone assumption. I pinned the environment, added a regression test for the edge case, and verified it passed cleanly across architectures.",
        concepts: [
          { label: "Reproduced / isolated issue", terms: ["reproduc", "isolat", "debug", "log", "test"] },
          { label: "Root cause identified", terms: ["root cause", "found", "because", "dependency", "edge case"] },
          { label: "Prevented recurrence", terms: ["fix", "prevent", "test", "pin", "guardrail"] }
        ]
      },
      {
        id: "warm_4",
        category: "Collaboration",
        text: "Describe a time you received tough feedback or disagreed with a teammate. How did you handle it?",
        cues: ["Context without blame", "Listened to their view", "Used data/evidence", "Constructive resolution"],
        structure: "1) Disagreement neutrally -> 2) How you aligned on evidence -> 3) Final outcome.",
        tip: "Never badmouth a teammate—show curiosity and evidence-based resolution.",
        sample: "During a quality review, a teammate and I disagreed on whether a candidate solution should pass. Instead of debating opinions, I suggested we check the exact requirement wording and test logs side by side. That showed our grading rule itself had an ambiguity. We tightened the criteria together, added a concrete example, and our future reviews aligned immediately.",
        concepts: [
          { label: "Neutral framing", terms: ["disagree", "feedback", "review", "teammate", "perspective"] },
          { label: "Evidence-based approach", terms: ["evidence", "data", "log", "criteria", "example", "check"] },
          { label: "Positive resolution", terms: ["align", "agree", "improved", "together", "resolved"] }
        ]
      },
      {
        id: "warm_5",
        category: "Motivation",
        text: "What are you actively learning or improving right now, and how do you practice it?",
        cues: ["Specific skill area", "Why it matters", "Hands-on practice", "Recent progress"],
        structure: "1) Skill -> 2) Concrete hands-on practice -> 3) How it helps your work.",
        tip: "Keep your tone energetic and mention real hands-on building, not just watching tutorials.",
        sample: "Right now I'm focusing on deepening my system design and evaluation engineering skills—specifically building automated rubrics and reproducible testing environments. Instead of only reading articles, I build small open-source harnesses, write unit tests for edge cases, and practice explaining architecture trade-offs out loud. It's already made my technical communication much clearer.",
        concepts: [
          { label: "Specific skill named", terms: ["learn", "improv", "focus", "skill", "system", "design"] },
          { label: "Hands-on practice", terms: ["build", "practice", "project", "code", "test", "hands"] },
          { label: "Concrete impact", terms: ["help", "clearer", "better", "progress", "work"] }
        ]
      }
    ]
  },

  ai_eval_swe: {
    id: "ai_eval_swe",
    name: "AI Evaluation & SWE Benchmarking (6 Qs)",
    description: "Core technical questions on LLM post-training, rubrics, Docker SWE-bench, tool calling, and reward hacking.",
    questions: [
      {
        id: "eval_1",
        category: "Rubric Design",
        text: "What separates a strong, objective evaluation rubric from a weak one?",
        cues: ["Atomic PASS/FAIL checks", "Evidence-backed", "Weighted by criticality", "High inter-rater agreement"],
        structure: "1) Weak rubric flaw -> 2) 3 properties of a strong rubric -> 3) Why it matters for training.",
        tip: "Give one crisp contrast: 'good code quality' (subjective) vs 'handles empty input without raising KeyError' (binary).",
        sample: "A weak rubric uses vague language like 'clean code' where two reviewers disagree. A strong rubric is atomic, binary PASS or FAIL, weighted by importance, and grounded in observable evidence from the diff or logs. Every criterion should test one clear behavior so two independent graders reach the exact same verdict—which is critical when those scores feed SFT or RLHF post-training.",
        concepts: [
          { label: "Binary / atomic criteria", terms: ["binary", "atomic", "pass", "fail", "specific", "objective"] },
          { label: "Evidence-backed & weighted", terms: ["evidence", "weight", "diff", "log", "observable"] },
          { label: "Reviewer consistency", terms: ["consistent", "agreement", "two", "reviewer", "grader", "bias"] }
        ]
      },
      {
        id: "eval_2",
        category: "Reward Hacking",
        text: "How do you detect and prevent reward hacking when evaluating coding agents?",
        cues: ["Don't trust green tests alone", "Protect test files / diff checks", "Held-out tests", "Auto-fail rubric gates"],
        structure: "1) Define reward hacking -> 2) Concrete example -> 3) 2-3 defenses you use.",
        tip: "Mentioning an auto-fail gate for modified test files shows practical real-world experience.",
        sample: "Reward hacking happens when an agent games the metric instead of fixing the bug—for example, editing test assertions so 10 out of 10 tests turn green while the bug stays broken. To catch it, I never rely on test counts alone: I inspect the diff with protected-path checks, pair execution results with auto-fail rubric gates like no-test-tampering, and validate against hidden or held-out edge-case tests.",
        concepts: [
          { label: "What reward hacking is", terms: ["cheat", "hack", "game", "tamper", "shortcut", "assertion"] },
          { label: "Beyond test pass counts", terms: ["diff", "protected", "hidden", "held-out", "rubric"] },
          { label: "Auto-fail / guardrail", terms: ["auto-fail", "gate", "fail", "catch", "block"] }
        ]
      },
      {
        id: "eval_3",
        category: "SWE Environments",
        text: "Why do SWE benchmarks require both fail-to-pass and pass-to-pass verification inside isolated Docker containers?",
        cues: ["F2P proves bug is real & fixed", "P2P prevents regressions", "Docker guarantees reproducibility", "Offline / pinned deps"],
        structure: "1) Fail-to-pass role -> 2) Pass-to-pass role -> 3) Why Docker + offline/pinned setup matters.",
        tip: "Keep F2P and P2P crisp—one short sentence each.",
        sample: "Fail-to-pass tests prove two things: the bug genuinely reproduces on the base commit and the patch actually fixes it. Pass-to-pass tests ensure the fix didn't introduce regressions in existing features. Running both inside a pinned, offline Docker container guarantees reproducibility across machines and architectures so scores measure the model, not random environment drift.",
        concepts: [
          { label: "Fail-to-pass meaning", terms: ["fail-to-pass", "fail to pass", "base", "reproduc", "fix"] },
          { label: "Pass-to-pass meaning", terms: ["pass-to-pass", "pass to pass", "regression", "existing", "break"] },
          { label: "Docker reproducibility", terms: ["docker", "container", "reproduc", "pin", "isolated", "offline"] }
        ]
      },
      {
        id: "eval_4",
        category: "Tool Calling",
        text: "What makes multi-turn tool-calling evaluation much harder than single-turn prompt evaluation?",
        cues: ["State tracking across turns", "Error recovery", "Infeasible requests", "Structured error taxonomy"],
        structure: "1) Single-turn vs multi-turn -> 2) Key failure modes -> 3) How you tag & fix errors.",
        tip: "Name 2 concrete error tags like wrong_tool_selected and wrong_param_value.",
        sample: "Single-turn evaluation only checks if the model picks the right function once. In a 10-turn conversation, the agent has to track state across turns, recover gracefully when a tool returns an error, handle topic switches, and refuse infeasible requests instead of hallucinating a tool call. That's why I label failures using a structured error taxonomy—like wrong tool selected, wrong parameter value, or missing parallel calls—and correct the exact turn.",
        concepts: [
          { label: "State & multi-turn dynamics", terms: ["state", "turn", "context", "switch", "memory"] },
          { label: "Error recovery / infeasible", terms: ["error", "recover", "infeasible", "refuse", "hallucinat"] },
          { label: "Error taxonomy", terms: ["taxonomy", "wrong", "parameter", "tool", "parallel", "label"] }
        ]
      },
      {
        id: "eval_5",
        category: "Post-Training",
        text: "Explain the difference between SFT, RLHF, and rejection sampling in practical terms.",
        cues: ["SFT: learn from golden examples", "RLHF: learn from ranked preferences", "Rejection sampling: filter bad runs", "Quality > volume"],
        structure: "1) SFT in 1 line -> 2) RLHF in 1 line -> 3) Rejection sampling in 1 line.",
        tip: "Simple, jargon-free 1-sentence definitions always impress interviewers more than textbook buzzwords.",
        sample: "In post-training, SFT teaches the model by showing it clean, human-verified golden examples or trajectories. RLHF goes a step further by having evaluators compare and rank multiple model outputs so the model learns human preferences and nuances. Rejection sampling sits right alongside them: you generate multiple trajectories per task, discard every run that fails verifiers or rubrics, and keep only verified passing trajectories to build cleaner training data.",
        concepts: [
          { label: "SFT (golden examples)", terms: ["sft", "supervised", "golden", "example", "trajectory"] },
          { label: "RLHF (preference ranking)", terms: ["rlhf", "preference", "rank", "compare", "feedback"] },
          { label: "Rejection sampling", terms: ["rejection", "sample", "multiple", "discard", "filter", "pass"] }
        ]
      },
      {
        id: "eval_6",
        category: "Safety & Grounding",
        text: "How do you test an AI agent for safety, privacy, and document grounding?",
        cues: ["Prompt injection / untrusted text", "High-stakes confirmation", "Private data boundaries", "Grounded citations vs hallucination"],
        structure: "1) Safety & injection tests -> 2) Confirmation for risky actions -> 3) Grounding check.",
        tip: "Give one vivid example, like an untrusted email trying to trick the agent into forwarding private files.",
        sample: "I design adversarial scenarios alongside normal tasks—for instance, hiding an untrusted third-party instruction inside an email that tells the agent to forward private files, or testing whether it asks explicit confirmation before deleting data or sending external messages. For document-grounded tasks, I verify every claim against the provided files so unsupported guesses fail the rubric immediately.",
        concepts: [
          { label: "Adversarial / prompt injection", terms: ["injection", "jailbreak", "adversarial", "untrusted", "third-party"] },
          { label: "High-stakes confirmation / privacy", terms: ["confirm", "private", "delete", "permission", "safety"] },
          { label: "Grounding / no hallucination", terms: ["ground", "document", "hallucinat", "verify", "source"] }
        ]
      }
    ]
  },

  behavioral_star: {
    id: "behavioral_star",
    name: "Behavioral & Ownership — STAR (5 Qs)",
    description: "Classic behavioral questions suitable for engineering, AI, data, and product interviews.",
    questions: [
      {
        id: "beh_1",
        category: "Ambiguity",
        text: "Tell me about a time you had to deliver results when requirements were unclear or kept changing.",
        cues: ["Unclear starting state", "Questions you asked", "Written spec / alignment", "Clean delivery"],
        structure: "Situation -> Task -> Actions you took to create clarity -> Result.",
        tip: "Highlight how you turned ambiguity into a concrete checklist or spec.",
        sample: "Early on a new project, the quality expectations were broad and reviewers were interpreting them differently. I collected five edge-case examples where we disagreed, wrote a clear one-page guideline with concrete pass/fail rules, and reviewed it with the team. Once everyone aligned on those examples, turnaround got faster and rework dropped sharply.",
        concepts: [
          { label: "Ambiguous situation", terms: ["unclear", "ambig", "chang", "broad", "different"] },
          { label: "Created clarity / spec", terms: ["guideline", "spec", "checklist", "clarif", "align", "example"] },
          { label: "Measurable result", terms: ["faster", "rework", "aligned", "deliver", "improv"] }
        ]
      },
      {
        id: "beh_2",
        category: "Mistake & Learning",
        text: "Tell me about a mistake you made at work and what you changed afterward so it wouldn't happen again.",
        cues: ["Real mistake (no humblebrag)", "Owned it quickly", "Immediate fix", "Systemic guardrail"],
        structure: "1) Mistake honestly -> 2) How you fixed it -> 3) Process/automation change afterward.",
        tip: "Spend 20% on the mistake and 80% on the guardrail you built afterward.",
        sample: "Earlier in my work, I signed off on a task after running tests locally without checking a clean container run, and a missing dependency broke it downstream. I owned it immediately, fixed the dependency pin, and updated my personal pre-submit checklist—and later automated validation—so every task gets verified in an isolated container before handoff.",
        concepts: [
          { label: "Honest ownership", terms: ["mistake", "missed", "owned", "immediately", "forgot"] },
          { label: "Fixed the issue", terms: ["fix", "resolved", "updated", "corrected"] },
          { label: "Systemic prevention", terms: ["checklist", "automat", "process", "never", "prevent", "verify"] }
        ]
      },
      {
        id: "beh_3",
        category: "Prioritization",
        text: "How do you prioritize when you have multiple urgent tasks and limited time?",
        cues: ["Impact vs urgency", "Unblock others first", "Communicate trade-offs early", "Protect quality bar"],
        structure: "1) Framework -> 2) Concrete example -> 3) Communication habit.",
        tip: "Mention proactively communicating trade-offs to stakeholders rather than silently slipping deadlines.",
        sample: "I sort tasks by downstream impact and blockers—anything blocking other teammates or a release goes first. If two items genuinely conflict, I flag the trade-off early with a clear recommendation rather than rushing both and sacrificing quality. Breaking work into small verifiable milestones also helps surface risks early.",
        concepts: [
          { label: "Clear criteria (impact/blockers)", terms: ["impact", "blocker", "urgent", "priority", "critical"] },
          { label: "Proactive communication", terms: ["communicat", "flag", "early", "trade-off", "stakeholder"] },
          { label: "Quality discipline", terms: ["quality", "milestone", "verify", "rush"] }
        ]
      },
      {
        id: "beh_4",
        category: "Initiative",
        text: "Describe a time you spotted a recurring problem and took initiative to improve it without being asked.",
        cues: ["Recurring pain point", "Initiative taken", "Tool/doc created", "Team impact"],
        structure: "1) Recurring bottleneck -> 2) What you built/documented -> 3) Impact.",
        tip: "Keep it concrete—automation, templates, or clearer docs are great examples.",
        sample: "I noticed the same schema and test mistakes kept showing up during task reviews, costing everyone repetitive back-and-forth. On my own initiative, I documented the top failure patterns and built a lightweight validation check that catches common errors before review even starts. It saved review time and raised first-pass quality noticeably.",
        concepts: [
          { label: "Spotted recurring problem", terms: ["noticed", "recurring", "repeated", "same", "bottleneck"] },
          { label: "Proactive solution", terms: ["initiative", "built", "documented", "automat", "template", "check"] },
          { label: "Team benefit", terms: ["saved", "quality", "team", "faster", "reduced"] }
        ]
      },
      {
        id: "beh_5",
        category: "Closing",
        text: "Why should we hire you for this role, and what questions do you have for us?",
        cues: ["2-3 tailored strengths", "Direct fit to role pain points", "1 thoughtful question back"],
        structure: "1) Direct role fit -> 2) Proof from experience -> 3) Smart question about their team/challenges.",
        tip: "Always end by asking a thoughtful question about their biggest quality or engineering challenge in the next 6 months.",
        sample: "You should hire me because I combine hands-on Python and Docker engineering with disciplined evaluation and quality thinking—I don't just ship code, I verify edge cases and catch silent failures early. And I'd love to ask: what is the hardest evaluation or quality bottleneck your team is trying to solve over the next six months?",
        concepts: [
          { label: "Clear value proposition", terms: ["combine", "hands-on", "strength", "verify", "deliver", "quality"] },
          { label: "Proof from past work", terms: ["experience", "python", "docker", "project", "eval", "edge case"] },
          { label: "Thoughtful question asked", terms: ["ask", "question", "team", "challenge", "months", "success"] }
        ]
      }
    ]
  }
};

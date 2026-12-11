import base64
import io
import json
import unittest
from unittest.mock import patch

import server


class _FakeHandler(server.PracticeHandler):
    """Drive PracticeHandler directly in-memory without binding a TCP port."""

    def __init__(self, method: str, path: str, body: bytes = b""):
        self.command = method
        self.path = path
        self.request_version = "HTTP/1.1"
        self.headers = {
            "Content-Length": str(len(body)),
            "Content-Type": "application/json",
        }
        self.rfile = io.BytesIO(body)
        self.wfile = io.BytesIO()
        self._status = 0
        self._resp_headers = {}

    def send_response(self, code, message=None):
        self._status = code

    def send_header(self, keyword, value):
        self._resp_headers[keyword.lower()] = value

    def end_headers(self):
        pass


class SpeakReadyServerTests(unittest.TestCase):
    def _get(self, path):
        h = _FakeHandler("GET", path)
        h.do_GET()
        raw = h.wfile.getvalue().decode("utf-8")
        return h._status, json.loads(raw)

    def _post(self, path, payload):
        body = json.dumps(payload).encode("utf-8")
        h = _FakeHandler("POST", path, body)
        h.do_POST()
        raw = h.wfile.getvalue().decode("utf-8")
        return h._status, json.loads(raw)

    def test_health_and_ai_status(self):
        status, body = self._get("/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["version"], "2.0")

        status, ai = self._get("/api/ai-status")
        self.assertEqual(status, 200)
        self.assertIn("agy", ai["serverKeys"])
        self.assertIn("defaultProvider", ai)

    def test_private_paths_blocked(self):
        for path in ("/.env", "/user/practice_sessions.json", "/.git/HEAD"):
            status, body = self._get(path)
            self.assertEqual(status, 403, f"Expected 403 for {path}")
            self.assertFalse(body["ok"])

    def test_parse_txt_resume(self):
        sample_resume = (
            "Jane Doe — Software Engineer\n"
            "Skills: Python, Docker, pytest, SQL, GitHub Actions\n"
            "Experience: Built reproducible CI pipelines and automated evaluation harnesses."
        )
        encoded = base64.b64encode(sample_resume.encode("utf-8")).decode("ascii")
        status, body = self._post(
            "/api/parse-resume",
            {"filename": "jane_resume.txt", "contentBase64": encoded},
        )
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["filename"], "jane_resume.txt")
        self.assertIn("Docker", body["text"])
        self.assertGreater(body["wordCount"], 10)

    def test_parse_invalid_extension_rejected(self):
        encoded = base64.b64encode(b"hello world " * 20).decode("ascii")
        status, body = self._post(
            "/api/parse-resume",
            {"filename": "malware.exe", "contentBase64": encoded},
        )
        self.assertEqual(status, 400)
        self.assertFalse(body["ok"])

    def test_gap_analysis_endpoint(self):
        fake_json = json.dumps(
            {
                "strongMatches": ["Python & Docker experience"],
                "grillAreas": ["Multi-arch build reproducibility"],
                "gapsToPrepare": ["Kubernetes basics"],
                "prepStrategy": "Lead with your evaluation harness and Docker verification depth.",
            }
        )
        with patch.object(server, "ensure_provider_ready", return_value=None), patch.object(
            server, "call_llm", return_value=fake_json
        ):
            status, body = self._post(
                "/api/ai-gap-analysis",
                {
                    "provider": "agy",
                    "resumeSummary": "Python, Docker, pytest, SWE evaluation harnesses.",
                    "targetRole": "AI Evaluation Engineer",
                    "persona": "hiring_manager",
                },
            )
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["analysis"]["strongMatches"], ["Python & Docker experience"])

    def test_generate_questions_universal(self):
        fake_json = json.dumps(
            {
                "packTitle": "AI Evaluation Engineer — Technical Mock",
                "questions": [
                    {
                        "category": "Rubrics",
                        "text": "How do you prevent reward hacking in coding benchmarks?",
                        "cues": ["Auto-fail gates", "Protected test paths"],
                        "structure": "1) Define -> 2) Example -> 3) Defense",
                        "tip": "Give one concrete diff example.",
                        "sample": "I pair pytest outcomes with forbidden-path auto-fail gates.",
                        "concepts": [{"label": "Auto-fail gate", "terms": ["auto-fail", "tamper", "rubric"]}],
                    }
                ],
            }
        )
        with patch.object(server, "ensure_provider_ready", return_value=None), patch.object(
            server, "call_llm", return_value=fake_json
        ):
            status, body = self._post(
                "/api/ai-generate-questions",
                {
                    "provider": "agy",
                    "targetRole": "AI Evaluation Engineer",
                    "persona": "technical",
                    "focus": "resume_defense",
                    "count": 1,
                    "resumeSummary": "Built agentic-eval-kit in Python, pytest, Docker.",
                },
            )
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(len(body["questions"]), 1)
        self.assertTrue(body["questions"][0]["aiGenerated"])

    def test_rubric_feedback_endpoint(self):
        fake_json = json.dumps(
            {
                "overallScore": 84,
                "scores": {"structure": 8, "depth": 9, "grounding": 8, "delivery": 9},
                "strengths": ["Clear F2P vs P2P contrast"],
                "improvements": ["Mention offline Docker flag"],
                "rewrite": "Fail-to-pass proves the bug is real and fixed, while pass-to-pass prevents regressions.",
                "followupQuestion": "How do you handle flaky network-dependent tests?",
            }
        )
        with patch.object(server, "ensure_provider_ready", return_value=None), patch.object(
            server, "call_llm", return_value=fake_json
        ):
            status, body = self._post(
                "/api/ai-feedback",
                {
                    "provider": "agy",
                    "question": "Why use F2P and P2P?",
                    "transcript": "Fail to pass checks the bug and pass to pass checks regressions.",
                    "duration": 45,
                    "targetRole": "AI Evaluation Engineer",
                },
            )
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["rubric"]["overallScore"], 84)
        self.assertIn("Rubric Score: 84/100", body["feedback"])

    def test_hiring_report_endpoint(self):
        fake_json = json.dumps(
            {
                "verdict": "Hire",
                "overallScore": 82,
                "summary": "Strong technical grounding with concise delivery.",
                "topStrengths": ["Objective rubric thinking"],
                "topImprovements": ["Quantify scale earlier"],
                "nextDrill": "Practice 45-second STAR stories.",
            }
        )
        with patch.object(server, "ensure_provider_ready", return_value=None), patch.object(
            server, "call_llm", return_value=fake_json
        ):
            status, body = self._post(
                "/api/ai-session-report",
                {
                    "provider": "agy",
                    "targetRole": "AI Evaluation Engineer",
                    "answers": [
                        {
                            "question": "What makes a good rubric?",
                            "category": "Rubrics",
                            "transcript": "Binary atomic checks backed by evidence.",
                            "duration": 40,
                            "wpm": 130,
                            "fillers": 1,
                            "score": 82,
                        }
                    ],
                },
            )
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["report"]["verdict"], "Hire")

    def test_topic_drill_generation_and_validation(self):
        # Missing topic should return 400
        with patch.object(server, "ensure_provider_ready", return_value=None):
            status, body = self._post(
                "/api/ai-generate-questions",
                {"provider": "agy", "mode": "topic", "topic": "", "subtopics": ""},
            )
        self.assertEqual(status, 400)
        self.assertFalse(body["ok"])

        # Valid RAG topic drill
        fake_json = json.dumps(
            {
                "packTitle": "RAG & Vector Search — Topic Drill",
                "questions": [
                    {
                        "category": "Chunking",
                        "text": "How does chunk size affect retrieval recall and answer faithfulness in a RAG pipeline?",
                        "cues": ["Small vs large chunks", "Context overlap", "Recall vs noise", "Eval metrics"],
                        "structure": "1) Trade-off -> 2) Concrete example -> 3) How to evaluate",
                        "tip": "Keep the small-vs-large trade-off crisp.",
                        "sample": "Smaller chunks improve precision but can split context, while larger chunks preserve context at the cost of noisy retrieval.",
                        "concepts": [{"label": "Chunking trade-off", "terms": ["chunk", "recall", "context", "overlap"]}],
                    }
                ],
            }
        )
        with patch.object(server, "ensure_provider_ready", return_value=None), patch.object(
            server, "call_llm", return_value=fake_json
        ) as mock_llm:
            status, body = self._post(
                "/api/ai-generate-questions",
                {
                    "provider": "agy",
                    "mode": "topic",
                    "topic": "RAG (Retrieval-Augmented Generation)",
                    "subtopics": "chunking, embeddings, FAISS, faithfulness",
                    "topicStyle": "debugging",
                    "count": 1,
                },
            )
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["packTitle"], "RAG & Vector Search — Topic Drill")
        self.assertEqual(len(body["questions"]), 1)
        self.assertIn("RAG (Retrieval-Augmented Generation)", mock_llm.call_args[0][2])

    def test_fetch_study_url_blocks_private_and_invalid(self):
        status, body = self._post("/api/fetch-study-url", {"url": "http://localhost:8765/server.py"})
        self.assertEqual(status, 400)
        self.assertFalse(body["ok"])

        status2, body2 = self._post("/api/fetch-study-url", {"url": "file:///etc/passwd"})
        self.assertEqual(status2, 400)
        self.assertFalse(body2["ok"])


if __name__ == "__main__":
    unittest.main()

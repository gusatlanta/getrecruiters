"""Live job search and the homepage lead form."""
import json
import os
import subprocess
import sys
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PORT = 8771
BASE = f"http://127.0.0.1:{PORT}"


def get(path):
    with urllib.request.urlopen(BASE + path, timeout=60) as resp:
        return json.loads(resp.read())


def post(path, payload):
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read())


class HomeSearchLeadTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        env = os.environ.copy()
        env["PORT"] = str(PORT)
        env["LEAD_TOKEN_SECRET"] = "test-secret-for-lead-form"
        cls.proc = subprocess.Popen(
            [sys.executable, str(ROOT / "server.py")],
            cwd=str(ROOT),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        for _ in range(40):
            try:
                get("/api/health")
                return
            except Exception:
                time.sleep(0.15)
        raise RuntimeError("server did not start")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=5)

    def question(self):
        return get("/api/math-question")

    def answer_for(self, question):
        # "What is 6 + 4?"
        parts = question.replace("What is ", "").replace("?", "").split("+")
        return str(int(parts[0]) + int(parts[1]))

    def lead(self, **extra):
        body = {
            "company": "Test Co",
            "name": "Pat Lee",
            "email": "pat@example.com",
            "phone": "4045550100",
            "role": "Recruiter",
        }
        body.update(extra)
        return body

    def test_live_search_returns_current_recruiter_jobs(self):
        data = get("/api/jobs?title=Recruiter&loc=Atlanta")
        self.assertTrue(data["ok"])
        self.assertTrue(data["live"])
        self.assertGreater(data["count"], 0)
        job = data["jobs"][0]
        self.assertTrue(job["source_url"].startswith("http"))
        self.assertRegex(job["title"], r"(?i)recruit|talent|sourc")

    def test_empty_search_has_no_matches(self):
        data = get("/api/jobs?title=&loc=Atlanta")
        self.assertEqual(data["count"], 0)
        self.assertTrue(data["empty"])

    def test_math_right_saves_and_sends_no_email(self):
        q = self.question()
        code, body = post("/api/leads", self.lead(token=q["token"], answer=self.answer_for(q["question"])))
        self.assertEqual(code, 200)
        self.assertTrue(body["saved"])
        self.assertFalse(body["email_sent"])
        leads = (ROOT / "var" / "leads.jsonl").read_text(encoding="utf-8")
        self.assertIn("pat@example.com", leads)
        source = (ROOT / "server.py").read_text(encoding="utf-8")
        self.assertNotIn("smtplib", source)
        self.assertNotIn("sendmail", source)

    def test_math_wrong_is_rejected(self):
        q = self.question()
        code, body = post("/api/leads", self.lead(token=q["token"], answer="0"))
        self.assertEqual(code, 400)
        self.assertEqual(body["error"], "bad_math")

    def test_reused_token_is_rejected(self):
        q = self.question()
        answer = self.answer_for(q["question"])
        code, body = post("/api/leads", self.lead(email="reuse@example.com", token=q["token"], answer=answer))
        self.assertEqual(code, 200)
        code, body = post("/api/leads", self.lead(email="reuse2@example.com", token=q["token"], answer=answer))
        self.assertEqual(code, 400)
        self.assertEqual(body["error"], "reused_token")


if __name__ == "__main__":
    unittest.main()

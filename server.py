#!/usr/bin/env python3
"""Local app server for GetRecruiters.

Serves the static site, searches live public recruiter jobs, and saves
opt-in leads. The math check is signed, single-use, and checked here.
This server does not send email.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VAR = ROOT / "var"
LEADS = VAR / "leads.jsonl"
USED = VAR / "used-tokens.txt"
SECRET_FILE = VAR / "lead-secret"
TOKEN_TTL = 15 * 60
UA = "GetRecruitersJobSearch/1.0 (public career listings)"

TITLE_OK = re.compile(
    r"(\brecruiter\b|\bsourcer\b|talent acquisition|talent partner|"
    r"recruiting coordinator|recruiting operations|head of talent)",
    re.I,
)
ATLANTA = re.compile(
    r"atlanta|alpharetta|marietta|sandy springs|duluth|norcross|"
    r"decatur|buckhead|dunwoody|roswell|johns creek|smyrna|kennesaw",
    re.I,
)

_lock = threading.Lock()
_used = set()
_cache = {"at": 0, "jobs": []}


def secret():
    env = os.environ.get("LEAD_TOKEN_SECRET", "").strip()
    if env:
        return env.encode()
    VAR.mkdir(exist_ok=True)
    if not SECRET_FILE.exists():
        SECRET_FILE.write_text(secrets.token_hex(32), encoding="utf-8")
    return SECRET_FILE.read_text(encoding="utf-8").strip().encode()


def load_used():
    if USED.exists():
        for line in USED.read_text(encoding="utf-8").splitlines():
            if line.strip():
                _used.add(line.strip())


def sign(payload: str) -> str:
    return hmac.new(secret(), payload.encode(), hashlib.sha256).hexdigest()


def make_token(a: int, b: int) -> str:
    nonce = secrets.token_hex(8)
    exp = int(time.time()) + TOKEN_TTL
    payload = f"{a}.{b}.{exp}.{nonce}"
    raw = f"{payload}.{sign(payload)}"
    return base64.urlsafe_b64encode(raw.encode()).decode()


def read_token(token: str):
    try:
        raw = base64.urlsafe_b64decode(token.encode()).decode()
        a, b, exp, nonce, sig = raw.split(".")
        payload = f"{a}.{b}.{exp}.{nonce}"
    except Exception:
        return None
    if not hmac.compare_digest(sig, sign(payload)):
        return None
    if int(exp) < int(time.time()):
        return None
    return int(a), int(b), nonce


def consume(nonce: str) -> bool:
    with _lock:
        if nonce in _used:
            return False
        _used.add(nonce)
        VAR.mkdir(exist_ok=True)
        with USED.open("a", encoding="utf-8") as fh:
            fh.write(nonce + "\n")
        return True


def fetch_json(url: str, timeout=18):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read())
    except Exception:
        return None


def boards_from_saved_jobs():
    path = ROOT / "data" / "recruiter-jobs.json"
    boards = {"greenhouse": {}, "ashby": {}, "lever": {}}
    if not path.exists():
        return boards
    try:
        jobs = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return boards
    for job in jobs:
        url = job.get("source_url") or ""
        company = job.get("company") or ""
        m = re.search(r"greenhouse\.io/([^/]+)/", url)
        if m:
            boards["greenhouse"][m.group(1)] = company or m.group(1)
        m = re.search(r"ashbyhq\.com/([^/]+)/", url)
        if m:
            boards["ashby"][m.group(1)] = company or m.group(1)
        m = re.search(r"lever\.co/([^/]+)/", url)
        if m:
            boards["lever"][m.group(1)] = company or m.group(1)
    return boards


def parse_date(val):
    if not val:
        return None
    if isinstance(val, (int, float)):
        ts = float(val)
        if ts > 1e12:
            ts /= 1000
        try:
            return datetime.fromtimestamp(ts, tz=timezone.utc)
        except Exception:
            return None
    try:
        return datetime.fromisoformat(str(val).replace("Z", "+00:00"))
    except Exception:
        return None


def current(dt):
    if dt is None:
        return True
    return dt >= datetime.now(timezone.utc) - timedelta(days=30)


def recruiter_title(title):
    return bool(TITLE_OK.search(title or ""))


def place_of(location):
    loc = location or ""
    if ATLANTA.search(loc):
        return "Atlanta"
    if re.search(r"remote|united states|\busa\b|\bus\b", loc, re.I):
        return "Remote"
    return loc or "See job"


def add_job(out, seen, job):
    key = (job["company"].lower(), job["title"].lower(), job["source_url"])
    if key in seen or not job["source_url"].startswith("http"):
        return
    seen.add(key)
    out.append(job)


def live_jobs():
    now = time.time()
    if _cache["jobs"] and now - _cache["at"] < 300:
        return _cache["jobs"]
    boards = boards_from_saved_jobs()
    found = []
    seen = set()

    def greenhouse(board):
        data = fetch_json(f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs")
        rows = []
        if not isinstance(data, dict):
            return rows
        for item in data.get("jobs") or []:
            title = (item.get("title") or "").strip()
            if not recruiter_title(title):
                continue
            posted = parse_date(item.get("updated_at") or item.get("first_published"))
            if not current(posted):
                continue
            loc = ((item.get("location") or {}).get("name")) or ""
            rows.append({
                "company": boards["greenhouse"].get(board) or board,
                "title": title,
                "location": loc,
                "place": place_of(loc),
                "posted_date": posted.date().isoformat() if posted else "",
                "source": "Company career page",
                "source_url": item.get("absolute_url") or "",
            })
        return rows

    def ashby(board):
        data = fetch_json(f"https://api.ashbyhq.com/posting-api/job-board/{board}")
        rows = []
        if not isinstance(data, dict):
            return rows
        company = data.get("organizationName") or boards["ashby"].get(board) or board
        for item in data.get("jobs") or []:
            title = (item.get("title") or "").strip()
            if not recruiter_title(title):
                continue
            posted = parse_date(item.get("publishedAt") or item.get("updatedAt"))
            if not current(posted):
                continue
            loc = item.get("location") or ""
            rows.append({
                "company": company,
                "title": title,
                "location": loc,
                "place": place_of(loc),
                "posted_date": posted.date().isoformat() if posted else "",
                "source": "Company career page",
                "source_url": item.get("jobUrl") or "",
            })
        return rows

    def lever(board):
        data = fetch_json(f"https://api.lever.co/v0/postings/{board}?mode=json")
        rows = []
        if not isinstance(data, list):
            return rows
        for item in data:
            title = (item.get("text") or "").strip()
            if not recruiter_title(title):
                continue
            posted = parse_date(item.get("createdAt"))
            if not current(posted):
                continue
            loc = ((item.get("categories") or {}).get("location")) or ""
            rows.append({
                "company": boards["lever"].get(board) or board,
                "title": title,
                "location": loc,
                "place": place_of(loc),
                "posted_date": posted.date().isoformat() if posted else "",
                "source": "Company career page",
                "source_url": item.get("hostedUrl") or "",
            })
        return rows

    tasks = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for board in boards["greenhouse"]:
            tasks.append(pool.submit(greenhouse, board))
        for board in boards["ashby"]:
            tasks.append(pool.submit(ashby, board))
        for board in boards["lever"]:
            tasks.append(pool.submit(lever, board))
        for fut in as_completed(tasks):
            for job in fut.result():
                add_job(found, seen, job)

    jobicy = fetch_json("https://jobicy.com/api/v2/remote-jobs?count=50&industry=hr")
    if isinstance(jobicy, dict):
        for item in jobicy.get("jobs") or []:
            title = (item.get("jobTitle") or "").strip()
            if not recruiter_title(title):
                continue
            posted = parse_date(item.get("pubDate"))
            if not current(posted):
                continue
            loc = item.get("jobGeo") or "Remote"
            add_job(found, seen, {
                "company": item.get("companyName") or "",
                "title": title,
                "location": loc,
                "place": "Remote",
                "posted_date": posted.date().isoformat() if posted else "",
                "source": "Jobicy",
                "source_url": item.get("url") or "",
            })

    found.sort(key=lambda j: j.get("posted_date") or "", reverse=True)
    _cache["at"] = now
    _cache["jobs"] = found
    return found


def matches(job, title, loc):
    blob = f"{job['title']} {job['company']}".lower()
    if title and title.lower() not in blob and title.lower() not in job["title"].lower():
        # also allow a short word match
        words = [w for w in re.split(r"\W+", title.lower()) if len(w) > 2]
        if not words or not all(w in blob for w in words):
            return False
    if loc:
        place = f"{job.get('place','')} {job.get('location','')}".lower()
        if loc.lower() not in place and not (loc.lower() in {"atlanta", "atl"} and job.get("place") == "Atlanta"):
            if loc.lower() in {"remote", "united states", "usa", "us"} and job.get("place") == "Remote":
                return True
            return False
    return True


def turnstile_ok(token: str) -> bool:
    secret_key = os.environ.get("TURNSTILE_SECRET_KEY", "").strip()
    if not secret_key:
        return True
    if not token:
        return False
    data = urllib.parse.urlencode({"secret": secret_key, "response": token}).encode()
    req = urllib.request.Request(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        data=data,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            body = json.loads(resp.read())
        return bool(body.get("success"))
    except Exception:
        return False


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        return

    def send_json(self, code, payload):
        raw = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/jobs":
            qs = urllib.parse.parse_qs(parsed.query)
            title = (qs.get("title") or [""])[0].strip()
            loc = (qs.get("loc") or [""])[0].strip()
            if not title:
                self.send_json(200, {"ok": True, "jobs": [], "count": 0, "empty": True})
                return
            jobs = [j for j in live_jobs() if matches(j, title, loc)]
            self.send_json(200, {"ok": True, "jobs": jobs, "count": len(jobs), "empty": False, "live": True})
            return
        if parsed.path == "/api/math-question":
            a = secrets.randbelow(9) + 1
            b = secrets.randbelow(9) + 1
            self.send_json(200, {
                "ok": True,
                "question": f"What is {a} + {b}?",
                "token": make_token(a, b),
                "turnstile_site_key": os.environ.get("TURNSTILE_SITE_KEY", ""),
            })
            return
        if parsed.path == "/api/health":
            self.send_json(200, {"ok": True, "email": False})
            return
        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != "/api/leads":
            self.send_json(404, {"ok": False, "error": "not_found"})
            return
        length = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except Exception:
            self.send_json(400, {"ok": False, "error": "bad_json"})
            return
        parsed_token = read_token(str(body.get("token") or ""))
        if not parsed_token:
            self.send_json(400, {"ok": False, "error": "bad_token", "message": "The math check expired. Try a new question."})
            return
        a, b, nonce = parsed_token
        if not consume(nonce):
            self.send_json(400, {"ok": False, "error": "reused_token", "message": "That math check was already used."})
            return
        try:
            answer = int(str(body.get("answer") or "").strip())
        except Exception:
            answer = None
        if answer != a + b:
            self.send_json(400, {"ok": False, "error": "bad_math", "message": "The math answer is not right."})
            return
        if not turnstile_ok(str(body.get("turnstile") or "")):
            self.send_json(400, {"ok": False, "error": "human_check", "message": "The human check did not pass."})
            return
        lead = {
            "saved_at": datetime.now(timezone.utc).isoformat(),
            "company": str(body.get("company") or "").strip()[:120],
            "name": str(body.get("name") or "").strip()[:120],
            "email": str(body.get("email") or "").strip()[:160],
            "phone": str(body.get("phone") or "").strip()[:40],
            "role": str(body.get("role") or "").strip()[:120],
        }
        if not (lead["company"] and lead["name"] and lead["email"] and lead["phone"] and lead["role"]):
            self.send_json(400, {"ok": False, "error": "missing", "message": "Fill in every field."})
            return
        if "@" not in lead["email"]:
            self.send_json(400, {"ok": False, "error": "email", "message": "Enter an email."})
            return
        VAR.mkdir(exist_ok=True)
        with _lock:
            with LEADS.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(lead) + "\n")
        self.send_json(200, {"ok": True, "saved": True, "email_sent": False})


def main():
    load_used()
    VAR.mkdir(exist_ok=True)
    port = int(os.environ.get("PORT", "8766"))
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"serving on {port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()

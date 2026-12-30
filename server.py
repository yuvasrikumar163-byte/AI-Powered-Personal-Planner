"""Local personal planner. Launch with: python server.py"""
import json
import os
import sqlite3
import threading
import urllib.request
import urllib.error
from pathlib import Path
from datetime import date, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from planner_agent import propose_schedule

ROOT = Path(__file__).resolve().parent
DB = Path(os.environ.get("PLANNER_DB", str(ROOT / "planner.db")))
LOCK = threading.RLock()

def default_state():
    return {"tasks": [], "overrides": {}, "jobs": [], "studies": [], "projects": [], "focus": [],
            "settings": {"name": "Planner User", "goal": 100, "baseline": 0, "graduation": (date.today() + timedelta(days=90)).isoformat(),
                         "weekend": True, "seeded": False, "focusMinutes": 25, "breakMinutes": 5}}

def connect():
    conn = sqlite3.connect(DB, timeout=10)
    conn.execute("CREATE TABLE IF NOT EXISTS planner (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL)")
    conn.execute("INSERT OR IGNORE INTO planner VALUES(1,0,?)", (json.dumps(default_state()),))
    conn.commit()
    return conn

def load():
    with LOCK, connect() as c:
        rev, raw = c.execute("SELECT revision,data FROM planner WHERE id=1").fetchone()
        return {"revision": rev, "state": json.loads(raw)}

def validate(s):
    if not isinstance(s, dict):
        raise ValueError("State must be an object")
    for key in ("tasks","jobs","studies","projects","focus"):
        if not isinstance(s.get(key), list) or any(not isinstance(x, dict) for x in s[key]):
            raise ValueError(f"Invalid {key}")
    if not isinstance(s.get("overrides"), dict) or not isinstance(s.get("settings"), dict):
        raise ValueError("Invalid settings or overrides")
    return s

def save(payload):
    s = validate(payload.get("state"))
    rev = payload.get("revision")
    with LOCK, connect() as c:
        cursor = c.execute("UPDATE planner SET data=?,revision=revision+1 WHERE id=1 AND revision=?",
                           (json.dumps(s, ensure_ascii=False), rev))
        if cursor.rowcount != 1:
            return None
        c.commit()
        return {"revision": rev+1}

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT / "public"), **kw)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def json(self, status, data):
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/api/state":
            return self.json(200, load())
        if self.path == "/api/health":
            return self.json(200, {"ok": True, "database": "SQLite",
                                   "localAI": bool(os.environ.get("OLLAMA_MODEL"))})
        return super().do_GET()

    def do_POST(self):
        # Local-only server; reject cross-origin browser writes.
        origin = self.headers.get("Origin")
        if origin and origin.rstrip("/") != "http://" + self.headers.get("Host", ""):
            return self.json(403, {"error": "Cross-origin request rejected."})
        if self.headers.get("Content-Type","").split(";")[0] != "application/json":
            return self.json(415, {"error": "Expected JSON."})
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if not 0 < n <= 8_000_000:
                return self.json(413, {"error": "Invalid request size."})
            payload = json.loads(self.rfile.read(n))
            if not isinstance(payload, dict):
                raise ValueError("Expected an object")
            if self.path == "/api/state":
                result = save(payload)
                return self.json(200 if result else 409, result or {"error": "Another tab saved newer data. Reload before editing again."})
            if self.path == "/api/assistant":
                return self.ai(payload)
            if self.path == "/api/planner-agent":
                return self.json(200, propose_schedule(payload))
            return self.json(404, {"error": "Not found"})
        except (ValueError, TypeError, KeyError) as e:
            return self.json(400, {"error": str(e)})
        except sqlite3.Error:
            return self.json(500, {"error": "Database write failed. Check available disk space and permissions."})

    def ai(self, payload):
        model = os.environ.get("OLLAMA_MODEL")
        if not model:
            return self.json(503, {"error": "Local AI is not configured. The scheduling algorithm works without it."})
        context = str(payload.get("context", ""))[:14000]
        prompt = ("You are a productivity planner. Suggest a realistic daily schedule using only the input. "
                  "Respect fixed tasks, protect meal/rest breaks, prioritize deadlines, no invented commitments. "
                  "Explain at most 5 improvements; do not change tasks automatically.\n"
                  + context)
        body = json.dumps({"model": model, "prompt": prompt, "stream": False}).encode()
        req = urllib.request.Request("http://127.0.0.1:11434/api/generate", data=body,
                                     headers={"Content-Type":"application/json"})
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                response = json.load(resp)
            return self.json(200, {"reply": response.get("response", "")})
        except (OSError, ValueError, urllib.error.URLError) as e:
            return self.json(502, {"error": "Cannot reach local Ollama. Check that it is running and the model is installed."})

if __name__ == "__main__":
    load()
    port = int(os.environ.get("PLANNER_PORT", "8000"))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"MyLife Planner is running at http://127.0.0.1:{port}", flush=True)
    print("Keep this terminal open. Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()

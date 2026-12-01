#!/usr/bin/env python3
"""Serve the agent room page and /status (all session states) on localhost."""
import glob
import json
import os
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from hook import branch_of

HERE = os.path.dirname(os.path.abspath(__file__))
STATE_DIR = os.environ.get("AGENT_ROOM_STATE") or os.path.join(HERE, "state")
PORT = int(os.environ.get("AGENT_ROOM_PORT", "8765"))
HIDE_OFFLINE_AFTER = 3600  # seconds
# explicit allowlist: hook.py and state/ (prompts, paths) must never be served
STATIC = {"/index.html", "/room.js", "/assets/kenney-roguelike-indoor.png"}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=HERE, **k)

    def do_GET(self):
        if self.path == "/":
            self.path = "/index.html"
        if self.path not in STATIC and self.path != "/status":
            return self.send_error(404)
        if self.path in STATIC:
            return super().do_GET()
        now = time.time()
        agents = []
        for p in glob.glob(os.path.join(STATE_DIR, "*.json")):
            try:
                with open(p) as f:
                    a = json.load(f)
            except (OSError, ValueError):
                continue
            if a.get("status") != "offline":
                # the user can switch branches while the agent is idle and no hook fires, so read it live
                a["branch"] = branch_of(a.get("cwd", "")) or a.get("branch", "")
                agents.append(a)
            elif now - a.get("updated", 0) < HIDE_OFFLINE_AFTER:
                agents.append(a)
        body = json.dumps({"now": now, "agents": agents}, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"Phòng Agent: http://127.0.0.1:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()

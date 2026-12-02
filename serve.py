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
        # statusLine snapshots: the account's usage limits (freshest one wins) and each session's context use
        usage = {}
        for p in glob.glob(os.path.join(STATE_DIR, "usage", "*.json")):
            try:
                with open(p) as f:
                    usage[os.path.basename(p)[:-5]] = json.load(f)
            except (OSError, ValueError):
                continue
        fresh = max((u for u in usage.values() if u.get("limits")), key=lambda u: u.get("at", 0), default={})
        # a window whose reset time has passed is stale until the next status line refresh
        limits = {k: w for k, w in (fresh.get("limits") or {}).items() if (w.get("resets_at") or 0) > now}
        agents = []
        for p in glob.glob(os.path.join(STATE_DIR, "*.json")):
            try:
                with open(p) as f:
                    a = json.load(f)
            except (OSError, ValueError):
                continue
            a.pop("scan", None)  # hook.py's transcript read offsets, not for the page
            u = usage.get(a.get("id"), {})
            a.update(ctx=u.get("ctx"), model=u.get("model"))
            if a.get("status") != "offline":
                # the user can switch branches while the agent is idle and no hook fires, so read it live
                a["branch"] = branch_of(a.get("cwd", "")) or a.get("branch", "")
                agents.append(a)
            elif now - a.get("updated", 0) < HIDE_OFFLINE_AFTER:
                agents.append(a)
        body = json.dumps({"now": now, "agents": agents, "limits": limits, "limits_at": fresh.get("at")},
                          ensure_ascii=False).encode()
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

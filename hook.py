#!/usr/bin/env python3
"""Claude Code hook: record each session's current state for the agent room UI.

Claude Code pipes the hook event as JSON on stdin. One state file per session,
so parallel sessions never write the same file.

`hook.py statusline` is the statusLine command instead: it records the account's usage limits
(5-hour / 7-day) and the session's context use in state/usage/<session_id>.json, and prints a short status line.
"""
import glob
import json
import os
import re
import subprocess
import sys
import time

STATE_DIR = os.environ.get("AGENT_ROOM_STATE") or os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "state"
)


LOG_MAX = 50
SUBAGENT_TOOLS = {"Agent", "Task"}
USAGE = (("in", "input_tokens"), ("out", "output_tokens"), ("cw", "cache_creation_input_tokens"), ("cr", "cache_read_input_tokens"))


def scan(path, st):
    """Add the token usage logged since the last scan of one transcript. st = {"off", "last", "tok"}."""
    try:
        size = os.path.getsize(path)
    except OSError:
        return st
    if size < st.get("off", 0):  # transcript rewritten: count it again from the start
        st = {}
    off, last = st.get("off", 0), st.get("last")
    tok = dict(st.get("tok") or {k: 0 for k, _ in USAGE})
    if size == off:
        return st
    with open(path, "rb") as f:
        f.seek(off)
        data = f.read(size - off)
    end = data.rfind(b"\n") + 1  # whole lines only; a line still being written is read next time
    for line in data[:end].splitlines():
        if b'"usage"' not in line:
            continue
        try:
            m = json.loads(line).get("message")
        except ValueError:
            continue
        if not isinstance(m, dict) or not isinstance(m.get("usage"), dict):
            continue
        # one API response is logged as several consecutive lines that repeat the same usage
        if m.get("id") == last:
            continue
        last = m.get("id")
        for k, src in USAGE:
            tok[k] += m["usage"].get(src) or 0
    return {"off": off + end, "last": last, "tok": tok}


def tokens(state, transcript):
    """Total tokens of the session and of each subagent, read incrementally from the transcripts."""
    base = os.path.dirname(transcript)
    if os.path.basename(base) == "subagents":  # <project>/<session>/subagents/agent-<id>.jsonl
        base = os.path.dirname(os.path.dirname(base))
    sid = state["id"]
    files = {"": os.path.join(base, sid + ".jsonl")}
    for p in glob.glob(os.path.join(base, sid, "subagents", "agent-*.jsonl")):
        files[os.path.basename(p)[len("agent-"):-len(".jsonl")]] = p
    scans = state.get("scan") or {}
    for key, p in files.items():
        scans[key] = scan(p, scans.get(key) or {})
    state["scan"] = scans
    total = lambda keys: {k: sum((scans.get(x) or {}).get("tok", {}).get(k, 0) for x in keys) for k, _ in USAGE}
    state["tok"] = total(scans)
    for sub in state.get("subs", []):
        if sub.get("id") and sub["id"] in scans:  # "" is the main transcript
            sub["tok"] = total([sub["id"]])


def describe(ev, limit=160):
    tool = ev.get("tool_name", "")
    ti = ev.get("tool_input") or {}
    target = next(
        (ti[k] for k in ("file_path", "command", "pattern", "url", "description", "prompt") if ti.get(k)),
        "",
    )
    return f"{tool} · {target}"[:limit] if target else tool


def is_notification(ev):
    # background-agent results arrive as a synthetic prompt, not something the user typed
    return (ev.get("prompt") or "").lstrip().startswith("<task-notification>")


def log_entry(ev, sub_name):
    """(kind, text) for the activity timeline, or None if the event is not worth a line."""
    name = ev.get("hook_event_name", "")
    if name == "UserPromptSubmit":
        if is_notification(ev):
            return "sub", "Nhận kết quả từ subagent"
        return "prompt", (ev.get("prompt") or "")[:500]
    if name == "PreToolUse":
        # tool calls made inside a subagent carry its agent_id
        if ev.get("agent_id"):
            return "stool", f"[{sub_name}] " + describe(ev, 300)
        return "tool", describe(ev, 300)
    if name == "SubagentStart":
        return "sub", f"Subagent {sub_name} bắt đầu"
    if name == "SubagentStop":
        return "sub", f"Subagent {sub_name} xong"
    if name == "Notification":
        return "wait", ev.get("message", "")
    if name == "Stop":
        return "stop", "Xong lượt"
    if name == "SessionStart":
        return "start", "Vào phòng"
    if name == "SessionEnd":
        return "end", "Rời phòng"
    return None


def branch_of(cwd):
    try:
        out = subprocess.run(
            ["git", "-C", cwd, "branch", "--show-current"],
            capture_output=True, text=True, timeout=1,
        )
        return out.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def apply(state, ev, now):
    name = ev.get("hook_event_name", "")
    status, act = state.get("status", "idle"), state.get("act", "")
    subs = state.get("subs", [])
    aid = ev.get("agent_id")
    sub = next((x for x in subs if x["id"] == aid), None) if aid else None
    # SubagentStop does not always carry agent_type, so prefer the name recorded at start
    sub_name = (sub or {}).get("name") or ev.get("agent_type") or "subagent"

    entry = log_entry(ev, sub_name)
    if entry:
        state["log"] = (state.get("log", []) + [{"t": now, "k": entry[0], "text": entry[1]}])[-LOG_MAX:]
    if name == "UserPromptSubmit" and not is_notification(ev):
        state["task"] = (ev.get("prompt") or "")[:500]

    # events from inside a subagent update that subagent, never the parent's status or activity
    if name == "PreToolUse" and aid:
        if not sub:  # subagent started before this hook was installed
            sub = {"id": aid, "name": sub_name, "desc": "", "started": now, "tools": 0}
            subs.append(sub)
        sub.update(act=describe(ev), updated=now, tools=sub.get("tools", 0) + 1)
        state.update(subs=subs, updated=now)
        return state
    if name == "PreToolUse" and ev.get("tool_name") in SUBAGENT_TOOLS:
        # remember the task description; SubagentStart (which lacks it) follows right after
        ti = ev.get("tool_input") or {}
        state["pending"] = (state.get("pending", []) + [
            {"type": ti.get("subagent_type") or "general-purpose", "desc": (ti.get("description") or "")[:120]}
        ])[-10:]
    if name == "SubagentStart":
        pending = state.get("pending", [])
        # shortcut: match the task by agent type, first come first served; two parallel agents of one type may swap descriptions
        i = next((i for i, p in enumerate(pending) if p["type"] == ev.get("agent_type")), None)
        desc = pending.pop(i)["desc"] if i is not None else ""
        subs.append({"id": aid or "", "name": sub_name, "desc": desc, "act": "Bắt đầu", "started": now, "updated": now, "tools": 0})
        state.update(subs=subs, pending=pending, updated=now)
        return state
    if name == "SubagentStop":
        # shortcut: without agent_id, drop the oldest subagent; fine unless several run in parallel
        idx = next((i for i, x in enumerate(subs) if x["id"] == aid), 0 if subs else None)
        if idx is not None:
            subs.pop(idx)
        state.update(subs=subs, updated=now)
        return state

    if name == "SessionStart":
        status, act = "idle", "Vừa vào phòng"
    elif name == "UserPromptSubmit":
        status, act = "working", "Đang suy nghĩ…"
    elif name == "PreToolUse":
        status, act = "working", describe(ev)
    elif name == "Notification":
        msg = ev.get("message", "")
        status = "waiting" if "permission" in msg.lower() else "idle"
        act = msg or act
    elif name == "Stop":
        status, act = "idle", "Xong lượt, chờ lệnh tiếp"
    elif name == "SessionEnd":
        status, act, subs = "offline", "Session đã kết thúc", []
    else:
        return state

    if status != state.get("status"):
        state["since"] = now
    state.update(status=status, act=act, subs=subs, updated=now)
    return state


def main():
    try:
        ev = json.load(sys.stdin)
    except ValueError:
        return
    sid = re.sub(r"[^A-Za-z0-9_-]", "", str(ev.get("session_id", "")))
    if not sid:
        return
    os.makedirs(STATE_DIR, exist_ok=True)
    path = os.path.join(STATE_DIR, f"{sid}.json")
    try:
        with open(path) as f:
            state = json.load(f)
    except (OSError, ValueError):
        cwd = ev.get("cwd", "")
        state = {"id": sid, "name": os.path.basename(cwd) or sid[:8], "cwd": cwd, "branch": branch_of(cwd), "started": time.time()}
    if ev.get("cwd"):
        state["cwd"] = ev["cwd"]
    # agents switch branches mid-session; re-read at turn boundaries, not on every tool call (git costs ~10ms)
    if ev.get("hook_event_name") in ("SessionStart", "UserPromptSubmit", "Stop"):
        state["branch"] = branch_of(state.get("cwd", ""))
    # shortcut: read-modify-write without a lock; two hooks of one session at the same instant can lose an update
    state = apply(state, ev, time.time())
    if ev.get("transcript_path"):
        try:
            tokens(state, ev["transcript_path"])
        except Exception:  # token counts are a nice-to-have; never lose the status update over them
            pass
    write(path, state)


def write(path, data):
    # own temp file per process: hooks of one session run in parallel (parallel tool calls), and a shared
    # temp name let one process move another's half-written file into place, corrupting the state
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, path)


def statusline():
    """statusLine command: keep the usage limits for the room page and print a one-line summary."""
    try:
        ev = json.load(sys.stdin)
    except ValueError:
        return
    limits = ev.get("rate_limits") or {}
    ctx = (ev.get("context_window") or {}).get("used_percentage")
    sid = re.sub(r"[^A-Za-z0-9_-]", "", str(ev.get("session_id", "")))
    if sid:
        os.makedirs(os.path.join(STATE_DIR, "usage"), exist_ok=True)
        write(os.path.join(STATE_DIR, "usage", f"{sid}.json"),
              {"at": time.time(), "limits": limits, "ctx": ctx, "model": (ev.get("model") or {}).get("display_name")})
    parts = []
    for key, label in (("five_hour", "5h"), ("seven_day", "7d")):
        w = limits.get(key)
        if w and w.get("used_percentage") is not None:
            reset = time.strftime("%H:%M" if key == "five_hour" else "%a %H:%M", time.localtime(w.get("resets_at") or 0))
            parts.append(f"{label} {w['used_percentage']:.0f}% (reset {reset})")
    if ctx is not None:
        parts.append(f"ctx {ctx:.0f}%")
    print(" · ".join(parts))


if __name__ == "__main__":
    try:
        statusline() if sys.argv[1:] == ["statusline"] else main()
    except Exception:  # a broken monitor must never block Claude Code
        pass
    sys.exit(0)

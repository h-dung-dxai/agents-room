"""Run: python3 -m unittest test_hook.py"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

HOOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hook.py")


class HookTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()

    def send(self, **ev):
        ev.setdefault("session_id", "s1")
        ev.setdefault("cwd", "/tmp/proj")
        r = subprocess.run([sys.executable, HOOK], input=json.dumps(ev), text=True,
                           env={**os.environ, "AGENT_ROOM_STATE": self.dir})
        self.assertEqual(r.returncode, 0)
        with open(os.path.join(self.dir, "s1.json")) as f:
            return json.load(f)

    def test_lifecycle(self):
        s = self.send(hook_event_name="SessionStart")
        self.assertEqual((s["status"], s["name"]), ("idle", "proj"))
        s = self.send(hook_event_name="PreToolUse", tool_name="Edit", tool_input={"file_path": "a.rb"})
        self.assertEqual((s["status"], s["act"]), ("working", "Edit · a.rb"))
        s = self.send(hook_event_name="Notification", message="Claude needs your permission to use Bash")
        self.assertEqual(s["status"], "waiting")
        s = self.send(hook_event_name="Stop")
        self.assertEqual(s["status"], "idle")
        s = self.send(hook_event_name="SessionEnd")
        self.assertEqual(s["status"], "offline")

    def test_subagents(self):
        self.send(hook_event_name="UserPromptSubmit")
        self.send(hook_event_name="PreToolUse", tool_name="Agent",
                  tool_input={"subagent_type": "Explore", "description": "Map dashboard data flow"})
        self.send(hook_event_name="SubagentStart", agent_id="a1", agent_type="Explore")
        s = self.send(hook_event_name="SubagentStart", agent_id="a2", agent_type="Plan")
        self.assertEqual([(x["name"], x["desc"]) for x in s["subs"]],
                         [("Explore", "Map dashboard data flow"), ("Plan", "")])
        self.assertEqual(s["status"], "working")

        # a tool call inside a subagent updates that subagent, not the parent
        parent_act = s["act"]
        s = self.send(hook_event_name="PreToolUse", agent_id="a1", agent_type="Explore",
                      tool_name="Read", tool_input={"file_path": "x.rb"})
        self.assertEqual(s["act"], parent_act)
        self.assertEqual((s["subs"][0]["act"], s["subs"][0]["tools"]), ("Read · x.rb", 1))

        # SubagentStop without agent_type still logs the right name
        s = self.send(hook_event_name="SubagentStop", agent_id="a1")
        self.assertEqual([x["name"] for x in s["subs"]], ["Plan"])
        self.assertEqual(s["log"][-1]["text"], "Subagent Explore xong")

        # parent finishing its turn keeps the running subagent listed
        s = self.send(hook_event_name="Stop")
        self.assertEqual((s["status"], len(s["subs"])), ("idle", 1))

    def test_activity_log(self):
        self.send(hook_event_name="UserPromptSubmit", prompt="fix the heatmap")
        self.send(hook_event_name="PreToolUse", tool_name="Read", tool_input={"file_path": "a.vue"})
        self.send(hook_event_name="SubagentStart", agent_id="a1", agent_type="Explore")
        self.send(hook_event_name="PreToolUse", tool_name="Grep", agent_id="a1", agent_type="Explore",
                  tool_input={"pattern": "usePolling"})
        s = self.send(hook_event_name="Stop")
        self.assertEqual(s["task"], "fix the heatmap")
        self.assertEqual([e["text"] for e in s["log"]],
                         ["fix the heatmap", "Read · a.vue", "Subagent Explore bắt đầu",
                          "[Explore] Grep · usePolling", "Xong lượt"])
        for _ in range(60):
            s = self.send(hook_event_name="PreToolUse", tool_name="Bash", tool_input={"command": "ls"})
        self.assertEqual(len(s["log"]), 50)

    def test_task_notification_is_not_a_user_prompt(self):
        self.send(hook_event_name="UserPromptSubmit", prompt="review the API")
        s = self.send(hook_event_name="UserPromptSubmit",
                      prompt="<task-notification>\n<task-id>abc</task-id>\n</task-notification>")
        self.assertEqual(s["task"], "review the API")
        self.assertEqual(s["log"][-1], {"t": s["log"][-1]["t"], "k": "sub", "text": "Nhận kết quả từ subagent"})

    def test_branch_refreshes_after_checkout(self):
        repo = tempfile.mkdtemp()
        git = lambda *a: subprocess.run(["git", "-C", repo, *a], check=True, capture_output=True)
        git("init", "-b", "main")
        git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-m", "init")
        s = self.send(hook_event_name="SessionStart", cwd=repo)
        self.assertEqual(s["branch"], "main")
        git("checkout", "-b", "feature/1-x")
        s = self.send(hook_event_name="PreToolUse", cwd=repo, tool_name="Bash", tool_input={"command": "ls"})
        self.assertEqual(s["branch"], "main")  # not re-read on every tool call
        s = self.send(hook_event_name="Stop", cwd=repo)
        self.assertEqual(s["branch"], "feature/1-x")

    def test_bad_input_never_fails(self):
        r = subprocess.run([sys.executable, HOOK], input="not json", text=True,
                           env={**os.environ, "AGENT_ROOM_STATE": self.dir})
        self.assertEqual(r.returncode, 0)

    def test_tokens_from_transcripts(self):
        proj = tempfile.mkdtemp()
        main, sub = os.path.join(proj, "s1.jsonl"), os.path.join(proj, "s1", "subagents", "agent-a1.jsonl")
        os.makedirs(os.path.dirname(sub))
        line = lambda mid, i, o, cr=0: json.dumps({"type": "assistant", "message": {"id": mid, "usage": {
            "input_tokens": i, "output_tokens": o, "cache_read_input_tokens": cr, "cache_creation_input_tokens": 0}}}) + "\n"
        with open(main, "w") as f:
            # one response logged as two lines counts once
            f.write(line("m1", 10, 5, 100) + line("m1", 10, 5, 100) + '{"type":"user"}\n')
        self.send(hook_event_name="SubagentStart", agent_id="a1", agent_type="Explore")
        s = self.send(hook_event_name="PreToolUse", tool_name="Read", tool_input={}, transcript_path=main)
        self.assertEqual(s["tok"], {"in": 10, "out": 5, "cw": 0, "cr": 100})

        # later events read only what was appended, including a subagent's own transcript
        with open(main, "a") as f:
            f.write(line("m2", 1, 2))
        with open(sub, "w") as f:
            f.write(line("x1", 3, 4) + '{"type":"assistant","message":{"id":"x2","usa')  # last line still being written
        s = self.send(hook_event_name="Stop", transcript_path=main)
        self.assertEqual(s["tok"], {"in": 14, "out": 11, "cw": 0, "cr": 100})
        self.assertEqual(s["subs"][0]["tok"], {"in": 3, "out": 4, "cw": 0, "cr": 0})
        with open(sub, "a") as f:
            f.write('ge":{"input_tokens":1,"output_tokens":1}}}\n')
        s = self.send(hook_event_name="Stop", transcript_path=main)
        self.assertEqual(s["tok"]["out"], 12)

    def test_parallel_hooks_never_see_a_half_written_state(self):
        # a hook that reads a half-written state file starts the session over (new "started", log lost)
        started = self.send(hook_event_name="SessionStart")["started"]
        ev = os.path.join(tempfile.mkdtemp(), "ev.json")
        with open(ev, "w") as f:
            json.dump({"session_id": "s1", "cwd": "/tmp/proj", "hook_event_name": "PreToolUse",
                       "tool_name": "Bash", "tool_input": {"command": "x" * 300}}, f)
        env = {**os.environ, "AGENT_ROOM_STATE": self.dir}
        for _ in range(10):
            # stdin from a file, so all of them really run at once
            procs = []
            for _ in range(12):
                with open(ev) as f:
                    procs.append(subprocess.Popen([sys.executable, HOOK], stdin=f, env=env))
            for p in procs:
                p.wait()
        with open(os.path.join(self.dir, "s1.json")) as f:
            self.assertEqual(json.load(f)["started"], started)
        self.assertEqual([p for p in os.listdir(self.dir) if p.endswith(".tmp")], [])

    def test_statusline_records_limits(self):
        ev = {"session_id": "s1", "context_window": {"used_percentage": 41.6}, "model": {"display_name": "Opus"},
              "rate_limits": {"five_hour": {"used_percentage": 23.4, "resets_at": 1796200000},
                              "seven_day": {"used_percentage": 7, "resets_at": 1796600000}}}
        r = subprocess.run([sys.executable, HOOK, "statusline"], input=json.dumps(ev), text=True, capture_output=True,
                           env={**os.environ, "AGENT_ROOM_STATE": self.dir})
        self.assertEqual(r.returncode, 0)
        self.assertRegex(r.stdout, r"^5h 23% \(reset \d\d:\d\d\) · 7d 7% \(reset \w+ \d\d:\d\d\) · ctx 42%$")
        with open(os.path.join(self.dir, "usage", "s1.json")) as f:
            u = json.load(f)
        self.assertEqual((u["ctx"], u["model"], u["limits"]["five_hour"]["used_percentage"]), (41.6, "Opus", 23.4))


if __name__ == "__main__":
    unittest.main()

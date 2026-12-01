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


if __name__ == "__main__":
    unittest.main()

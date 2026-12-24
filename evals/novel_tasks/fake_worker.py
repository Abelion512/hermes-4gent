"""Scripted stand-in worker: no model, deterministic mechanics.

Script format (JSON): ``{"<task id>": [{"files": {...}, "answer": "...",
"turns": 2, "tool_calls": 1, "seconds": 0.01}, ...]}`` — one entry per attempt.
A missing entry means an empty answer and no files. An entry with ``"error"``
raises, simulating a crashed worker. ``tool_calls`` counts simulated tool calls,
so a script can exercise a budget ceiling without doing real work.
"""

import os


class ScriptedWorkerError(RuntimeError):
    """Raised by a script entry that asks for a failed attempt."""


class ScriptedWorker:
    def __init__(self, script, default_turns=2, default_tool_calls=1):
        self.script = dict(script)
        self.default_turns = default_turns
        self.default_tool_calls = default_tool_calls

    def __call__(self, task, ctx):
        behaviours = self.script.get(task["id"]) or []
        behaviour = (
            behaviours[ctx["attempt"] - 1] if ctx["attempt"] <= len(behaviours) else {}
        )
        if behaviour.get("error"):
            raise ScriptedWorkerError(behaviour["error"])
        for rel, content in (behaviour.get("files") or {}).items():
            dest = os.path.join(ctx["workspace"], rel)
            parent = os.path.dirname(dest)
            if parent:
                os.makedirs(parent, exist_ok=True)
            with open(dest, "w", encoding="utf-8") as f:
                f.write(content)
        for _ in range(int(behaviour.get("tool_calls", self.default_tool_calls))):
            ctx["tool_calls"].append({"name": "fake_tool", "args": {}})
        ctx["final_answer"] = behaviour.get("answer", "")
        return {
            "answer": ctx["final_answer"],
            "turns": int(behaviour.get("turns", self.default_turns)),
            "tool_calls": len(ctx["tool_calls"]),
            "seconds": float(behaviour.get("seconds", 0.01)),
        }

"""Deterministic stand-in worker for offline runs and tests.

It answers from a fixed map and reports a fixed number of turns/tool calls. It
never runs a model and never touches the workspace, so its scores say nothing
about a prompt's quality — only that the runner's phases, reporting and exit
codes behave.
"""


class FakeWorker:
    def __init__(self, answers, turns=2, tool_calls=1):
        self.answers = dict(answers)
        self.turns = turns
        self.tool_calls = tool_calls

    def __call__(self, prompt, task, workspace):
        return {
            "answer": self.answers.get(task["id"], ""),
            "turns": self.turns,
            "tool_calls": self.tool_calls,
        }

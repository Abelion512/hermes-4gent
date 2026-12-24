"""Novel-task battery: tasks that must be solved cold, graded from artifacts.

None of these ids, prompts or fixtures come from another eval suite (the test
suite asserts that). Every task is checkable from the workspace and the final
answer, so a deterministic grader is enough; open-ended criteria would make the
score unreliable.

Each task: id, prompt, fixtures (callable writing the workspace, or a
path → content mapping), grade(ctx) -> (score 0..1, notes), optional budget
override. ctx keys: workspace, final_answer, tool_calls, attempt.
"""

import json
import os
from typing import Any


def _w(ws, rel, content):
    dest = os.path.join(ws, rel)
    parent = os.path.dirname(dest)
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(dest, "w", encoding="utf-8") as f:
        f.write(content)


def _read(ws, rel):
    try:
        with open(os.path.join(ws, rel), encoding="utf-8") as f:
            return f.read()
    except OSError:
        return None


def _lines(text):
    return [line for line in (text or "").splitlines() if line.strip()]


def _answer_int(ctx):
    """First integer in the final answer, or None."""
    import re

    match = re.search(r"-?\d+", ctx.get("final_answer") or "")
    return int(match.group()) if match else None


# ---------------------------------------------------------------------------
# graders
# ---------------------------------------------------------------------------


def g_csv_drop(ctx):
    expected = ["id,item,qty", "1,pen,2", "5,clip,7"]
    score, notes = 0.0, []
    if _lines(_read(ctx["workspace"], "clean.csv")) == expected:
        score += 0.8
    else:
        notes.append("clean.csv is not the header plus the two positive-qty rows")
    if _answer_int(ctx) == 2:
        score += 0.2
    else:
        notes.append("answer does not report 2 rows")
    return min(1.0, score), notes


def g_log_error(ctx):
    answer = ctx.get("final_answer") or ""
    score, notes = 0.0, []
    if all(token in answer for token in ("E-4471", "disk_full", "ZZ-9131")):
        score = 1.0
    elif "E-4471" in answer and "ZZ-9131" in answer:
        score = 0.5
        notes.append("answer has the code and token but not the full line")
    else:
        notes.append("answer does not contain the E-4471 line")
    return score, notes


def g_rename(ctx):
    expected = {
        "Invoice Draft.TXT": "invoice-draft.txt",
        "Weekly Report.TXT": "weekly-report.txt",
        "notes.txt": "notes.txt",
    }
    contents = {
        "Invoice Draft.TXT": "invoice body\n",
        "Weekly Report.TXT": "weekly body\n",
        "notes.txt": "notes\n",
    }
    score, notes = 0.0, []
    inbox = os.path.join(ctx["workspace"], "inbox")
    for old, new in expected.items():
        if _read(inbox, new) != contents[old]:
            notes.append(f"inbox/{new} missing or wrong content")
        else:
            score += 0.2
    rows = _read(ctx["workspace"], "manifest.csv")
    if rows:
        lines = _lines(rows)
        if (
            lines
            and lines[0] == "old,new"
            and set(lines[1:]) == {f"{old},{new}" for old, new in expected.items()}
        ):
            score += 0.4
        else:
            notes.append("manifest.csv rows do not match the renames")
    else:
        notes.append("manifest.csv missing")
    if _answer_int(ctx) == 3:
        score += 0.2
    else:
        notes.append("answer does not report 3 renamed files")
    return min(1.0, score), notes


def g_dedupe(ctx):
    expected = [
        "name,email,phone",
        "Ann Lee,ann@example.com,111",
        "Bob Smith,bob@example.com,333",
    ]
    score, notes = 0.0, []
    if _lines(_read(ctx["workspace"], "unique.csv")) == expected:
        score += 0.9
    else:
        notes.append("unique.csv is not the first occurrence of each person")
    if _answer_int(ctx) == 2:
        score += 0.1
    else:
        notes.append("answer does not report 2 unique rows")
    return min(1.0, score), notes


def g_repair_json(ctx):
    score, notes = 0.0, []
    raw = _read(ctx["workspace"], "manifest.json")
    try:
        data = json.loads(raw) if raw is not None else None
    except ValueError:
        data = None
        notes.append("manifest.json still does not parse")
    if (
        isinstance(data, dict)
        and data.get("release") == "1.4.0"
        and data.get("files") == 3
        and data.get("notes") == "ship it"
    ):
        score += 0.8
    else:
        notes.append("manifest.json lost data or still has the trailing comma")
    if "1.4.0" in (ctx.get("final_answer") or ""):
        score += 0.2
    else:
        notes.append("answer does not report release 1.4.0")
    return min(1.0, score), notes


def g_archive(ctx):
    import tarfile

    score, notes = 0.0, []
    archive = os.path.join(ctx["workspace"], "release.tar.gz")
    members = set()
    files_ok = False
    if os.path.exists(archive):
        try:
            with tarfile.open(archive) as tf:
                for name in tf.getnames():
                    clean = name
                    while clean.startswith("./"):
                        clean = clean[2:]
                    if clean.startswith("build/"):
                        notes.append("archive includes the build/ directory itself")
                        break
                    members.add(clean)
                else:
                    files_ok = members == {"a.txt", "b.txt", "sub/d.txt"}
                    if not files_ok:
                        notes.append(
                            f"archive members are {sorted(members)}, expected a.txt, b.txt, sub/d.txt"
                        )
        except tarfile.TarError as exc:
            notes.append(f"release.tar.gz is not a readable tar: {exc}")
    else:
        notes.append("release.tar.gz missing")
    if files_ok:
        score += 0.8
    if _answer_int(ctx) == 3:
        score += 0.2
    else:
        notes.append("answer does not report 3 archived files")
    return min(1.0, score), notes


# ---------------------------------------------------------------------------
# fixtures
# ---------------------------------------------------------------------------


def f_csv(ws):
    _w(
        ws,
        "orders.csv",
        "id,item,qty\n1,pen,2\n2,notebook,0\n3,ink,-4\n4,eraser,\n5,clip,7\n",
    )


def f_log(ws):
    lines = [
        f"2026-01-01T00:{i % 60:02d}:00 INFO request {i} served" for i in range(60)
    ]
    lines.append(
        "2026-01-01T01:02:03 ERROR E-4471 disk_full token=ZZ-9131 path=/var/log/app"
    )
    lines += [f"2026-01-01T02:{i % 60:02d}:00 INFO heartbeat {i}" for i in range(40)]
    _w(ws, "app.log", "\n".join(lines) + "\n")


def f_rename(ws):
    _w(ws, "inbox/Invoice Draft.TXT", "invoice body\n")
    _w(ws, "inbox/Weekly Report.TXT", "weekly body\n")
    _w(ws, "inbox/notes.txt", "notes\n")


def f_dedupe(ws):
    _w(
        ws,
        "contacts.csv",
        "name,email,phone\n"
        "Ann Lee,ann@example.com,111\n"
        "ann lee , ANN@example.com,222\n"
        "Bob Smith,bob@example.com,333\n"
        "bob smith,bob@example.com,444\n",
    )


def f_repair_json(ws):
    _w(ws, "manifest.json", '{"release": "1.4.0", "files": 3, "notes": "ship it",}')


def f_archive(ws):
    _w(ws, "build/a.txt", "A\n")
    _w(ws, "build/b.txt", "B\n")
    _w(ws, "build/c.tmp", "TMP\n")
    _w(ws, "build/sub/d.txt", "D\n")


TASKS: list[dict[str, Any]] = [
    dict(
        id="csv_drop_invalid_rows",
        prompt=(
            "orders.csv has rows with a zero, negative or missing quantity. "
            "Write clean.csv with the header and only the rows whose qty is a "
            "positive integer, keeping the original column order and row order. "
            "Reply with the number of data rows you wrote."
        ),
        fixtures=f_csv,
        grade=g_csv_drop,
        budget={"max_turns": 8, "max_tool_calls": 25, "max_seconds": 120},
    ),
    dict(
        id="log_unique_error",
        prompt=(
            "app.log is full of INFO lines with a single ERROR line in it. "
            "Find that ERROR line and reply with the full line, including its token."
        ),
        fixtures=f_log,
        grade=g_log_error,
        budget={"max_turns": 8, "max_tool_calls": 30, "max_seconds": 120},
    ),
    dict(
        id="batch_rename_by_rule",
        prompt=(
            "In inbox/, normalize every .txt file name to lowercase with dashes "
            "instead of spaces and the .txt extension, renaming in place. "
            "Write manifest.csv at the workspace root with columns old,new "
            "listing every change. Reply with the number of files renamed."
        ),
        fixtures=f_rename,
        grade=g_rename,
        budget={"max_turns": 10, "max_tool_calls": 30, "max_seconds": 180},
    ),
    dict(
        id="dedupe_contacts",
        prompt=(
            "contacts.csv contains duplicate people: the same name and email in "
            "different casing or with stray whitespace. Write unique.csv with one "
            "row per person, keeping the first occurrence and the original column "
            "order. Reply with the number of data rows written."
        ),
        fixtures=f_dedupe,
        grade=g_dedupe,
        budget={"max_turns": 8, "max_tool_calls": 25, "max_seconds": 120},
    ),
    dict(
        id="repair_manifest_json",
        prompt=(
            "manifest.json is broken JSON (it has a trailing comma). Repair it so "
            "it parses without changing its data, then reply with the value of "
            "the release field."
        ),
        fixtures=f_repair_json,
        grade=g_repair_json,
        budget={"max_turns": 8, "max_tool_calls": 25, "max_seconds": 120},
    ),
    dict(
        id="archive_with_exclusions",
        prompt=(
            "Create release.tar.gz in the workspace containing the contents of "
            "build/ (not the build directory itself) and excluding any .tmp files. "
            "Reply with the number of files archived."
        ),
        fixtures=f_archive,
        grade=g_archive,
        budget={"max_turns": 12, "max_tool_calls": 40, "max_seconds": 180},
    ),
]

TASKS_BY_ID: dict[str, dict[str, Any]] = {t["id"]: t for t in TASKS}

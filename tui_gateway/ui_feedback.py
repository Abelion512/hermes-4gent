"""`/ui` feedback for the Intelligent UI transcript surface (ADR-0003).

A `/ui` command is consumed inside ``prompt.submit`` before the model turn, answers
itself over the same RPC, and writes one row to the gateway ``state.db``. Nothing
reaches the transcript: no user row, no assistant row, no turn.

Commands: ``/ui ok``, ``/ui bad <gambar|layout|kosong|lambat|link>``, ``/ui undo``,
``/ui stats``, ``/ui list``.

Target of a judgement, in order:

1. the message the command replies to (``params["reply_to"]``), read BEFORE
   ``normalize_reply_to`` because that drops the whole object when the excerpt is empty;
2. otherwise the last assistant answer of the session;
3. otherwise nothing is written and the reader is told there is nothing to judge.
"""
from __future__ import annotations

import logging
import time
from typing import Any, Optional

logger = logging.getLogger(__name__)

UI_COMMAND = "/ui"
UI_TAGS = ("gambar", "layout", "kosong", "lambat", "link")
UI_ACTIONS = ("ok", "bad", "undo", "stats", "list")
NO_ANSWER_TEXT = "belum ada jawaban untuk dinilai"
USAGE_TEXT = "/ui ok | /ui bad <gambar|layout|kosong|lambat|link> | /ui undo | /ui stats | /ui list"
STATS_WINDOW_S = 7 * 24 * 3600
LIST_LIMIT = 10
_MAX_MESSAGE_ID = 256


def parse_ui_command(text: Any) -> Optional[tuple[str, Optional[str]]]:
    """``(action, tag)`` for a ``/ui`` command, else ``None`` (a normal message).

    ``("help", None)`` for a bare ``/ui`` or an action the command does not know:
    it answers with the usage line instead of reaching the model.
    """
    if not isinstance(text, str):
        return None
    body = text.strip()
    if not body:
        return None
    head = body.split(None, 1)[0].lower()
    if head != UI_COMMAND:
        return None
    parts = body.split()
    if len(parts) < 2:
        return ("help", None)
    action = parts[1].lower()
    if action == "ok":
        return ("ok", None)
    if action == "bad":
        tag = parts[2].lower() if len(parts) > 2 else ""
        return ("bad", tag or None)
    if action in ("undo", "stats", "list"):
        return (action, None)
    return ("help", None)


def reply_target(params: Any) -> Optional[dict[str, Any]]:
    """The message this command replies to, read straight from the submit params."""
    if not isinstance(params, dict):
        return None
    raw = params.get("reply_to")
    if not isinstance(raw, dict):
        return None
    message_id = raw.get("message_id")
    if isinstance(message_id, str) and message_id.strip():
        return {"message_id": message_id.strip()[:_MAX_MESSAGE_ID]}
    row_id = raw.get("row_id")
    if isinstance(row_id, int) and not isinstance(row_id, bool) and row_id > 0:
        return {"message_id": None, "row_id": row_id}
    return None


def last_answer(history: Any) -> Optional[dict[str, Any]]:
    """The last assistant answer of a session history, with its 1-based answer index."""
    if not isinstance(history, list):
        return None
    index = 0
    found: Optional[dict[str, Any]] = None
    for message in history:
        if not isinstance(message, dict) or message.get("role") != "assistant":
            continue
        index += 1
        found = {
            "answer_index": index,
            "message_id": _history_message_id(message),
            "model": message.get("model") if isinstance(message.get("model"), str) else None,
        }
    return found


def _history_message_id(message: dict[str, Any]) -> Optional[str]:
    for key in ("message_id", "row_id", "id"):
        value = message.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()[:_MAX_MESSAGE_ID]
        if isinstance(value, int) and not isinstance(value, bool) and value > 0:
            return str(value)
    return None


def _holder(db: Any) -> Any:
    holder = getattr(db, "holder", None)
    return holder() if callable(holder) else None


def _confirm(action: str, tag: Optional[str]) -> str:
    return f"feedback sent · {action}/{tag}" if tag else f"feedback sent · {action}"


def _record(holder, session_id: str, target: dict[str, Any], verdict: str,
            tag: Optional[str], model: Optional[str]) -> None:
    holder._write_sql(
        "INSERT INTO ui_feedback (ts, session_id, message_id, answer_index, verdict, tag, model, note)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, NULL)",
        (time.time(), session_id, target.get("message_id"), target.get("answer_index"),
         verdict, tag, model))


def _undo(holder, session_id: str) -> bool:
    return holder._write_rowcount(
        "DELETE FROM ui_feedback WHERE id = ("
        " SELECT id FROM ui_feedback WHERE session_id = ? ORDER BY ts DESC, id DESC LIMIT 1)",
        (session_id,)) > 0


def _stats_lines(holder, session_id: str) -> list[str]:
    cutoff = time.time() - STATS_WINDOW_S
    rows = holder._read_all(
        "SELECT model, verdict, COUNT(*) FROM ui_feedback"
        " WHERE session_id = ? AND ts >= ? GROUP BY model, verdict",
        (session_id, cutoff))
    per_model: dict[str, dict[str, int]] = {}
    for model, verdict, count in rows:
        key = model or "unknown"
        per_model.setdefault(key, {"ok": 0, "bad": 0})[verdict] = int(count)
    tag_rows = holder._read_all(
        "SELECT tag, COUNT(*) FROM ui_feedback"
        " WHERE session_id = ? AND ts >= ? AND verdict = 'bad' AND tag IS NOT NULL"
        " GROUP BY tag ORDER BY 2 DESC, tag ASC LIMIT 3",
        (session_id, cutoff))
    if not per_model:
        return ["belum ada feedback dalam 7 hari"]
    lines = []
    for model, counts in sorted(per_model.items()):
        total = counts["ok"] + counts["bad"]
        ratio = (counts["bad"] / total * 100) if total else 0.0
        lines.append(f"{model}: ok {counts['ok']} · bad {counts['bad']} · bad {ratio:.0f}%")
    if tag_rows:
        lines.append("tag terbanyak: " + ", ".join(f"{tag} {int(count)}" for tag, count in tag_rows))
    return lines


def _list_lines(holder, session_id: str) -> list[str]:
    rows = holder._read_all(
        "SELECT ts, verdict, tag, model FROM ui_feedback"
        " WHERE session_id = ? ORDER BY ts DESC, id DESC LIMIT ?",
        (session_id, LIST_LIMIT))
    if not rows:
        return ["belum ada feedback di sesi ini"]
    lines = []
    for ts, verdict, tag, model in rows:
        when = time.strftime("%Y-%m-%d %H:%M", time.localtime(float(ts)))
        lines.append(f"{when} · {verdict}{('/' + tag) if tag else ''} · {model or 'unknown'}")
    return lines


def ui_feedback_body(text: Any, sid: str, params: Any, session: Any, *,
                     db_opener: Any = None) -> Optional[dict]:
    """The ``ui_feedback`` body for a ``/ui`` command, or ``None`` when *text* is a normal message."""
    parsed = parse_ui_command(text)
    if parsed is None:
        return None
    action, tag = parsed

    if action == "help" or (action == "bad" and tag not in UI_TAGS):
        return {"action": "help", "text": USAGE_TEXT}

    history = (session or {}).get("history") if isinstance(session, dict) else None
    target: Optional[dict[str, Any]] = None
    model: Optional[str] = None
    if action in ("ok", "bad"):
        # Only a judgement needs a target; undo/stats/list read what is already stored.
        target = reply_target(params)
        answer = last_answer(history)
        if target is None:
            if answer is None:
                return {"action": action, "text": NO_ANSWER_TEXT}
            target = {"message_id": answer["message_id"], "answer_index": answer["answer_index"]}
        model = answer["model"] if answer else None

    if db_opener is None:
        from tui_gateway.session_workdir import _session_db  # rebound onto server.py's globals
        db_opener = _session_db
    with db_opener(session or {}) as db:
        holder = _holder(db)
        if holder is None:
            logger.warning("prompt.submit: /ui feedback has no state.db handle")
            return {"action": action, "text": "state.db tidak tersedia"}
        try:
            if action in ("ok", "bad"):
                if target is None:  # resolved above; narrowed here for the type checker
                    return {"action": action, "text": NO_ANSWER_TEXT}
                _record(holder, sid, target, action, tag, model)
                body = {"action": action, "tag": tag, "text": _confirm(action, tag)}
            elif action == "undo":
                removed = _undo(holder, sid)
                body = {"action": "undo", "removed": removed,
                        "text": "feedback terakhir dihapus" if removed else "belum ada feedback"}
            elif action == "stats":
                lines = _stats_lines(holder, sid)
                body = {"action": "stats", "lines": lines, "text": lines[0]}
            else:
                lines = _list_lines(holder, sid)
                body = {"action": "list", "lines": lines, "text": lines[0]}
        except Exception:
            logger.warning("prompt.submit: /ui feedback write failed", exc_info=True)
            return {"action": action, "text": "feedback gagal disimpan"}
    return body

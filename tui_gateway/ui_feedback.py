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


def _confirm(action: str, tag: Optional[str]) -> str:
    return f"feedback sent · {action}/{tag}" if tag else f"feedback sent · {action}"


def _record(feedback: Any, session_id: str, target: dict[str, Any], verdict: str,
            tag: Optional[str], model: Optional[str]) -> None:
    feedback.record(
        session_id,
        verdict=verdict,
        tag=tag,
        message_id=target.get("message_id"),
        answer_index=target.get("answer_index"),
        model=model,
    )


def _undo(feedback: Any, session_id: str) -> bool:
    return feedback.undo_last(session_id)


def _stats_lines(feedback: Any, session_id: str) -> list[str]:
    cutoff = time.time() - STATS_WINDOW_S
    tally = feedback.tally(session_id, since=cutoff)
    if not tally:
        return ["belum ada feedback dalam 7 hari"]
    lines = []
    for row in tally:
        total = row.ok + row.bad
        ratio = (row.bad / total * 100) if total else 0.0
        lines.append(f"{row.model}: ok {row.ok} · bad {row.bad} · bad {ratio:.0f}%")
    tags = feedback.top_tags(session_id, since=cutoff, limit=3)
    if tags:
        lines.append("tag terbanyak: " + ", ".join(f"{tag} {count}" for tag, count in tags))
    return lines


def _list_lines(feedback: Any, session_id: str) -> list[str]:
    rows = feedback.recent(session_id, limit=LIST_LIMIT)
    if not rows:
        return ["belum ada feedback di sesi ini"]
    lines = []
    for row in rows:
        when = time.strftime("%Y-%m-%d %H:%M", time.localtime(float(row.ts)))
        tag = ("/" + row.tag) if row.tag else ""
        lines.append(f"{when} · {row.verdict}{tag} · {row.model or 'unknown'}")
    return lines


ATTACHMENTS_REFUSED_TEXT = (
    "/ui tidak menerima lampiran: {count} lampiran tetap di composer. "
    "Kirim tanpa lampiran untuk memakai /ui."
)
# What a visual surface draws instead of the sentence above. The renderer owns the component;
# this is the contract it reads, so the words are never hardcoded per client.
ATTACHMENT_REJECTED_NOTICE = "attachment_rejected"
ATTACHMENT_REJECTED_ACTIONS = (
    {"id": "send_as_message", "label": "Kirim sebagai pesan biasa"},
    {"id": "discard_attachments", "label": "Buang lampiran"},
)


def _staged_attachments(session: Any) -> list[str]:
    """The files staged on this session that no turn has taken yet.

    ``prompt.submit`` stages them as ``attached_images``/``attached_media``; a ``TurnClaim``
    takes them for a real turn. A command that answers before that claim still sees them here.
    """
    if not isinstance(session, dict):
        return []
    return [*(session.get("attached_images") or ()), *(session.get("attached_media") or ())]


def _attachment_refusal(session: Any, count: int) -> dict:
    """A command's answer when files are staged: say so, keep the files, name the next steps.

    Nothing has taken the files yet, so leaving them staged is the hand-back; a claim that did
    take them (a queued turn) gets them returned by ``TurnClaim.hand_back_attachments``.
    """
    claim = session.get("_turn_claim") if isinstance(session, dict) else None
    if claim is not None and hasattr(claim, "hand_back_attachments"):
        claim.hand_back_attachments(session)
    return {
        "action": "help",
        "attachments_kept": count,
        "text": ATTACHMENTS_REFUSED_TEXT.format(count=count),
        "notice": {
            "kind": ATTACHMENT_REJECTED_NOTICE,
            "command": UI_COMMAND,
            "attachment_count": count,
            "actions": [dict(action) for action in ATTACHMENT_REJECTED_ACTIONS],
        },
    }


def ui_feedback_body(text: Any, sid: str, params: Any, session: Any, *,
                     db_opener: Any = None) -> Optional[dict]:
    """The ``ui_feedback`` body for a ``/ui`` command, or ``None`` when *text* is a normal message."""
    parsed = parse_ui_command(text)
    if parsed is None:
        return None
    action, tag = parsed

    files = _staged_attachments(session)
    if files:
        return _attachment_refusal(session, len(files))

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
        feedback = getattr(db, "feedback", None)
        if feedback is None:
            logger.warning("prompt.submit: /ui feedback has no state.db handle")
            return {"action": action, "text": "state.db tidak tersedia"}
        try:
            if action in ("ok", "bad"):
                if target is None:  # resolved above; narrowed here for the type checker
                    return {"action": action, "text": NO_ANSWER_TEXT}
                _record(feedback, sid, target, action, tag, model)
                body = {"action": action, "tag": tag, "text": _confirm(action, tag)}
            elif action == "undo":
                removed = _undo(feedback, sid)
                body = {"action": "undo", "removed": removed,
                        "text": "feedback terakhir dihapus" if removed else "belum ada feedback"}
            elif action == "stats":
                lines = _stats_lines(feedback, sid)
                body = {"action": "stats", "lines": lines, "text": lines[0]}
            else:
                lines = _list_lines(feedback, sid)
                body = {"action": "list", "lines": lines, "text": lines[0]}
        except Exception:
            logger.warning("prompt.submit: /ui feedback write failed", exc_info=True)
            return {"action": action, "text": "feedback gagal disimpan"}
    return body

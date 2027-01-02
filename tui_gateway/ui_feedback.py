"""`/ui` feedback for the Intelligent UI transcript surface (ADR-0003).

A `/ui` command is consumed inside ``prompt.submit`` before the model turn, answers
itself over the same RPC, and writes one row to the gateway ``state.db``. Nothing
reaches the transcript: no user row, no assistant row, no turn.

Commands: ``/ui ok - <reason>``, ``/ui bad <gambar|layout|kosong|lambat|link> [n] - <reason>``,
``/ui undo``, ``/ui stats``, ``/ui list``.

``n`` is the 1-based rendered item of the answer the reader is talking about (the 3rd of
five images); the note is their own words after ``" - "``. A row is written ``queued``;
the lane agent claims it and closes it with the PR that answers it (``update_status`` on
the feedback repository), and ``/ui list`` is where that shows up.

Target of a judgement, in order:

1. the message the command replies to (``params["reply_to"]``), read BEFORE
   ``normalize_reply_to`` because that drops the whole object when the excerpt is empty;
2. otherwise the last assistant answer of the session;
3. otherwise nothing is written and the reader is told there is nothing to judge.
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Any, Optional

logger = logging.getLogger(__name__)

UI_COMMAND = "/ui"
UI_TAGS = ("gambar", "layout", "kosong", "lambat", "link")
UI_ACTIONS = ("ok", "bad", "undo", "stats", "list")
NO_ANSWER_TEXT = "belum ada jawaban untuk dinilai"
USAGE_TEXT = "/ui ok - <alasan> | /ui bad <tag> [n] - <alasan> | /ui undo | /ui stats | /ui list"
STATS_WINDOW_S = 7 * 24 * 3600
LIST_LIMIT = 10
# A note is the reader's own words; past this the row keeps the first 500 and the reply says so.
NOTE_MAX_CHARS = 500
NOTE_TRUNCATED_TEXT = "catatan dipotong"
# The separator the note starts at: space, hyphen, space. A note may hold dashes of its own.
NOTE_SEPARATOR = " - "
# ``/ui list`` is one line per row, so a note is folded onto that line and cut with an ellipsis: a note
# that arrived on several lines, or one long enough to push the rows under it out of view, would stop
# being a column and start being a paragraph (UIUX §4).
NOTE_LIST_MAX_CHARS = 80
# ``/ui list`` prints a missing field as this, never as an empty column.
EMPTY_FIELD = "–"
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")
_MAX_MESSAGE_ID = 256


@dataclass(frozen=True)
class UiFeedbackCommand:
    """One parsed ``/ui`` line: the action, and for ``bad`` what it names."""

    action: str
    tag: Optional[str] = None
    target_index: Optional[int] = None
    note: Optional[str] = None
    note_truncated: bool = False


def parse_ui_feedback(text: Any) -> Optional[UiFeedbackCommand]:
    """The command *text* spells, or ``None`` (a normal message).

    ``UiFeedbackCommand("help")`` for a bare ``/ui``, an unknown action, an unknown tag, a
    bad index or extra words with no ``" - "`` in front of them: it answers with the usage
    line instead of reaching the model, and a reader never believes a note was saved when
    it was not.
    """
    if not isinstance(text, str):
        return None
    body = text.strip()
    if not body:
        return None
    head = body.split(None, 1)[0].lower()
    if head != UI_COMMAND:
        return None
    rest = body[len(head):]
    before, note, truncated = _split_note(rest)
    parts = before.split()
    if not parts:
        return UiFeedbackCommand("help")
    action = parts[0].lower()
    if action == "ok":
        # Every verdict owes a reason, the good ones included: an `ok` with no " - <alasan>" is the
        # usage line, and the words the reader did type are stored rather than dropped.
        if not note:
            return UiFeedbackCommand("help")
        return UiFeedbackCommand("ok", None, None, note, truncated)
    if action in ("undo", "stats", "list"):
        return UiFeedbackCommand(action)
    if action != "bad":
        return UiFeedbackCommand("help")
    if len(parts) < 2:
        return UiFeedbackCommand("help")
    tag = parts[1].lower()
    index: Optional[int] = None
    extra = parts[2:]
    if extra:
        # ``isdecimal()``, not ``isdigit()``: "³".isdigit() is true and int("³") raises, so a superscript
        # index would escape the handler as an RPC error instead of answering the usage line.
        if len(extra) > 1 or not extra[0].isdecimal():
            return UiFeedbackCommand("help")
        index = int(extra[0])
        if index < 1:
            return UiFeedbackCommand("help")
    if not note:
        # A tag names the kind of fault; the reason is the reader's own words, and a row without
        # them is the archive nobody can act on. `/ui bad <tag>` alone is the usage line.
        return UiFeedbackCommand("help")
    return UiFeedbackCommand("bad", tag, index, note, truncated)


def parse_ui_command(text: Any) -> Optional[tuple[str, Optional[str]]]:
    """``(action, tag)`` for a ``/ui`` command, else ``None`` (a normal message).

    Kept for callers that only route on the action; :func:`parse_ui_feedback` is the parser
    that also reads the index and the note, and this is the same parse narrowed.
    """
    parsed = parse_ui_feedback(text)
    if parsed is None:
        return None
    return (parsed.action, parsed.tag)


def _split_note(rest: str) -> tuple[str, Optional[str], bool]:
    """``(before the note, note, truncated)`` for the text after ``/ui``."""
    if NOTE_SEPARATOR in rest:
        before, _, raw = rest.partition(NOTE_SEPARATOR)
        note = raw.strip() or None
    else:
        before, note = rest, None
    if note is None:
        return before, None, False
    if len(note) > NOTE_MAX_CHARS:
        return before, note[:NOTE_MAX_CHARS].rstrip(), True
    return before, note, False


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


# A reloaded transcript reads a session's verdicts in one go. Bounded like every other read: a chat with
# more than this many verdicts is already past what `/ui list` shows on one screen.
TRANSCRIPT_ROWS_LIMIT = 500


def feedback_rows(feedback: Any, session_id: str, *, limit: int = TRANSCRIPT_ROWS_LIMIT) -> list[dict[str, Any]]:
    """The session's stored verdicts as transcript rows, oldest first.

    A row is the line the live command drew: the typed `/ui` line and the answer `prompt.submit` gave, so the
    client formats it with the same helpers and a reloaded row looks exactly like the one written live. The
    rows travel in a read payload only — nothing here is written back into the transcript, so the model never
    sees them. The stored note is already cut to what was saved, so a reloaded row cannot say it was.
    """
    return [_transcript_row(entry) for entry in reversed(feedback.recent(session_id, limit=limit))]


def _transcript_row(entry: Any) -> dict[str, Any]:
    command = UiFeedbackCommand(action=entry.verdict, tag=entry.tag, target_index=entry.target_index, note=entry.note)
    typed = f"/ui {command.action}" + (f" {command.tag}" if command.tag else "")
    if command.target_index is not None:
        typed += f" {command.target_index}"
    if command.note:
        typed += f"{NOTE_SEPARATOR}{command.note}"
    answer: dict[str, Any] = {"action": command.action}
    if command.tag:
        answer["tag"] = command.tag
    answer["text"] = _confirm(command)
    return {"ts": entry.ts, "command": typed, "answer": answer}


def _confirm(command: UiFeedbackCommand) -> str:
    if command.action != "bad" or not command.tag:
        return f"feedback sent · {command.action}"
    line = f"feedback sent · bad/{command.tag}"
    if command.target_index is not None:
        line += f" · #{command.target_index}"
    if command.note_truncated:
        line += f" · {NOTE_TRUNCATED_TEXT}"
    return line


def _record(feedback: Any, session_id: str, target: dict[str, Any], command: UiFeedbackCommand,
            model: Optional[str]) -> None:
    # Only the fields the command actually carries are passed: a verdict with no index and no
    # note writes exactly the row it wrote before those existed.
    extra: dict[str, Any] = {}
    if command.target_index is not None:
        extra["target_index"] = command.target_index
    if command.note:
        extra["note"] = command.note
    feedback.record(
        session_id,
        verdict=command.action,
        tag=command.tag,
        message_id=target.get("message_id"),
        answer_index=target.get("answer_index"),
        model=model,
        **extra,
    )


# How a status is said out loud: the stored value, except the one the reader already knows by name.
_STATUS_WORDS = {"in_progress": "in progress"}
# The status a row is written with, and the two that close it. The store owns these values; the
# command only needs their names to say a row's own state back to the reader.
_INITIAL_STATUS = "queued"
_CLOSED_STATUSES = ("fixed", "wontfix")


def _undo(feedback: Any, session_id: str) -> str:
    """The undo's one line: removed, nothing there, or the newest row is already someone's."""
    if feedback.undo_last(session_id):
        return "feedback terakhir dihapus"
    newest = feedback.recent(session_id, limit=1)
    if newest:
        # The row's own status, not a guess: a closed row is not "in progress".
        status = getattr(newest[0], "status", None) or _INITIAL_STATUS
        return f"baris terakhir sudah {_STATUS_WORDS.get(status, status)}"
    return "belum ada feedback"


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
    per_status: dict[str, int] = {}
    for row in tally:
        for status, count in row.statuses():
            per_status[status] = per_status.get(status, 0) + count
    if per_status:
        lines.append("per status: " + " · ".join(f"{status} {count}" for status, count in per_status.items()))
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
        tag = ("/" + row.tag) if row.tag else ""
        target = f"#{row.target_index}" if getattr(row, "target_index", None) else EMPTY_FIELD
        # The proof a row is closed (its ref) outranks the name of whoever holds it.
        who = getattr(row, "ref", None) or getattr(row, "owner", None) or EMPTY_FIELD
        note = _list_note(getattr(row, "note", None))
        status = getattr(row, "status", None) or "queued"
        # A closed row says when it closed: the moment it was claimed or answered is what
        # tells a reader whether the note above still describes the build in front of them.
        closed = getattr(row, "updated_ts", None)
        shut = f" · ditutup {_stamp(closed)}" if closed and status in _CLOSED_STATUSES else ""
        lines.append(
            f"{_stamp(row.ts)} · {row.verdict}{tag} · {target} · {status} · {who} · {note}{shut}"
        )
    return lines


def _list_note(note: Any) -> str:
    """One row's note as one line: whitespace folded, and cut with an ellipsis past the cap."""
    if note is None:
        return EMPTY_FIELD
    text = " ".join(str(note).split())
    if not text:
        return EMPTY_FIELD
    if len(text) > NOTE_LIST_MAX_CHARS:
        return text[: NOTE_LIST_MAX_CHARS - 1].rstrip() + "…"
    return text


def _stamp(ts: Any) -> str:
    """``29 Des 07:14`` — the reader's own date, in the app's short Indonesian month."""
    local = time.localtime(float(ts))
    return f"{local.tm_mday} {_MONTHS[local.tm_mon - 1]} {local.tm_hour:02d}:{local.tm_min:02d}"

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


def _attachment_refusal(count: int) -> dict:
    """A command's answer when files are staged: say so, keep the files, name the next steps.

    Leaving them staged is the hand-back: a command answers before ``TurnClaim`` runs, so nothing
    has taken them. A claim that already took its own keeps them — those belong to the running
    turn, and putting them back would run that turn without its images.
    """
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
    command = parse_ui_feedback(text)
    if command is None:
        return None

    files = _staged_attachments(session)
    if files:
        return _attachment_refusal(len(files))

    if command.action == "help" or (command.action == "bad" and command.tag not in UI_TAGS):
        return {"action": "help", "text": USAGE_TEXT}

    action = command.action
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
    try:
        with db_opener(session or {}) as db:
            feedback = getattr(db, "feedback", None)
            if feedback is None:
                logger.warning("prompt.submit: /ui feedback has no state.db handle")
                return {"action": action, "text": "state.db tidak tersedia"}
            try:
                if action in ("ok", "bad"):
                    if target is None:  # resolved above; narrowed here for the type checker
                        return {"action": action, "text": NO_ANSWER_TEXT}
                    _record(feedback, sid, target, command, model)
                    body = {"action": action, "tag": command.tag, "text": _confirm(command)}
                    if command.target_index is not None:
                        body["target_index"] = command.target_index
                    if command.note:
                        body["note"] = command.note
                elif action == "undo":
                    text_line = _undo(feedback, sid)
                    body = {"action": "undo", "removed": text_line == "feedback terakhir dihapus",
                            "text": text_line}
                elif action == "stats":
                    lines = _stats_lines(feedback, sid)
                    body = {"action": "stats", "lines": lines, "text": lines[0]}
                else:
                    lines = _list_lines(feedback, sid)
                    body = {"action": "list", "lines": lines, "text": lines[0]}
            except Exception:
                logger.warning("prompt.submit: /ui feedback write failed", exc_info=True)
                return {"action": action, "text": "feedback gagal disimpan"}
    except Exception:
        # A store that will not open is not a write that failed: the reader is told the store is gone
        # instead of losing the whole submit call to an exception nobody sees.
        logger.warning("prompt.submit: /ui feedback could not open state.db", exc_info=True)
        return {"action": action, "text": "state.db tidak tersedia"}

    return body

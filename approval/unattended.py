"""Unattended contexts for :mod:`approval.gate`: who cannot answer a prompt, and why.

One :class:`Unattended` per non-interactive context (single-query ``-q``, cron, an
unattended platform, a turn Hermes started itself) plus the scan that picks the first
one in deny mode, and the two decisions that layer reads (a dangerous or remote-write
command, a code-running tool). Session state and the result constructors stay in
``approval.gate`` and are read through it at call time.
"""

from dataclasses import dataclass

from approval import context as approval_context
from approval.context import (
    _get_session_platform, _is_cron_approval_context, _is_single_query_approval_context,
    _is_unattended_platform_approval_context, _is_unattended_turn_approval_context,
)
from approval.detection.remote_vcs import detect_remote_writes


@dataclass(frozen=True)
class _Unattended:
    """One non-interactive context and the text every gate uses to explain it."""
    name: str       # "single_query" | "cron" | "unattended"
    cfg_key: str    # approvals.<cfg_key>: approve|deny
    clause: str     # "why nobody can approve" (lower-case sentence fragment)
    scope: str      # "in cron jobs" — completes "To allow ... {scope}"
    trust: str      # execute_code: "approve only if {trust}"
    # A person typed this turn's request and only cannot answer a prompt (-q). Hermes itself started
    # every other context's turn (cron, an unattended platform, a wake), so only those refuse a remote
    # repository write the person never asked for.
    person_asked: bool = False

    def mode(self) -> str:
        # Looked up on the defining module at call time so tests patching the getters keep working.
        return getattr(approval_context, f"_get_{self.name}_approval_mode")()

    def block_message(self, subject: str, *, noun: str, advice: str) -> str:
        return (f"BLOCKED: {subject} but {self.clause}. {advice} To allow {noun} {self.scope}, set "
                f"approvals.{self.cfg_key}: approve in config.yaml.")

    @property
    def exec_tail(self) -> str:
        return (f"{self.clause[0].upper()}{self.clause[1:]}. Use normal tools "
                f"instead, or set approvals.{self.cfg_key}: approve only if {self.trust}.")


_SINGLE_QUERY_CTX = _Unattended(
    "single_query", "single_query_mode",
    "single-query mode (-q) runs without a user present to approve it",
    "in single-query mode", "this single-query run is intentionally trusted", person_asked=True,
)


_HERMES_LAUNCHED_SINGLE_QUERY_CTX = _Unattended(
    "single_query", "single_query_mode",
    "this single-query run (-q) was started by a Hermes turn, not by a user present to approve it",
    "in single-query mode", "this single-query run is intentionally trusted",
)


_CRON_CTX = _Unattended(
    "cron", "cron_mode", "cron jobs run without a user present to approve it",
    "in cron jobs", "this cron profile is intentionally trusted",
)


def _unattended_contexts() -> list[_Unattended]:
    """Active unattended contexts. Single-query is first (``hermes chat -q`` exports
    HERMES_INTERACTIVE=1 but nobody answers); cron beats a platform marker because cron
    binds the platform for delivery routing only. Callers block on any deny; this order
    only chooses which denial is reported."""
    contexts = []
    if _is_single_query_approval_context():
        contexts.append(_HERMES_LAUNCHED_SINGLE_QUERY_CTX if approval_context._is_hermes_launched_single_query()
                        else _SINGLE_QUERY_CTX)
    if _is_cron_approval_context():
        contexts.append(_CRON_CTX)
    elif _is_unattended_platform_approval_context():
        contexts.append(_Unattended(
            "unattended", "unattended_mode", _unattended_clause(),
            "on unattended platforms", "sessions on this surface are intentionally trusted",
        ))
    elif _is_unattended_turn_approval_context():
        contexts.append(_unattended_turn_ctx())
    return contexts


def _unattended_scan(contexts: list[_Unattended] | None = None) -> tuple[list[_Unattended], _Unattended | None]:
    """Active unattended contexts (or the given subset) and the first one whose mode is deny.

    Single-query is listed ahead of cron or an unattended platform. A later deny
    still blocks: an earlier approve does not waive it (#156677).
    """
    if contexts is None:
        contexts = _unattended_contexts()
    denial = next((ctx for ctx in contexts if ctx.mode() == "deny"), None)
    return contexts, denial


def _unattended_turn_ctx() -> _Unattended:
    """The ``unattended`` context of a turn Hermes started by itself (a Kanban wake, a process or delegation result)."""
    return _Unattended(
        "unattended", "unattended_mode",
        f"this turn was started by {approval_context._unattended_turn_starter()}, not by a user present to approve it",
        "in unattended turns", "turns Hermes starts on this profile are intentionally trusted",
    )


def _unattended_clause() -> str:
    """Why nobody can approve in the ``unattended`` context: its platform, else what started its turn."""
    if _is_unattended_platform_approval_context():
        return f"this session runs on an unattended platform ({_get_session_platform()}) with no user present to approve it"
    return f"this turn was started by {approval_context._unattended_turn_starter()}, not by a user present to approve it"


def _unattended_deny(command: str, ctx: _Unattended) -> dict | None:
    """Deny-mode handling for one unattended context (cron / -q / webhook); None = allow."""
    if ctx.mode() != "deny":
        return None

    def block(subject: str, noun: str = "dangerous commands",
              advice: str = "Find an alternative approach that avoids this command.") -> dict:
        return {"approved": False, "message": ctx.block_message(subject, noun=noun, advice=advice)}

    from approval import gate as _a

    pending = _a._unapproved_findings(command, _a._is_permanently_approved)
    if pending is not None:
        keys, description = pending
        result = block(f"Command flagged as dangerous ({description})")
        if ctx.name == "single_query":
            result.update(pattern_key=keys[0], description=description)
        return result
    # A person's own turn (attended, or -q) runs these unprompted; a turn Hermes started may not.
    if ctx.person_asked:
        return None
    writes = [key for key in detect_remote_writes(command) if not _a._is_permanently_approved(key)]
    if not writes:
        return None
    description = "; ".join(writes)
    return block(f"Command writes to a remote repository ({description})", noun="remote repository writes",
                 advice="Do not retry it by another route; leave the merge or push for the user and report "
                        "that it is waiting for them.")


def _unattended_code_decision(ctx: _Unattended, pattern_key: str, description: str) -> dict:
    """A code-running tool (*pattern_key* names it) in an unattended context nobody can answer: its mode decides."""
    if ctx.mode() == "deny":
        from approval import gate as _a

        return _a._denied(
            f"BLOCKED: {pattern_key} runs arbitrary local Python (including "
            "subprocess calls that bypass shell-string approval checks). " + ctx.exec_tail,
            pattern_key=pattern_key, description=description, outcome="blocked", noun="code",
        )
    return _a._approved()

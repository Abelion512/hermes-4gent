"""aero — the Aero card prompt.

The renderer lives in the desktop app (``apps/desktop/src/plugins/aero``); what a
model needs from this half is the grammar, and it needs it every turn rather than
behind a skill nobody calls. The section is frozen into each new session prompt by
core, so it is written once per conversation and stays inside the prompt cache.

Nothing here draws anything: the same directive the app already renders is all this
half adds.
"""

from __future__ import annotations

from .prompt import PROMPT_MAX_CHARS, cards_prompt

__all__ = ["register"]


def register(ctx) -> None:
    """Contribute the card grammar to the system prompt of every new session."""
    ctx.register_system_prompt_section(
        "aero.cards",
        cards_prompt(),
        position="after_memory",
        max_chars=PROMPT_MAX_CHARS,
    )

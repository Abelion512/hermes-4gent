"""The Aero card prompt: the one block a model reads before it answers.

The renderer is useless if the model never writes a directive, and a skill only
helps once something calls ``skill_view``. This block is generated from the card
catalog the renderer itself obeys (``cards.json``, which mirrors
``apps/desktop/src/plugins/aero/directive-contract.json``), so the prompt and the
renderer cannot drift: a kind that is not in the catalog is never advertised, and
every example is a directive the app draws.

It is written to be small. The block is frozen into each new session prompt, so
every character is paid once per conversation and again on every cached turn; the
budget below is a hard ceiling the tests enforce, and the shape is one line of
kinds plus one minimal example each rather than a paragraph per kind.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

CARDS_FILE = Path(__file__).with_name("cards.json")

#: The section's ceiling. One line per kind plus one example each lands near 1.9k;
#: a change that pushes past this is a change that costs every conversation.
PROMPT_MAX_CHARS = 2_900


@lru_cache(maxsize=1)
def catalog() -> dict[str, Any]:
    """The card catalog as shipped, read once."""
    return json.loads(CARDS_FILE.read_text(encoding="utf-8-sig"))


def _kinds_line(cards: list[dict[str, Any]]) -> str:
    """`wizard(title, steps 2-8) | choice(title, options 2-6) | ...` — the shape of each kind."""
    return " | ".join(f"{card['kind']}({', '.join(card['attrs'])})" for card in cards)


def cards_prompt(cards: list[dict[str, Any]] | None = None) -> str:
    """The prompt block: when to draw, the grammar in one line, one example per kind."""
    entries = cards if cards is not None else catalog()["kinds"]
    directive = catalog()["directive"]

    # An empty catalog is an empty block, not a heading with nothing under it: a
    # section that advertises no kind is a section that only spends context.
    if not entries:
        return ""

    lines = [
        f"## Kartu Aero ({directive})",
        "",
        "Grammar-nya ada di blok ini. Jangan memanggil skill_view untuk mencari cara menulis kartu.",
        "",
        f"Kalau jawabanmu memuat langkah, daftar, tabel, perbandingan, atau angka yang cocok jadi "
        f"kartu, tulis satu direktif `::{directive}{{...}}` di barisnya sendiri, dengan baris kosong "
        "sebelum dan sesudahnya, langsung di jawaban. Jangan membuat file HTML dan jangan memakai "
        "desktop_preview untuk ini. Kalau datanya tidak ada, tulis prosa biasa: jangan mengarang isi kartu.",
        "",
        "Bentuk: " + _kinds_line(entries),
        "",
        "Contoh (satu per jenis):",
        *[card["example"] for card in entries],
    ]

    return "\n".join(lines) + "\n"


def prompt_size() -> int:
    """Characters the section adds to every new session prompt."""
    return len(cards_prompt())

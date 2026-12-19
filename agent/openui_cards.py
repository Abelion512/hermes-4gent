"""OpenUI's card grammar: what the chat surfaces can draw, and how a model asks for it.

OpenUI is core chat UI, not a feature of any plugin: the transcript parses a
``::ui{...}`` directive out of a paragraph, and a renderer claims the name. This
module owns the other half — the grammar a model needs so it writes one — and it
lives in core so the capability exists with every plugin disabled.

The catalog is data (``agent/data/openui-cards.json``) and the prompt is generated
from it, so the grammar cannot drift from the kinds the renderer knows: a kind that
is not in the file is never advertised, and every example is a directive the
renderer draws.

The block is small on purpose. It is part of the reply hint, built once per
conversation and paid again on every turn as part of the cached prefix, so the
budget below is a ceiling the tests enforce and the shape is one line of kinds plus
one minimal example each.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

CATALOG_FILE = Path(__file__).with_name("openui-cards.json")

#: Ceiling for the generated block. One line per kind plus one example each lands
#: near 2.5k; a change past this costs every conversation, so it fails a test.
PROMPT_MAX_CHARS = 2_900

#: Section ids that mean a plugin already speaks *this* protocol. Only then does the
#: core block step aside. A plugin with its own card language (Aero's ``aero.cards``)
#: is a separate feature: it must never switch OpenUI off, so its id is not here.
PLUGIN_SECTION_IDS = ("openui.cards",)


@lru_cache(maxsize=1)
def catalog() -> dict[str, Any]:
    """The catalog as shipped, read once. An unreadable file is an empty catalog."""
    try:
        return json.loads(CATALOG_FILE.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {
            "version": 1,
            "directive": "ui",
            "placement": "alone-on-its-own-line",
            "kinds": [],
        }


def _kinds_line(cards: list[dict[str, Any]]) -> str:
    """``wizard(title, steps) | choice(title, options) | ...`` — the shape of each kind."""
    return " | ".join(f"{card['kind']}({', '.join(card['attrs'])})" for card in cards)


def cards_prompt(cards: list[dict[str, Any]] | None = None) -> str:
    """The grammar block, or an empty string when there is nothing to advertise."""
    entries = cards if cards is not None else catalog().get("kinds") or []
    directive = catalog().get("directive") or "ui"

    if not entries:
        return ""

    lines = [
        f"## OpenUI cards ({directive})",
        "",
        "Blok ini satu-satunya cara menulis kartu; jangan memanggil skill_view untuk ini.",
        "",
        f"Tulis satu direktif `::{directive}{{...}}` di barisnya sendiri (baris kosong sebelum dan "
        "sesudahnya) kalau jawabanmu memang berisi data atau pilihan. Jangan membuat file HTML atau "
        "membuka preview untuk ini.",
        "",
        "Pakai kartu hanya untuk data atau pilihan. Satu angka, satu kalimat, atau \"saya tidak "
        "tahu\": tulis prosa, jangan bikin kartu, dan jangan mengarang isi.",
        "",
        "`status` hanya untuk keadaan yang bisa siap/gagal/menunggu. Daftar syarat atau sebab pakai "
        "`table` dua kolom.",
        "",
        "`title` hanya kalau menambah informasi: tidak mengulang isi, tidak menyebut jumlah yang "
        "beda dari barisnya (`Tiga toko` untuk dua baris: salah).",
        "",
        "`compare` wajib `leftTitle`/`rightTitle`: nama pilihannya (merek dan model, nama tempat), "
        "bukan posisi atau nama baris pertama. Tanpa nama jelas, kosongkan.",
        "",
        "Bentuk: " + _kinds_line(entries),
        "",
        "Contoh (satu per jenis):",
        *[card["example"] for card in entries],
    ]

    return "\n".join(lines) + "\n"


def prompt_size() -> int:
    """Characters the block adds to a conversation's prompt."""
    return len(cards_prompt())


def prompt_suffix(plugin_section_ids: Any = ()) -> str:
    """The block to append to a chat's reply hint, or ``""`` when it must not appear.

    Two reasons to stay quiet: no catalog to advertise, or a plugin already
    registered the same grammar for this session (``plugin_section_ids``), in which
    case adding it again would only spend context on a duplicate.
    """
    if any(section in PLUGIN_SECTION_IDS for section in plugin_section_ids or ()):
        return ""

    block = cards_prompt()

    return f"\n\n{block}" if block else ""

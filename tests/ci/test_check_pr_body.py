"""scripts/ci/check_pr_body.py: a body either fills the template or the check names what is missing."""

from __future__ import annotations

import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts" / "ci"))

import check_pr_body as cpb

TEMPLATE = """**Singkatnya:** apa yang berubah, untuk siapa.

| Bagian | base | PR ini |
|---|---|---|
| ... | ... | ... |

## Yang berubah
...

## Tangkapan layar
...

## Tes
...

## Keputusan
...

## Yang tidak tercakup
...

## Kredit dan kerja terkait
...

## Infografis
...
"""

PICTURE = ("![infografis](https://github.com/user-attachments/assets/"
           "00000000-0000-0000-0000-000000000000)")

BODY = f"""**Singkatnya:** satu menu untuk dua jalur, tanpa perubahan perilaku lain.

| Bagian | base | PR ini |
|---|---|---|
| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |

## Yang berubah
- `assistant-message.tsx`: menu disatukan.

## Tangkapan layar
tidak ada

## Tes
- `read-aloud-progress-notes.test.tsx`: state playback.

## Keputusan
- Stop tetap di strip composer.

## Yang tidak tercakup
- HUD tidak dijalankan manual.

## Infografis
{PICTURE}
"""


def test_a_full_reference_body_passes_without_the_optional_credit_section() -> None:
    """The reference shape leaves credit out when there is nothing to credit."""
    assert cpb.check(BODY, TEMPLATE) == []


def test_the_credit_section_is_checked_when_it_is_there() -> None:
    body = BODY.replace("## Yang tidak tercakup", "## Kredit dan kerja terkait\ntidak dibuat\n\n## Yang tidak tercakup")
    assert "empty section: Kredit dan kerja terkait" in cpb.check(body, TEMPLATE)


def test_a_missing_section_is_named() -> None:
    body = BODY.replace("## Tes\n- `read-aloud-progress-notes.test.tsx`: state playback.\n", "")
    assert "missing section: Tes" in cpb.check(body, TEMPLATE)


def test_an_empty_section_is_named() -> None:
    body = BODY.replace("- HUD tidak dijalankan manual.", "tidak dibuat")
    assert "empty section: Yang tidak tercakup" in cpb.check(body, TEMPLATE)


def test_sections_out_of_the_template_order_are_refused() -> None:
    swapped = BODY.replace(
        "## Yang berubah\n- `assistant-message.tsx`: menu disatukan.\n\n## Tangkapan layar\ntidak ada\n",
        "## Tangkapan layar\ntidak ada\n\n## Yang berubah\n- `assistant-message.tsx`: menu disatukan.\n",
    )
    assert any(p.startswith("sections are out of the template's order") for p in cpb.check(swapped, TEMPLATE))


def test_a_table_with_a_header_and_no_row_is_refused() -> None:
    body = BODY.replace("| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |\n", "")
    assert any("a header and no row" in p for p in cpb.check(body, TEMPLATE))


def test_a_table_of_placeholders_is_refused() -> None:
    body = BODY.replace("| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |",
                        "| — | — | — |")
    assert any("only placeholders" in p for p in cpb.check(body, TEMPLATE))


def test_an_infographic_without_a_picture_is_refused() -> None:
    body = BODY.replace(PICTURE, "tidak dibuat")
    assert any("carries no picture" in p for p in cpb.check(body, TEMPLATE))

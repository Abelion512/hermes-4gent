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

## Sebab
...

## Tangkapan layar
...

## Tes
...

## Keputusan
...

## Yang tidak tercakup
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

## Tes
- `read-aloud-progress-notes.test.tsx`: state playback.

## Keputusan
- Stop tetap di strip composer.

## Infografis
{PICTURE}
"""


def test_a_body_that_carries_only_the_two_required_sections_passes() -> None:
    """Every reference pull request has the lead and the picture; the rest scales to the change."""
    assert cpb.check(BODY, TEMPLATE) == []


def test_a_body_without_the_lead_is_refused() -> None:
    body = BODY.replace("**Singkatnya:** satu menu untuk dua jalur, tanpa perubahan perilaku lain.\n\n", "")
    assert "missing section: Singkatnya" in cpb.check(body, TEMPLATE)


def test_a_section_that_is_there_but_empty_is_refused() -> None:
    body = BODY.replace("- Stop tetap di strip composer.", "tidak dibuat")
    assert "empty section: Keputusan" in cpb.check(body, TEMPLATE)


def test_a_body_that_does_not_end_with_the_infographic_is_refused() -> None:
    moved = BODY.replace(
        f"\n## Infografis\n{PICTURE}\n",
        "\n",
    ).replace("**Singkatnya:**", f"## Infografis\n{PICTURE}\n\n**Singkatnya:**", 1)
    assert any("has to end with Infografis" in p for p in cpb.check(moved, TEMPLATE))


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

def test_a_table_that_keeps_the_template_example_row_is_refused() -> None:
    """The example row is the template's illustration; left in place it says nothing about the change."""
    body = BODY.replace("| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |",
                        "| ... | ... | ... |")
    assert any("keeps the template's example row" in p for p in cpb.check(body, TEMPLATE))

def test_a_test_only_change_does_not_owe_a_picture() -> None:
    """A test, a script or a doc has nothing to show: the picture would be a box with a sentence."""
    body = BODY.replace(f"\n## Infografis\n{PICTURE}\n", "\n")
    assert cpb.check(body, TEMPLATE, ["apps/desktop/src/lib/find-text-match.test.ts"]) == []


def test_a_ui_change_owes_a_picture() -> None:
    body = BODY.replace(f"\n## Infografis\n{PICTURE}\n", "\n")
    for changed in ("apps/desktop/src/components/assistant-ui/thread/assistant-message.tsx",
                    "apps/desktop/src/styles.css"):
        assert "missing section: Infografis" in cpb.check(body, TEMPLATE, [changed])


def test_without_a_file_list_every_body_owes_a_picture() -> None:
    body = BODY.replace(f"\n## Infografis\n{PICTURE}\n", "\n")
    assert "missing section: Infografis" in cpb.check(body, TEMPLATE)


def test_a_picture_section_that_is_present_still_has_to_carry_one() -> None:
    """Optional does not mean empty: a section that is there says something or it is not there."""
    body = BODY.replace(PICTURE, "tidak ada")
    assert any("carries no picture" in p for p in cpb.check(body, TEMPLATE,
                                                            ["apps/desktop/src/lib/x.test.ts"]))


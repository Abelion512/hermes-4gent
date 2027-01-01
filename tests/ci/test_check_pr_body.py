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

HEAD = "9d37d005d3d088c5e9051b34486332b332c08f1a"


HEAD = "9d37d005d3d088c5e9051b34486332b332c08f1a"
HEAD_LINE = "digambar untuk head `9d37d005`"


def _with_head_line(body: str, line: str = HEAD_LINE) -> str:
    return body.replace("## Infografis\n", f"## Infografis\n\n{line}\n", 1)


def test_a_body_that_says_which_head_the_picture_is_for_passes() -> None:
    assert cpb.check(_with_head_line(BODY), TEMPLATE, HEAD) == []


def test_a_body_that_says_another_commit_is_refused() -> None:
    """The picture is evidence for one commit: a body that names another one shows the wrong image."""
    body = _with_head_line(BODY, "digambar untuk head `98fa5f3c`")
    problems = cpb.check(body, TEMPLATE, HEAD)
    assert any("drawn for 98fa5f3c, not this head (9d37d005)" in p for p in problems), problems


def test_a_body_that_does_not_say_which_head_is_refused() -> None:
    problems = cpb.check(BODY, TEMPLATE, HEAD)
    assert any("does not say which commit the picture was drawn for" in p for p in problems), problems


def test_the_head_check_is_off_when_no_head_is_given() -> None:
    """A local run without --head-sha still checks the rest; CI always passes the head."""
    assert cpb.check(BODY, TEMPLATE) == []


def test_an_attachment_url_is_not_read_as_a_commit_id() -> None:
    body = _with_head_line(BODY)
    assert cpb.dead_image_problems(body) == []
    assert cpb.check(body, TEMPLATE, HEAD) == []

def test_a_changed_files_list_saved_with_a_byte_order_mark_is_read_whole(tmp_path) -> None:
    """An editor that writes a BOM must not turn the first path into a different one."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    body = _with_head_line(BODY).replace("| `assistant-message.tsx` |", f"| `{path}` |")
    (tmp_path / "body.md").write_text(body, encoding="utf-8")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    (tmp_path / "changed.txt").write_text(f"\ufeff{path}\nscripts/ci/check_pr_body.py\n",
                                          encoding="utf-8")
    assert cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--changed-files", str(tmp_path / "changed.txt"),
                     "--head-sha", HEAD]) == 0

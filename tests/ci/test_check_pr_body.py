"""scripts/ci/check_pr_body.py: a body either fills the template or the check names what is missing."""

from __future__ import annotations

import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts" / "ci"))

import check_pr_body as cpb

TEMPLATE = """**In plain words:** apa yang berubah, untuk siapa.

## Cause
...

## What changed
...

## Before and after

| Bagian | base | this PR |
|---|---|---|
| ... | ... | ... |

| base | this PR |
|---|---|
| ... | ... |

## Evidence / live repro
...

## Screenshots
...

## Tests
...

## Decision
...

## Review
...

## Credit
...

## Not covered
...

## How it works
...

## Related
...

## Infographic
...

## Legacy sections (jangan dipakai)

- **Summary** — tidak dipakai lagi.
- **Checklist** — tidak dipakai lagi.
"""

PICTURE = ("![infografis](https://github.com/user-attachments/assets/"
           "00000000-0000-0000-0000-000000000000)")

BODY = f"""**In plain words:** satu menu untuk dua jalur, tanpa perubahan perilaku lain.

## What changed

- `assistant-message.tsx`: menu disatukan.

## Before and after

| Bagian | base | this PR |
|---|---|---|
| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |

## Tests

- `read-aloud-progress-notes.test.tsx`: state playback.

## Decision

- Stop tetap di strip composer.

## Infographic

{PICTURE}
"""

# The order the reference pull requests keep, and the two sections every body carries.
REFERENCE_ORDER = ["In plain words", "Fixes #N / Part of #N", "Cause", "What changed",
                   "Before and after", "Evidence / live repro", "Screenshots", "Tests", "Decision",
                   "Review", "Credit", "Not covered", "How it works", "Related", "Infographic"]


def test_a_body_that_carries_only_the_two_required_sections_passes() -> None:
    """Every reference pull request has the lead and the picture; the rest scales to the change."""
    assert cpb.check(BODY, TEMPLATE) == []


def test_a_body_of_only_the_lead_and_the_picture_passes() -> None:
    """A three-line change owes nothing more than the lead and the picture."""
    body = f"**In plain words:** satu baris saja.\n\n## Infographic\n\n{PICTURE}\n"
    assert cpb.check(body, TEMPLATE) == []


def test_a_legacy_heading_in_a_body_is_ignored() -> None:
    """The legacy block is a note to the author: a body that repeats it is neither filled nor refused."""
    body = BODY.replace("\n## Infographic", "\n## Legacy sections (jangan dipakai)\n\n- Summary\n\n## Infographic", 1)
    assert cpb.check(body, TEMPLATE) == []


def test_a_body_written_against_the_old_template_still_passes() -> None:
    """The gate does not demand the new names: an open pull request keeps its own sections."""
    body = f"""**Singkatnya:** satu menu untuk dua jalur.

## Yang berubah

- `assistant-message.tsx`: menu disatukan.

## Tes

- `read-aloud-progress-notes.test.tsx`: state playback.

## Infografis

{PICTURE}
"""
    assert cpb.check(body, TEMPLATE) == []


def test_an_empty_body_is_refused() -> None:
    assert any("body is empty" in p for p in cpb.check("", TEMPLATE))


def test_a_section_that_is_there_but_empty_is_refused() -> None:
    body = BODY.replace("- Stop tetap di strip composer.", "tidak dibuat")
    assert "empty section: Decision" in cpb.check(body, TEMPLATE)


def test_a_body_whose_lead_is_not_first_is_refused() -> None:
    moved = BODY.replace("**In plain words:** satu menu untuk dua jalur, tanpa perubahan perilaku lain.\n\n", "")
    moved = moved.replace("## Infographic", "## Infographic", 1)
    moved = moved.replace("\n## What changed", "\n## What changed", 1)
    moved = moved.rstrip() + "\n\n**In plain words:** satu menu untuk dua jalur.\n"
    assert any("out of order" in p for p in cpb.check(moved, TEMPLATE)), cpb.check(moved, TEMPLATE)


def test_a_body_that_swaps_two_sections_is_refused() -> None:
    """The order is the template's, not the author's: Tests before Cause is not the reference shape."""
    body = BODY.replace(
        "## Tests\n\n- `read-aloud-progress-notes.test.tsx`: state playback.\n",
        "",
    ).replace(
        "## What changed",
        "## Tests\n\n- `read-aloud-progress-notes.test.tsx`: state playback.\n\n## What changed",
        1,
    )
    assert any("section Tests is out of order" in p for p in cpb.check(body, TEMPLATE))


def test_the_template_lists_the_reference_sections_in_order() -> None:
    """The gate reads the template: a template that drifts from the reference order fails here."""
    template = (REPO / ".github" / "PULL_REQUEST_TEMPLATE.md").read_text(encoding="utf-8")
    assert cpb.template_sections(template) == REFERENCE_ORDER
    assert cpb.REQUIRED_SECTIONS == {REFERENCE_ORDER[-1]}


def test_the_template_keeps_the_legacy_block_out_of_the_catalogue() -> None:
    """Summary and Checklist are named for old pull requests; they are not sections a body may use."""
    template = (REPO / ".github" / "PULL_REQUEST_TEMPLATE.md").read_text(encoding="utf-8")
    assert "## Legacy sections" in template
    assert "Summary" not in cpb.template_sections(template)
    assert "Checklist" not in cpb.template_sections(template)


PORTRAIT = """
| base | PR ini |
|---|---|
| potret keadaan sebelum | potret keadaan sesudah |
"""


def test_an_empty_portrait_table_is_not_refused() -> None:
    """The portraits are optional: a body that leaves the two columns empty is still a full body."""
    body = BODY.replace("\n## Tests", PORTRAIT + "\n## Tests", 1)
    assert cpb.check(body, TEMPLATE) == []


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
HEAD_LINE = "digambar untuk head `9d37d005`"


def _with_head_line(body: str, line: str = HEAD_LINE) -> str:
    return body.replace("## Infographic\n", f"## Infographic\n\n{line}\n", 1)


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

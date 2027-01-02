"""scripts/ci/check_pr_body.py: a body either fills the template or the check names what is missing."""

from __future__ import annotations

import http.client
import sys
import time
import urllib.error
from pathlib import Path

import pytest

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


def _body_naming(path: str) -> str:
    """The sample body with its Before-and-after row naming ``path``."""
    body = _with_head_line(BODY).replace(
        "| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |",
        f"| `{path}` | dua `ActionsMenu` | satu `moreMenu` |",
    )
    assert path in body, "the table row was not replaced, so the path is not under test"
    return body


def test_an_attachment_url_is_not_read_as_a_commit_id() -> None:
    body = _with_head_line(BODY)
    assert cpb.dead_image_problems(body) == []
    assert cpb.check(body, TEMPLATE, HEAD) == []


def test_a_changed_files_list_saved_with_a_byte_order_mark_is_read_whole(tmp_path) -> None:
    """An editor that writes a BOM must not turn the first path into a different one."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    body = _body_naming(path)
    (tmp_path / "body.md").write_text(body, encoding="utf-8")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    (tmp_path / "changed.txt").write_text(f"\ufeff{path}\nscripts/ci/check_pr_body.py\n",
                                          encoding="utf-8")
    assert cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--changed-files", str(tmp_path / "changed.txt"),
                     "--head-sha", HEAD]) == 0


def test_a_body_that_names_a_file_outside_the_changed_list_is_refused(tmp_path) -> None:
    """The list is compared, not ignored: a path this pull request does not change is caught."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    body = _body_naming(path)
    (tmp_path / "body.md").write_text(body, encoding="utf-8")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    (tmp_path / "changed.txt").write_text("scripts/ci/check_pr_body.py\n", encoding="utf-8")
    assert cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--changed-files", str(tmp_path / "changed.txt"),
                     "--head-sha", HEAD]) != 0


def test_a_changed_files_list_saved_as_utf16_is_read_whole(tmp_path) -> None:
    """PowerShell writes UTF-16 with a BOM; the first path must still read as that path."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    body = _body_naming(path)
    (tmp_path / "body.md").write_text(body, encoding="utf-8")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    (tmp_path / "changed.txt").write_bytes(
        f"{path}\r\nscripts/ci/check_pr_body.py\r\n".encode("utf-16"))
    assert cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--changed-files", str(tmp_path / "changed.txt"),
                     "--head-sha", HEAD]) == 0


def test_a_body_and_template_saved_with_a_byte_order_mark_are_read_whole(tmp_path) -> None:
    """A BOM at the start of any input file is a marker, not part of the first heading or path."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    (tmp_path / "body.md").write_text(_body_naming(path), encoding="utf-8-sig")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8-sig")
    (tmp_path / "changed.txt").write_text(f"{path}\nscripts/ci/check_pr_body.py\n",
                                          encoding="utf-8-sig")
    assert cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--changed-files", str(tmp_path / "changed.txt"),
                     "--head-sha", HEAD]) == 0


def test_a_changed_files_list_in_windows_line_endings_and_dot_slash_is_read_whole(tmp_path) -> None:
    """CRLF and a leading ./ name the same file; the comparison normalises both."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    body = _body_naming(path)
    (tmp_path / "body.md").write_text(body, encoding="utf-8")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    (tmp_path / "changed.txt").write_text(
        f"./{path}\r\n\r\nscripts/ci/check_pr_body.py\r\n", encoding="utf-8")
    assert cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--changed-files", str(tmp_path / "changed.txt"),
                     "--head-sha", HEAD]) == 0


def test_a_changed_files_list_with_windows_separators_is_read_whole(tmp_path) -> None:
    """A list produced on Windows uses backslashes; the repository path uses slashes."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    body = _body_naming(path)
    (tmp_path / "body.md").write_text(body, encoding="utf-8")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    windows_path = path.replace("/", "\\")
    (tmp_path / "changed.txt").write_text(f"{windows_path}\n", encoding="utf-8")
    assert cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--changed-files", str(tmp_path / "changed.txt"),
                     "--head-sha", HEAD]) == 0


def test_a_missing_changed_files_file_is_reported_and_exits_one(tmp_path, capsys) -> None:
    """A bad path names itself in the error output instead of ending in a traceback."""
    (tmp_path / "body.md").write_text(_with_head_line(BODY), encoding="utf-8")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    missing = tmp_path / "missing.txt"
    code = cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--changed-files", str(missing), "--head-sha", HEAD])
    printed = capsys.readouterr().out
    assert code == 1
    assert "--changed-files" in printed and "cannot read" in printed


def test_a_missing_body_file_is_reported_and_exits_one(tmp_path, capsys) -> None:
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    code = cpb.main(["--body-file", str(tmp_path / "missing.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--head-sha", HEAD])
    printed = capsys.readouterr().out
    assert code == 1
    assert "--body-file" in printed and "cannot read" in printed


def test_a_missing_template_file_is_reported_and_exits_one(tmp_path, capsys) -> None:
    (tmp_path / "body.md").write_text(_with_head_line(BODY), encoding="utf-8")
    code = cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "missing-template.md"),
                     "--head-sha", HEAD])
    printed = capsys.readouterr().out
    assert code == 1
    assert "--template" in printed and "cannot read" in printed


def test_a_body_with_an_invalid_utf8_byte_is_still_checked(tmp_path) -> None:
    """One damaged byte in a body is a character to read past, not the end of the check."""
    body = _with_head_line(BODY)
    (tmp_path / "body.md").write_bytes(body.encode("utf-8") + b"\xff\n")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    assert cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--head-sha", HEAD]) == 0


def test_a_changed_files_list_with_a_damaged_byte_is_refused_not_a_crash(tmp_path, capsys) -> None:
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    (tmp_path / "body.md").write_text(_body_naming(path), encoding="utf-8")
    (tmp_path / "template.md").write_text(TEMPLATE, encoding="utf-8")
    (tmp_path / "changed.txt").write_bytes(path.encode("utf-8") + b"\xff\n")
    code = cpb.main(["--body-file", str(tmp_path / "body.md"),
                     "--template", str(tmp_path / "template.md"),
                     "--changed-files", str(tmp_path / "changed.txt"),
                     "--head-sha", HEAD])
    printed = capsys.readouterr().out
    assert code == 1
    assert "does not change" in printed


def test_a_body_that_repeats_a_section_heading_is_refused() -> None:
    """Two headings with one name give a section two answers; name the duplicate."""
    body = BODY.replace(
        "## Decision\n\n- Stop tetap di strip composer.\n",
        "## Decision\n\n- Stop tetap di strip composer.\n\n"
        "## Decision\n\n- Satu lagi keputusan.\n",
    )
    problems = cpb.check(body, TEMPLATE)
    assert "duplicate section: Decision" in problems, problems


def test_a_fenced_code_sample_is_not_read_as_a_section_or_a_table() -> None:
    """Markdown inside a code fence is an example, not a body section naming a changed file."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    sample = (
        "## What changed\n\n"
        "```markdown\n"
        "## Sample output\n"
        "| file | base | PR |\n"
        "|---|---|---|\n"
        "| `ghost.tsx` | a | b |\n"
        "```\n"
    )
    body = _with_head_line(BODY).replace("## What changed\n", sample, 1)
    changed = [path, "scripts/ci/check_pr_body.py"]
    assert cpb.check(body, TEMPLATE, HEAD, changed) == []


def test_a_picture_inside_a_code_fence_is_not_a_picture() -> None:
    """A fenced image link renders as code, not as the poster the reader must see."""
    body = BODY.replace(PICTURE, f"```markdown\n{PICTURE}\n```")
    problems = cpb.check(body, TEMPLATE)
    assert any("carries no picture" in problem for problem in problems), problems


def test_an_unclosed_code_fence_does_not_hide_a_missing_section() -> None:
    """An unclosed fence swallows the rest of the body, including the required picture."""
    body = BODY.replace("## What changed\n", "## What changed\n\n```\n", 1)
    problems = cpb.check(body, TEMPLATE)
    assert "missing section: Infographic" in problems, problems


def test_version_numbers_and_abbreviations_in_a_table_are_not_paths() -> None:
    """A release number or e.g is prose in a table cell, not a file this PR must change."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    row = "| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |"
    body = _with_head_line(BODY).replace(
        row + "\n",
        row + "\n" + "| v1.2.3 | e.g. tetap | i.e. sama |\n",
    )
    assert cpb.check(body, TEMPLATE, HEAD, [path, "scripts/ci/check_pr_body.py"]) == []


def test_a_url_in_a_table_is_not_read_as_a_changed_path() -> None:
    """A link's host has a dot in it; that does not make the host a changed file."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    row = "| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |"
    body = _with_head_line(BODY).replace(
        row + "\n",
        row + "\n| lihat | https://github.com/Abelion512/hermes-4gent/pull/113 | tetap |\n",
    )
    assert cpb.check(body, TEMPLATE, HEAD, [path]) == []


def test_a_huge_table_cell_is_not_read_with_quadratic_backtracking() -> None:
    """A long cell without a dot used to make the path regex retry at every character."""
    path = "apps/desktop/src/components/assistant-ui/assistant-message.tsx"
    row = "| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |"
    body = _with_head_line(BODY).replace(
        row + "\n",
        row + "\n| " + "a" * 20_000 + " | catatan | tetap |\n",
    )
    started = time.monotonic()
    problems = cpb.check(body, TEMPLATE, HEAD, [path])
    elapsed = time.monotonic() - started
    assert problems == []
    assert elapsed < 2.0, f"a 20,000-character table cell took {elapsed:.1f}s"


def test_many_changed_paths_and_table_rows_are_compared_quickly() -> None:
    """Comparing 2,000 changed paths with 1,000 table rows must stay near-linear."""
    paths = [f"apps/desktop/src/components/file-{index}.tsx" for index in range(2000)]
    rows = "\n".join(
        f"| `apps/desktop/src/components/file-{index}.tsx` | lama | baru |"
        for index in range(1000)
    )
    body = _with_head_line(BODY).replace(
        "| `assistant-message.tsx` | dua `ActionsMenu` | satu `moreMenu` |", rows)
    started = time.monotonic()
    problems = cpb.check(body, TEMPLATE, HEAD, paths)
    elapsed = time.monotonic() - started
    assert problems == []
    assert elapsed < 2.0, f"2,000 paths against 1,000 rows took {elapsed:.1f}s"


def test_a_repeated_image_url_is_asked_once(monkeypatch) -> None:
    """Twenty-five copies of one dead link make one request and one problem, not 25."""
    calls: list[str] = []

    def fake_urlopen(request, timeout=0):
        calls.append(request.full_url)
        raise urllib.error.HTTPError(request.full_url, 404, "Not Found", None, None)

    monkeypatch.setattr(cpb.urllib.request, "urlopen", fake_urlopen)
    image = "![poster](https://example.com/gone.png)"
    problems = cpb.dead_image_problems("\n".join([image] * 25))
    assert len(calls) == 1
    assert len(problems) == 1
    assert "answers 404" in problems[0]


@pytest.mark.parametrize("error", [
    ValueError("bad port"),
    http.client.BadStatusLine("not http"),
    urllib.error.URLError("offline"),
])
def test_an_unrequestable_image_url_is_not_reported_dead(monkeypatch, error) -> None:
    """A URL the checker cannot request proves nothing about whether the picture is there."""
    def boom(request, timeout=0):
        raise error

    monkeypatch.setattr(cpb.urllib.request, "urlopen", boom)
    assert cpb.dead_image_problems("![poster](https://example.com/pic.png)") == []


def test_a_url_that_only_mentions_user_attachments_is_not_a_picture() -> None:
    """The attachment shape belongs to GitHub's host, not to any URL that spells its name."""
    body = BODY.replace(
        PICTURE,
        "![palsu](https://example.com/github.com/user-attachments/assets/abc)",
    )
    problems = cpb.check(body, TEMPLATE)
    assert any("carries no picture" in problem for problem in problems), problems


def test_a_body_written_with_windows_line_endings_passes() -> None:
    body = _with_head_line(BODY).replace("\n", "\r\n")
    assert cpb.check(body, TEMPLATE, HEAD) == []


def test_order_problems_does_not_crash_on_an_unexpected_section() -> None:
    """Called directly with a section the template does not know, it names the order problem."""
    problems = cpb.order_problems(["Infographic", "Extra"], ["In plain words", "Infographic"])
    assert any("out of order" in problem for problem in problems), problems

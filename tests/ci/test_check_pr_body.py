"""scripts/ci/check_pr_body.py: a body either fills the template or the check names what is missing."""

from __future__ import annotations

import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts" / "ci"))

import check_pr_body as cpb

TEMPLATE = """**Singkatnya:** apa yang berubah, untuk siapa.

## Yang berubah
...

## Sebelum dan sesudah
...

## Kredit dan kerja terkait
...

## Yang tidak tercakup
...

## Tes
...

## Infografis
...
"""

PICTURE = ("![infografis](https://github.com/user-attachments/assets/"
           "00000000-0000-0000-0000-000000000000)")

BODY = f"""**Singkatnya:** satu berkas CI, tanpa perubahan perilaku.

## Yang berubah
- `scripts/ci/check_pr_body.py` baru

## Sebelum dan sesudah
tabel keadaan

## Kredit dan kerja terkait
tidak ada

## Yang tidak tercakup
tidak menyentuh UI

## Tes
`python tests/ci/test_check_pr_body.py`: 5 lulus, 0 gagal

## Infografis
{PICTURE}
"""


def test_a_full_body_passes_and_tidak_ada_is_allowed() -> None:
    """The template tells the author to write `tidak ada`, so the check must not refuse it."""
    assert cpb.check(BODY, TEMPLATE) == []


def test_a_missing_section_is_named() -> None:
    body = BODY.replace("## Tes\n`python tests/ci/test_check_pr_body.py`: 5 lulus, 0 gagal\n", "")
    problems = cpb.check(body, TEMPLATE)
    assert "missing section: Tes" in problems, problems


def test_an_empty_section_is_named() -> None:
    body = BODY.replace("tidak menyentuh UI", "tidak dibuat")
    problems = cpb.check(body, TEMPLATE)
    assert "empty section: Yang tidak tercakup" in problems, problems


def test_sections_out_of_the_template_order_are_refused() -> None:
    """Swapping two sections keeps every one of them present, so only the order can catch it."""
    swapped = BODY.replace(
        "## Yang berubah\n- `scripts/ci/check_pr_body.py` baru\n\n## Sebelum dan sesudah\ntabel keadaan\n",
        "## Sebelum dan sesudah\ntabel keadaan\n\n## Yang berubah\n- `scripts/ci/check_pr_body.py` baru\n",
    )
    problems = cpb.check(swapped, TEMPLATE)
    assert any(problem.startswith("sections are out of the template's order") for problem in problems), problems


def test_an_infographic_without_a_picture_is_refused() -> None:
    body = BODY.replace(PICTURE, "tidak dibuat")
    problems = cpb.check(body, TEMPLATE)
    assert any("carries no picture" in problem for problem in problems), problems

"""The PR-body infographic: the fact files it refuses, and the picture it draws.

``scripts/ci/pr_infographic.py`` renders the one image every PR body carries
(``docs/engineering/pr-body-standard.md``). A plausible-looking image built from a missing verdict or
an unreadable line is worse than no image, because the reader merges on the picture alone.
"""

from __future__ import annotations

import json

import pytest

from scripts.ci.pr_infographic import SCHEMA, main, render


def facts(**overrides: object) -> dict:
    """The example fact file, with one field replaced."""
    complete = json.loads(json.dumps(SCHEMA))
    complete.update(overrides)
    return complete


def test_the_example_facts_render_an_image_a_phone_can_read() -> None:
    image = render(facts())

    assert image.width == 1200
    assert image.height > image.width * 0.8


def test_a_missing_verdict_is_refused() -> None:
    with pytest.raises(SystemExit):
        render({key: value for key, value in facts().items() if key != "verdict"})


def test_a_verdict_outside_the_three_shapes_is_refused() -> None:
    with pytest.raises(SystemExit):
        render(facts(verdict="MUNGKIN"))


def test_a_line_too_long_to_read_on_a_phone_is_refused() -> None:
    with pytest.raises(SystemExit):
        render(facts(changed=["kata " * 120]))


def test_a_missing_section_is_refused() -> None:
    with pytest.raises(SystemExit):
        render({key: value for key, value in facts().items() if key != "risk"})


def test_more_evidence_makes_a_taller_image(tmp_path) -> None:
    one = render(facts(evidence=["Python tests 12/12 lulus"]))
    four = render(facts(evidence=["Python tests 12/12 lulus", "Python lints lulus",
                                  "Repository guards lulus", "JS & TS checks lulus"]))

    assert four.height > one.height


def test_the_command_writes_a_png(tmp_path) -> None:
    source = tmp_path / "facts.json"
    source.write_text(json.dumps(facts()), encoding="utf-8")
    target = tmp_path / "pr-79.png"

    assert main(["--facts", str(source), "--out", str(target)]) == 0
    assert target.read_bytes().startswith(b"\x89PNG\r\n\x1a\n")

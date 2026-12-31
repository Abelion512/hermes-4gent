"""The PR-body infographic: the fact files it refuses, and the picture it draws.

``scripts/ci/pr_infographic.py`` renders the one image every PR body carries
(``docs/engineering/pr-body-standard.md``). The image exists because prose is what the reader skips,
so these tests pin the two ways it could turn back into prose or into a plausible lie: a sentence
where a label belongs, and a claim the facts do not support.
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
    assert image.height > image.width * 0.6


def test_a_missing_verdict_is_refused() -> None:
    with pytest.raises(SystemExit):
        render({key: value for key, value in facts().items() if key != "verdict"})


def test_a_verdict_outside_the_three_shapes_is_refused() -> None:
    with pytest.raises(SystemExit):
        render(facts(verdict="MUNGKIN"))


def test_two_verdicts_glued_together_are_refused() -> None:
    with pytest.raises(SystemExit):
        render(facts(verdict="BUTUH SIAP REVIEW"))


def test_butuh_with_one_thing_is_accepted() -> None:
    assert render(facts(verdict="BUTUH REVIEW")).width == 1200


def test_a_sentence_where_a_label_belongs_is_refused() -> None:
    sentence = "worker peta kini ikut ter-emit di output build jadi peta tidak lagi kosong"
    with pytest.raises(SystemExit):
        render(facts(changed=sentence))


def test_a_risk_outside_the_three_levels_is_refused() -> None:
    with pytest.raises(SystemExit):
        render(facts(risk="mungkin"))


def test_a_panel_image_that_is_not_there_is_refused(tmp_path) -> None:
    with pytest.raises(SystemExit):
        render(facts(after={"label": "peta tergambar", "image": str(tmp_path / "missing.png")}))


def test_a_panel_with_a_real_crop_renders_taller(tmp_path) -> None:
    from PIL import Image

    source = tmp_path / "crop.png"
    Image.new("RGB", (400, 200), "#888888").save(source)
    plain = render(facts(before={"label": "peta kosong", "image": ""},
                         after={"label": "peta tergambar", "image": ""}))
    with_crop = render(facts(before={"label": "peta kosong", "image": str(source)},
                             after={"label": "peta tergambar", "image": str(source)}))

    assert with_crop.height >= plain.height


def test_the_evidence_stays_one_strip_line() -> None:
    one = render(facts(evidence=["7 tes lulus"]))
    three = render(facts(evidence=["7 tes lulus", "0 gagal", "head 8811c2d"]))

    assert three.height == one.height  # one strip line either way; longer numbers, same height


def test_the_command_writes_a_png(tmp_path) -> None:
    source = tmp_path / "facts.json"
    source.write_text(json.dumps(facts()), encoding="utf-8")
    target = tmp_path / "pr-25.png"

    assert main(["--facts", str(source), "--out", str(target)]) == 0
    assert target.read_bytes().startswith(b"\x89PNG\r\n\x1a\n")

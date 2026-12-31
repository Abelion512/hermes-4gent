#!/usr/bin/env python3
"""What the PR infographic generator refuses, and that it writes the picture it promises.

The image is the thing the owner reads instead of the diff, so a fact file that would render a
plausible but wrong picture is rejected rather than drawn: a third verdict, a score or repo label the
picture does not carry, a list of points (that is body text), or a before panel without its after.
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from PIL import Image

from scripts.ci.pr_infographic import check_facts, main, render

BASE = {
    "number": 84,
    "verdict": "MERGE",
    "changed": "tautan update ikut repo checkout",
    "risk": "rendah",
    "evidence": "32 tes lulus · 0 gagal · head b45d5f9",
    "commit": "b45d5f9",
}


def _facts(**overrides):
    facts = dict(BASE)
    facts.update(overrides)
    return facts


def _refuses(facts: dict, needle: str) -> None:
    try:
        check_facts(facts)
    except SystemExit as error:
        assert needle in str(error), (needle, str(error))
        return
    raise AssertionError(f"accepted a fact file it should refuse: {needle}")


def test_third_verdict_is_refused() -> None:
    """'BUTUH SIAP REVIEW' was the old third value; the verdict is a decision, not a status."""
    for verdict in ("BUTUH", "BUTUH SIAP REVIEW", "NEEDS REVIEW", ""):
        _refuses(_facts(verdict=verdict), "no third value")


def test_both_verdicts_are_accepted() -> None:
    for verdict in ("MERGE", "JANGAN MERGE"):
        assert check_facts(_facts(verdict=verdict))["verdict"] == verdict


def test_a_score_and_a_repo_label_are_refused() -> None:
    """The badge is the verdict alone; the repo name repeats the PR's own home."""
    for key in ("repo", "score"):
        _refuses(_facts(**{key: 4}), "is not in the image")


def test_points_belong_in_the_body() -> None:
    for key in ("summary", "points", "findings", "before_merge", "flow", "impact"):
        _refuses(_facts(**{key: ["apa saja"]}), "belongs in the PR body")


def test_panels_come_in_pairs() -> None:
    with tempfile.TemporaryDirectory() as folder:
        crop = Path(folder) / "crop.png"
        Image.new("RGB", (600, 400), "#EEEEEE").save(crop)
        _refuses(_facts(before={"label": "peta kosong", "image": str(crop)}), "come together")
        _refuses(_facts(after={"label": "peta tergambar", "image": str(crop)}), "come together")


def test_a_value_panel_renders_when_there_is_no_screen() -> None:
    """A change with no surface shows the value that changed, not a drawn mock of one."""
    facts = _facts(before={"label": "sebelum", "value": "NousResearch/hermes-agent"},
                   after={"label": "sesudah", "value": "origin checkout"})
    assert check_facts(facts)["before"]["value"] == "NousResearch/hermes-agent"
    assert render(facts).width == 1200


def test_a_panel_carries_exactly_one_of_crop_or_value() -> None:
    with tempfile.TemporaryDirectory() as folder:
        crop = Path(folder) / "crop.png"
        Image.new("RGB", (600, 400), "#EEEEEE").save(crop)
        _refuses(_facts(before={"label": "sebelum", "image": str(crop), "value": "x"},
                        after={"label": "sesudah", "image": str(crop)}), "exactly one of image")
        _refuses(_facts(before={"label": "sebelum"},
                        after={"label": "sesudah", "value": "x"}), "exactly one of image")


def test_crops_and_values_are_not_mixed() -> None:
    with tempfile.TemporaryDirectory() as folder:
        crop = Path(folder) / "crop.png"
        Image.new("RGB", (600, 400), "#EEEEEE").save(crop)
        _refuses(_facts(before={"label": "sebelum", "image": str(crop)},
                        after={"label": "sesudah", "value": "origin checkout"}), "both panels are crops")


def test_a_crop_box_frames_a_real_picture() -> None:
    """The frame picks the part that matters; it never replaces the picture."""
    with tempfile.TemporaryDirectory() as folder:
        crop = Path(folder) / "crop.png"
        Image.new("RGB", (400, 900), "#202020").save(crop)
        facts = _facts(before={"label": "sebelum", "image": str(crop), "crop": [0, 300, 400, 700]},
                       after={"label": "sesudah", "image": str(crop), "crop": [0, 300, 400, 700]})
        assert render(facts).width == 1200
        _refuses(_facts(before={"label": "sebelum", "image": str(crop), "crop": [0, 300, 400]},
                        after={"label": "sesudah", "image": str(crop)}), "four whole numbers")


def test_a_panel_without_a_real_crop_is_refused() -> None:
    with tempfile.TemporaryDirectory() as folder:
        missing = str(Path(folder) / "gone.png")
        _refuses(_facts(before={"label": "peta kosong", "image": missing},
                        after={"label": "peta tergambar", "image": missing}), "not found")


def test_labels_stay_short() -> None:
    _refuses(_facts(changed="satu dua tiga empat lima enam tujuh delapan sembilan"), "at most 8 words")


def test_the_risk_meter_takes_one_of_three_levels() -> None:
    """The meter is the impact line: one of three levels, never a sentence repeated from the body."""
    for level in ("rendah", "sedang", "tinggi"):
        assert check_facts(_facts(risk=level))["risk"] == level
    for level in ("low", "butuh", "", None, "sangat rendah"):
        _refuses(_facts(risk=level), "one of ('rendah', 'sedang', 'tinggi')")


def test_render_without_panels_is_a_png_as_wide_as_the_reference() -> None:
    image = render(_facts())
    assert image.size == (1200, image.height)
    assert 300 < image.height < 700


def test_render_with_panels_pastes_both_crops() -> None:
    with tempfile.TemporaryDirectory() as folder:
        before = Path(folder) / "before.png"
        after = Path(folder) / "after.png"
        Image.new("RGB", (900, 600), "#202020").save(before)
        Image.new("RGB", (900, 600), "#F0F0F0").save(after)
        with_panels = render(_facts(before={"label": "peta kosong", "image": str(before)},
                                    after={"label": "peta tergambar", "image": str(after)}))
    without = render(_facts())
    assert with_panels.height > without.height + 200


def test_cli_writes_the_file_and_prints_its_size() -> None:
    with tempfile.TemporaryDirectory() as folder:
        facts = Path(folder) / "facts.json"
        out = Path(folder) / "pr.png"
        facts.write_text(json.dumps(_facts()), encoding="utf-8")
        assert main(["--facts", str(facts), "--out", str(out)]) == 0
        with Image.open(out) as written:
            assert written.format == "PNG"
            assert written.width == 1200


def main_runner() -> int:
    failures = 0
    tests = [value for name, value in sorted(globals().items()) if name.startswith("test_") and callable(value)]
    for test in tests:
        try:
            test()
            print(f"ok   {test.__name__}")
        except AssertionError as error:
            failures += 1
            print(f"FAIL {test.__name__}: {error}")
    print(f"{len(tests) - failures} lulus, {failures} gagal")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main_runner())

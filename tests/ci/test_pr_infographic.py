#!/usr/bin/env python3
"""What the PR infographic refuses, and the picture it promises.

The image is the thing the owner reads instead of the diff, so a fact file that would render a
plausible but wrong picture is rejected rather than drawn: a panel with no crop and no fact, a
decoration standing in for a screen, a character the bundled face cannot draw, or a body field
creeping into the picture.
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from PIL import Image, ImageChops

from scripts.ci.pr_infographic import _caption_lines, check_facts, main, render

BASE = {
    "number": 84,
    "title": "TAUTAN UPDATE IKUT REPO CHECKOUT",
    "impact": "tautan membuka repo yang benar setelah checkout",
    "commit": "b45d5f9",
    "panels": [
        {"caption": "sebelum: repo salah", "value": "NousResearch/hermes-agent"},
        {"caption": "sesudah: repo checkout", "value": "origin checkout"},
        {"caption": "tes yang mengunci", "value": "repository-remote.test"},
        {"caption": "check di head ini", "value": "29 hijau, 0 merah"},
    ],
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


def _crop(folder: str, name: str = "crop.png") -> str:
    path = Path(folder) / name
    Image.new("RGB", (600, 400), "#202020").save(path)
    return str(path)


def test_a_panel_without_a_crop_or_a_fact_is_refused() -> None:
    """A panel is a real crop or a fact. An icon standing in for a screen is the bug this replaces."""
    panels = list(BASE["panels"])
    panels[0] = {"caption": "sebelum: belum ada potret"}
    _refuses(_facts(panels=panels), "never filled with an icon")


def test_a_panel_carries_exactly_one_of_crop_or_fact() -> None:
    with tempfile.TemporaryDirectory() as folder:
        crop = _crop(folder)
        panels = list(BASE["panels"])
        panels[0] = {"caption": "sebelum", "image": crop, "value": "x"}
        _refuses(_facts(panels=panels), "exactly one of image")


def test_a_panel_that_points_at_a_missing_crop_is_refused() -> None:
    panels = list(BASE["panels"])
    panels[0] = {"caption": "sebelum", "image": "/nowhere/gone.png"}
    _refuses(_facts(panels=panels), "not found")


def test_two_three_or_four_panels_only() -> None:
    one = [{"caption": "sebelum", "value": "a"}]
    _refuses(_facts(panels=one), "takes two")
    five = [{"caption": f"p{i}", "value": "a"} for i in range(5)]
    _refuses(_facts(panels=five), "takes two")


def test_the_risk_meter_and_the_body_fields_are_refused() -> None:
    """The meter is gone from the picture, and the explanation belongs in the body."""
    _refuses(_facts(risk="rendah"), "is not in the image")
    _refuses(_facts(verdict="MERGE"), "is not in the image")
    _refuses(_facts(points=["apa saja"]), "belongs in the PR body")


def test_the_title_states_the_problem_in_one_line() -> None:
    _refuses(_facts(title="satu dua tiga empat lima enam tujuh delapan sembilan"), "at most 8 words")
    _refuses(_facts(title=""), "is required")


def test_a_glyph_the_face_cannot_draw_is_written_out_as_words() -> None:
    checked = check_facts(_facts(impact="menu \u22ef tetap ada saat playback"))
    assert checked["impact"] == "menu tiga titik tetap ada saat playback"


def test_a_character_the_face_cannot_draw_is_refused() -> None:
    _refuses(_facts(impact="panah ke kanan \u21d2"), "cannot draw")


def test_a_crop_box_frames_a_real_picture() -> None:
    with tempfile.TemporaryDirectory() as folder:
        crop = _crop(folder)
        panels = list(BASE["panels"])
        panels[0] = {"caption": "sebelum", "image": crop, "crop": [0, 100, 600, 300]}
        assert render(_facts(panels=panels)).width == 1200
        panels[0] = {"caption": "sebelum", "image": crop, "crop": [0, 100, 600]}
        _refuses(_facts(panels=panels), "four whole numbers")


def test_the_sheet_is_as_tall_as_its_content() -> None:
    """No half-empty canvas: two panels make a shorter sheet than four."""
    two = render(_facts(panels=BASE["panels"][:2]))
    four = render(_facts(panels=BASE["panels"]))
    assert two.height < four.height
    assert two.width == four.width == 1200


def test_the_footer_carries_the_commit_and_the_pr_number() -> None:
    """The footer is the one place the picture names its commit: drop it and this test fails."""
    sheet = render(_facts())
    other_commit = render(_facts(commit="deadbee"))
    assert ImageChops.difference(sheet, other_commit).getbbox() is not None, (
        "the commit never reached the sheet")
    footer = sheet.crop((0, sheet.height - 46, sheet.width, sheet.height))
    assert footer.convert("L").getextrema()[0] < 200, "the footer strip is empty"


def test_a_crop_box_outside_the_picture_is_refused() -> None:
    """Pillow pads an out-of-range crop with black, so a typo would render a plausible picture."""
    with tempfile.TemporaryDirectory() as folder:
        crop = _crop(folder)
        panels = list(BASE["panels"])
        panels[0] = {"caption": "sebelum", "image": crop, "crop": [0, 0, 6000, 4000]}
        _refuses(_facts(panels=panels), "outside the source picture")


def test_a_long_caption_shrinks_then_is_cut_on_a_word_and_says_so() -> None:
    """A caption that does not fit two lines at 26 px shrinks one step, then is cut with "...";
    no line is dropped and no word is cut in half."""
    long_caption = "sebelum: repository-remote.test memeriksa keadaan saat menu hilang total"
    font, lines = _caption_lines(long_caption, 501)
    assert font.size == 22 and len(lines) == 2, (font.size, lines)
    assert not lines[-1].endswith("..."), lines
    font, cut = _caption_lines(long_caption, 300)
    assert len(cut) <= 2 and cut[-1].endswith("..."), cut
    kept = [word for line in cut for word in line.split() if word != "..."]
    assert kept == long_caption.split()[: len(kept)], (kept, long_caption)
    _, short = _caption_lines("sebelum: menu hilang", 501)
    assert not short[-1].endswith("..."), short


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

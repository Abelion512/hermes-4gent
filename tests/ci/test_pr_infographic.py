"""The PR-body infographic: the fact files it refuses, and the picture it draws.

``scripts/ci/pr_infographic.py`` renders the summary every PR body carries
(``docs/engineering/pr-body-standard.md``). It is read instead of the diff, so these tests pin the
ways it could mislead: prose where a label belongs, a screen change with no before/after panels, and
a flow the facts do not support.
"""

from __future__ import annotations

import json

import pytest
from PIL import Image

from scripts.ci.pr_infographic import SCHEMA, main, render


def facts(**overrides: object) -> dict:
    """The example fact file, with one field replaced."""
    complete = json.loads(json.dumps(SCHEMA))
    complete.update(overrides)
    return complete


def screen_facts(**overrides: object) -> dict:
    """A change with a screen: before/after panels instead of a flow."""
    complete = facts(flow=None)
    complete.update({"before": {"label": "peta kosong", "image": ""},
                     "after": {"label": "peta tergambar", "image": ""}})
    complete.update(overrides)
    return complete


def test_the_example_facts_render_an_image_a_phone_can_read() -> None:
    image = render(facts())

    assert image.width == 1200
    assert image.height > image.width * 0.6


def test_a_missing_verdict_is_refused() -> None:
    with pytest.raises(SystemExit):
        render({key: value for key, value in facts().items() if key != "verdict"})


def test_the_verdict_is_only_merge_or_do_not_merge() -> None:
    for verdict in ("BUTUH REVIEW", "MUNGKIN", "MERGE DAN BUTUH"):
        with pytest.raises(SystemExit):
            render(facts(verdict=verdict))


def test_a_sentence_where_a_label_belongs_is_refused() -> None:
    sentence = "worker peta kini ikut ter-emit di output build jadi peta tidak lagi kosong"
    with pytest.raises(SystemExit):
        render(facts(impact={"level": "sedang", "line": sentence}))


def test_a_change_without_panels_flow_or_an_explicit_none_is_refused() -> None:
    with pytest.raises(SystemExit):
        render(facts(flow=None))


def test_a_trivial_change_may_say_there_is_no_diagram() -> None:
    assert render(facts(flow=None, diagram="none")).width == 1200


def test_a_flow_edge_to_an_unknown_node_is_refused() -> None:
    with pytest.raises(SystemExit):
        render(facts(flow={"nodes": [{"id": "a", "label": "build"}], "edges": [["a", "b"]]}))


def test_a_panel_image_that_is_not_there_is_refused(tmp_path) -> None:
    with pytest.raises(SystemExit):
        render(screen_facts(after={"label": "peta tergambar", "image": str(tmp_path / "missing.png")}))


def test_a_screen_pr_draws_panels_and_a_script_pr_draws_a_flow() -> None:
    flow = render(facts())
    panels = render(screen_facts())

    assert flow.height != panels.height
    assert min(flow.height, panels.height) > 700


def test_a_finding_chip_outside_p1_p2_p3_is_refused() -> None:
    with pytest.raises(SystemExit):
        render(facts(findings=[{"level": "P9", "title": "worker bisa hilang", "where": "vite.config.ts"}]))


def test_more_than_three_summary_points_are_refused() -> None:
    with pytest.raises(SystemExit):
        render(facts(summary=["satu", "dua", "tiga", "empat"]))


def test_the_command_writes_a_png(tmp_path) -> None:
    source = tmp_path / "facts.json"
    source.write_text(json.dumps(facts()), encoding="utf-8")
    target = tmp_path / "pr-25.png"

    assert main(["--facts", str(source), "--out", str(target)]) == 0
    assert target.read_bytes().startswith(b"\x89PNG\r\n\x1a\n")

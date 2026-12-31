#!/usr/bin/env python3
"""Render the one image every PR body carries: the PR as a picture, not as prose.

The shape follows the summary the owner points at as the good one: a verdict badge, one bold impact
line, one line saying what has to happen before merge, numbered findings with a level chip, three
short summary points, and — the part he reads first — a FLOWCHART of how the change makes something
flow afterwards. Prose inside the image is the wall of text the image exists to replace, so every
string is a short label.

The flow is only as honest as its input: nodes and edges come from the flow this PR actually changes,
and when the diff does not show it, the top node says so instead of inventing a pipeline.

    python scripts/ci/pr_infographic.py --schema
    python scripts/ci/pr_infographic.py --facts pr-25.json --out pr-25.png

Needs Pillow (a core dependency, see ``pyproject.toml``) and one regular plus one bold font; DejaVu,
Liberation, Arial or Helvetica is found automatically, ``PR_INFOGRAPHIC_FONT_DIR`` overrides the
search. ``PR_INFOGRAPHIC_ACCENT`` sets the single accent colour, default blue.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

WIDTH = 1200
MARGIN = 76
COLUMN = WIDTH - 2 * MARGIN
PAPER = "#FFFFFF"
INK = "#111111"
MUTED = "#6B6B6B"
RULE = "#D9D9D9"
ACCENT = os.environ.get("PR_INFOGRAPHIC_ACCENT", "#0B57D0")

VERDICTS = ("MERGE", "JANGAN MERGE")
IMPACT_LEVELS = ("rendah", "sedang", "tinggi")
FINDING_LEVELS = ("P1", "P2", "P3")
MAX_LABEL_WORDS = 6
MAX_NODE_WORDS = 4
NODE_HEIGHT = 66
LEVEL_GAP = 54
PANEL_HEIGHT = 340
PANEL_GAP = 110

META_SIZE = 20
BADGE_SIZE = 22
IMPACT_SIZE = 34
LINE_SIZE = 26
LABEL_SIZE = 20
NODE_SIZE = 22
FOOTER_SIZE = 19

VIRGIL = Path(__file__).with_name("assets") / "Virgil.ttf"

SCHEMA = {
    "repo": "Abelion512/hermes-4gent",
    "number": 25,
    "verdict": "MERGE",
    "impact": {"level": "sedang", "line": "peta tidak lagi kosong"},
    "before_merge": "jalankan pnpm build di apps/desktop",
    "findings": [],
    "summary": ["worker kini ikut ter-emit", "build gagal kalau worker hilang", "7 tes menutup jalur gagal"],
    "flow": {
        "nodes": [{"id": "build", "label": "build desktop"},
                  {"id": "emit", "label": "plugin emit worker"},
                  {"id": "dist", "label": "worker ada di dist"},
                  {"id": "map", "label": "peta memuat style"}],
        "edges": [["build", "emit"], ["emit", "dist"], ["dist", "map"]],
    },
    "commit": "8811c2d",
}

_fonts: dict[tuple[int, bool], ImageFont.FreeTypeFont] = {}


def _font(size: int, *, bold: bool = False) -> ImageFont.FreeTypeFont:
    """Virgil, the Excalidraw handwriting face, shipped with the script: one face, sizes for hierarchy.

    Not a system font: a machine without DejaVu or Arial would otherwise render a different image than
    the one the reader approved.
    """
    key = (size, bold)
    if key not in _fonts:
        if not VIRGIL.is_file():
            raise SystemExit(f"pr_infographic: the bundled font is missing: {VIRGIL}")
        _fonts[key] = ImageFont.truetype(str(VIRGIL), size)
    return _fonts[key]


def _wrap(text: str, font: ImageFont.FreeTypeFont, width: int) -> list[str]:
    lines: list[str] = []
    line = ""
    for word in text.split():
        if font.getlength(word) > width:
            raise SystemExit(f"pr_infographic: a word is wider than the image: {word!r}")
        candidate = f"{line} {word}".strip()
        if font.getlength(candidate) <= width:
            line = candidate
            continue
        lines.append(line)
        line = word
    if line:
        lines.append(line)
    return lines


def _label(source: dict, key: str, *, most: int = MAX_LABEL_WORDS, required: bool = True) -> str:
    value = source.get(key)
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise SystemExit(f"pr_infographic: '{key}' is required")
        return ""
    if not isinstance(value, str):
        raise SystemExit(f"pr_infographic: '{key}' must be one short label")
    label = " ".join(value.split())
    if len(label.split()) > most:
        raise SystemExit(f"pr_infographic: '{key}' takes at most {most} words: {label!r}")
    return label


def _score(findings: list[dict]) -> int:
    """0-5, the same meaning the reference reviewer uses: derived from the findings, never invented."""
    levels = [finding["level"] for finding in findings]
    if not levels:
        return 5
    if levels.count("P1") > 1:
        return 1
    if "P1" in levels:
        return 2
    if "P2" in levels:
        return 3
    return 4


def _panel(facts: dict, key: str) -> dict | None:
    panel = facts.get(key)
    if panel is None:
        return None
    if not isinstance(panel, dict):
        raise SystemExit(f"pr_infographic: '{key}' must be an object with a label")
    label = _label(panel, "label")
    image = panel.get("image") or ""
    if image:
        path = Path(image)
        if not path.is_file():
            raise SystemExit(f"pr_infographic: '{key}.image' not found: {image}")
        return {"label": label, "image": path}
    return {"label": label, "image": None}


def check_facts(facts: dict) -> dict:
    if not isinstance(facts, dict):
        raise SystemExit("pr_infographic: the facts file must hold one JSON object")
    verdict = " ".join(str(facts.get("verdict", "")).split()).upper()
    if verdict not in VERDICTS:
        raise SystemExit(f"pr_infographic: 'verdict' is one of {VERDICTS}; what is still missing goes "
                         "in 'before_merge', not in the verdict")
    impact = facts.get("impact")
    if not isinstance(impact, dict):
        raise SystemExit("pr_infographic: 'impact' needs a level and one line")
    level = " ".join(str(impact.get("level", "")).split()).lower()
    if level not in IMPACT_LEVELS:
        raise SystemExit(f"pr_infographic: 'impact.level' is one of {IMPACT_LEVELS}")
    panels = {key: _panel(facts, key) for key in ("before", "after")}
    has_panels = bool(panels["before"] and panels["after"])
    flow = facts.get("flow")
    deliberate_none = str(facts.get("diagram", "")).strip().lower() == "none"
    if not has_panels and not isinstance(flow, dict) and not deliberate_none:
        raise SystemExit("pr_infographic: give 'before' and 'after' panels when the change has a screen, "
                         "a 'flow' when it is a logic change, or \"diagram\": \"none\" for a trivial one")
    if not isinstance(flow, dict):
        flow = {"nodes": [], "edges": []}
    nodes = flow.get("nodes")
    if has_panels or deliberate_none:
        # A change with a screen is shown with its screen; a trivial one carries no diagram at all.
        nodes = []
    elif deliberate_none:
        nodes = []
    elif not isinstance(nodes, list) or not nodes:
        raise SystemExit("pr_infographic: 'flow.nodes' needs at least one node")
    cleaned_nodes = []
    for node in nodes:
        if not isinstance(node, dict) or "id" not in node:
            raise SystemExit("pr_infographic: every flow node needs an id and a label")
        cleaned_nodes.append({"id": str(node["id"]), "label": _label(node, "label", most=MAX_NODE_WORDS)})
    ids = {node["id"] for node in cleaned_nodes}
    edges = flow.get("edges") or [] if nodes else []
    cleaned_edges = []
    for edge in edges:
        if not isinstance(edge, list) or len(edge) != 2 or edge[0] not in ids or edge[1] not in ids:
            raise SystemExit(f"pr_infographic: flow edge must join two known nodes: {edge!r}")
        cleaned_edges.append((str(edge[0]), str(edge[1])))
    findings = facts.get("findings") or []
    cleaned_findings = []
    for finding in findings:
        if not isinstance(finding, dict):
            raise SystemExit("pr_infographic: every finding is an object with level, title and where")
        chip = " ".join(str(finding.get("level", "")).split()).upper()
        if chip not in FINDING_LEVELS:
            raise SystemExit(f"pr_infographic: a finding's level is one of {FINDING_LEVELS}")
        cleaned_findings.append({"level": chip, "title": _label(finding, "title"),
                                 "where": str(finding.get("where", "")).strip()})
    summary = facts.get("summary")
    if not isinstance(summary, list) or not summary:
        raise SystemExit("pr_infographic: 'summary' needs 1-3 short points")
    if len(summary) > 3:
        raise SystemExit("pr_infographic: 'summary' takes at most 3 points")
    return {
        "repo": str(facts.get("repo", "")).strip(),
        "number": str(facts.get("number", "")).strip(),
        "verdict": verdict,
        "impact_level": level,
        "impact_line": _label(impact, "line"),
        "before_merge": _label(facts, "before_merge", required=False),
        "findings": cleaned_findings,
        "summary": [_label({"point": point}, "point") for point in summary],
        "nodes": cleaned_nodes,
        "edges": cleaned_edges,
        "before": panels["before"],
        "after": panels["after"],
        "score": _score(cleaned_findings),
        "commit": str(facts.get("commit", "")).strip(),
    }


def _levels(nodes: list[dict], edges: list[tuple[str, str]]) -> list[list[str]]:
    """Nodes grouped by distance from a root: the flow reads top to bottom, level by level."""
    incoming = {node["id"]: 0 for node in nodes}
    for _, target in edges:
        incoming[target] += 1
    depth = {node["id"]: 0 for node in nodes}
    for _ in range(len(nodes)):
        for source, target in edges:
            depth[target] = max(depth[target], depth[source] + 1)
    rows: list[list[str]] = [[] for _ in range(max(depth.values()) + 1 if depth else 1)]
    for node in nodes:
        rows[depth[node["id"]]].append(node["id"])
    return [row for row in rows if row]


def _build(facts: dict) -> tuple[list[tuple], int]:
    checked = check_facts(facts)
    ops: list[tuple] = []
    y = MARGIN

    badge_font = _font(BADGE_SIZE, bold=True)
    badge_text = f"{checked['verdict']}  {checked['score']}/5"
    badge_w = badge_font.getlength(badge_text) + 52
    ops.append(("badge", MARGIN, y, badge_text, badge_w, 40, badge_font))
    meta = " · ".join(part for part in (f"PR #{checked['number']}" if checked["number"] else "", checked["repo"]) if part)
    if meta:
        ops.append(("text", MARGIN + badge_w + 16, y + 9, meta, _font(META_SIZE), MUTED))
    y += 40 + 26

    impact = f"Dampak {checked['impact_level']} — {checked['impact_line']}"
    for line in _wrap(impact, _font(IMPACT_SIZE, bold=True), COLUMN):
        ops.append(("text", MARGIN, y, line, _font(IMPACT_SIZE, bold=True), INK))
        y += IMPACT_SIZE + 8
    y += 10

    if checked["before_merge"]:
        ops.append(("text", MARGIN, y, "Sebelum merge", _font(LINE_SIZE, bold=True), MUTED))
        y += LINE_SIZE + 4
        for line in _wrap(checked["before_merge"], _font(LINE_SIZE), COLUMN):
            ops.append(("text", MARGIN, y, line, _font(LINE_SIZE), INK))
            y += LINE_SIZE + 6
        y += 14

    if checked["findings"]:
        ops.append(("rule", MARGIN, y))
        y += 18
        for index, finding in enumerate(checked["findings"], start=1):
            ops.append(("chip", MARGIN, y, finding["level"]))
            ops.append(("text", MARGIN + 54, y - 2, f"{index}. {finding['title']}",
                        _font(LINE_SIZE, bold=True), INK))
            y += LINE_SIZE + 6
            if finding["where"]:
                for line in _wrap(finding["where"], _font(META_SIZE), COLUMN - 54):
                    ops.append(("text", MARGIN + 54, y, line, _font(META_SIZE), MUTED))
                    y += META_SIZE + 4
            y += 10
        y += 8

    ops.append(("rule", MARGIN, y))
    y += 18
    for point in checked["summary"]:
        for index, line in enumerate(_wrap(point, _font(LINE_SIZE), COLUMN - 24)):
            prefix = "·  " if index == 0 else "   "
            ops.append(("text", MARGIN, y, prefix + line, _font(LINE_SIZE), INK))
            y += LINE_SIZE + 6
    y += 16

    if checked["before"] and checked["after"]:
        width = (COLUMN - PANEL_GAP) // 2
        top = y + LABEL_SIZE + 16
        for index, (panel, kind, x) in enumerate(zip((checked["before"], checked["after"]),
                                                     ("cross", "check"),
                                                     (MARGIN, MARGIN + width + PANEL_GAP))):
            ops.append(("mark", x, y, 20, kind))
            ops.append(("text", x + 30, y - 3, panel["label"], _font(LABEL_SIZE, bold=True), INK))
            ops.append(("panel", x, top, width, PANEL_HEIGHT, panel["image"]))
            if index == 0:
                mid = top + PANEL_HEIGHT // 2
                ops.append(("arrow", x + width + 14, mid, x + width + PANEL_GAP - 14, mid))
        y = top + PANEL_HEIGHT + 34

    labels = {node["id"]: node["label"] for node in checked["nodes"]}
    rows = _levels(checked["nodes"], checked["edges"]) if checked["nodes"] else []
    if rows:
        ops.append(("rule", MARGIN, y))
        y += 18
        ops.append(("text", MARGIN, y, "ALUR SESUDAH PR", _font(LABEL_SIZE, bold=True), MUTED))
        y += LABEL_SIZE + 16
    positions: dict[str, tuple[int, int, int]] = {}
    for row in rows:
        widths = [max(_font(NODE_SIZE).getlength(label) + 52, 320) for label in (labels[i] for i in row)]
        total = sum(widths) + 28 * (len(row) - 1)
        x = MARGIN + max((COLUMN - total) // 2, 0)
        for node_id, width in zip(row, widths):
            positions[node_id] = (x, y, width)
            x += width + 28
        y += NODE_HEIGHT + LEVEL_GAP
    y -= LEVEL_GAP
    for node_id, (x, top, width) in positions.items():
        ops.append(("node", x, top, width, NODE_HEIGHT, labels[node_id]))
    for source, target in checked["edges"]:
        sx, sy, sw = positions[source]
        tx, ty, tw = positions[target]
        start = (sx + sw // 2, sy + NODE_HEIGHT)
        end = (tx + tw // 2, ty)
        ops.append(("arrow", start[0], start[1], end[0], end[1]))
    y += 30

    footer = " · ".join(part for part in ("commit " + checked["commit"] if checked["commit"] else "",
                                          checked["repo"]) if part)
    if footer:
        ops.append(("text", MARGIN, y, footer, _font(FOOTER_SIZE), MUTED))
        y += FOOTER_SIZE
    return ops, y + MARGIN // 2


def _loop(box: tuple[int, int, int, int], radius: int, rng: random.Random) -> list[tuple[float, float]]:
    """A closed, slightly wobbly loop around the box: the hand-drawn rectangle Excalidraw draws."""
    x0, y0, x1, y1 = box
    pts: list[tuple[float, float]] = []

    def side(ax: float, ay: float, bx: float, by: float, steps: int = 7) -> None:
        for step in range(steps):
            t = step / steps
            pts.append((ax + (bx - ax) * t + rng.uniform(-1.3, 1.3), ay + (by - ay) * t + rng.uniform(-1.3, 1.3)))

    side(x0 + radius, y0, x1 - radius, y0)
    side(x1 - radius, y0, x1, y0 + radius)
    side(x1, y0 + radius, x1, y1 - radius)
    side(x1, y1 - radius, x1 - radius, y1)
    side(x1 - radius, y1, x0 + radius, y1)
    side(x0 + radius, y1, x0, y1 - radius)
    side(x0, y1 - radius, x0, y0 + radius)
    side(x0, y0 + radius, x0 + radius, y0)
    return pts


def _sketch_box(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], seed: str,
                fill: str | None = None, width: int = 3, radius: int = 10) -> None:
    rng = random.Random(seed)
    pts = _loop(box, radius, rng)
    if fill:
        draw.polygon(pts, fill=fill)
    draw.line(pts + [pts[0]], fill=INK, width=width, joint="curve")


def _sketch_arrow(draw: ImageDraw.ImageDraw, start: tuple[int, int], end: tuple[int, int], seed: str) -> None:
    """A bowed line with a drawn head: no filled triangle, no ruler-straight rule."""
    rng = random.Random(seed)
    x1, y1 = start
    x2, y2 = end
    length = max(math.hypot(x2 - x1, y2 - y1), 1)
    px, py = -(y2 - y1) / length, (x2 - x1) / length
    control = ((x1 + x2) / 2 + px * 4, (y1 + y2) / 2 + py * 4)
    points = []
    for step in range(13):
        t = step / 12
        bx = (1 - t) ** 2 * x1 + 2 * (1 - t) * t * control[0] + t * t * x2
        by = (1 - t) ** 2 * y1 + 2 * (1 - t) * t * control[1] + t * t * y2
        points.append((bx + rng.uniform(-0.9, 0.9), by + rng.uniform(-0.9, 0.9)))
    draw.line(points, fill=INK, width=3, joint="curve")
    angle = math.atan2(y2 - points[-2][1], x2 - points[-2][0])
    for offset in (math.radians(24), math.radians(-24)):
        draw.line([(x2, y2), (x2 - 17 * math.cos(angle - offset), y2 - 17 * math.sin(angle - offset))],
                  fill=INK, width=3)


def _mark(draw: ImageDraw.ImageDraw, x: int, y: int, size: int, kind: str) -> None:
    """A drawn cross (before) or check (after), in the same hand as the boxes."""
    if kind == "cross":
        draw.line([(x, y), (x + size, y + size)], fill=MUTED, width=4)
        draw.line([(x + size, y), (x, y + size)], fill=MUTED, width=4)
        return
    draw.line([(x, y + size * 0.6), (x + size * 0.38, y + size)], fill=INK, width=5)
    draw.line([(x + size * 0.38, y + size), (x + size, y)], fill=INK, width=5)


def _panel_image(source: Path, width: int, height: int) -> Image.Image:
    """The crop, centre-fitted to the frame: the app itself, never a drawing of it."""
    picture = Image.open(source).convert("RGB")
    scale = max(width / picture.width, height / picture.height)
    fitted = picture.resize((max(width, int(picture.width * scale)), max(height, int(picture.height * scale))),
                            Image.LANCZOS)
    left = (fitted.width - width) // 2
    top = (fitted.height - height) // 2
    return fitted.crop((left, top, left + width, top + height))


def render(facts: dict) -> Image.Image:
    ops, height = _build(facts)
    image = Image.new("RGB", (WIDTH, height), PAPER)
    draw = ImageDraw.Draw(image)
    for op in ops:
        kind = op[0]
        if kind == "text":
            draw.text((op[1], op[2]), op[3], font=op[4], fill=op[5])
        elif kind == "rule":
            rng = random.Random(f"rule{op[2]}")
            draw.line([(op[1], op[2] + rng.uniform(-0.7, 0.7)), (WIDTH - MARGIN, op[2] + rng.uniform(-0.7, 0.7))],
                      fill=RULE, width=2)
        elif kind == "badge":
            _, x, y, text, width, height_px, font = op
            _sketch_box(draw, (x, y, x + width, y + height_px), f"badge{text}{x}", fill=ACCENT, width=3, radius=9)
            draw.text((x + 26, y + (height_px - font.size) / 2 - 4), text, font=font, fill=PAPER)
        elif kind == "chip":
            _, x, y, text = op
            font = _font(18, bold=True)
            width = font.getlength(text) + 22
            _sketch_box(draw, (x, y, x + width, y + 30), f"chip{text}{x}", width=2, radius=7)
            draw.text((x + 11, y + 4), text, font=font, fill=INK)
        elif kind == "node":
            _, x, y, width, height_px, label = op
            _sketch_box(draw, (x, y, x + width, y + height_px), f"node{label}{x}", width=3, radius=12)
            font = _font(NODE_SIZE)
            draw.text((x + (width - font.getlength(label)) / 2, y + (height_px - font.size) / 2 - 4),
                      label, font=font, fill=INK)
        elif kind == "arrow":
            _, x1, y1, x2, y2 = op
            _sketch_arrow(draw, (x1, y1 + 6), (x2, y2 - 4), f"arrow{x1}{y1}{x2}{y2}")
        elif kind == "mark":
            _mark(draw, op[1], op[2], op[3], op[4])
        elif kind == "panel":
            _, x, y, width, height_px, source = op
            if source:
                image.paste(_panel_image(source, width - 10, height_px - 10), (x + 5, y + 5))
            else:
                draw.rectangle([x + 5, y + 5, x + width - 5, y + height_px - 5], fill="#F4F4F4")
                _mark(draw, x + width // 2 - 30, y + height_px // 2 - 52, 60, "cross")
                note = _font(17)
                caption = "digambar, bukan tangkapan layar"
                draw.text((x + (width - note.getlength(caption)) / 2, y + height_px - 36), caption,
                          font=note, fill=MUTED)
            _sketch_box(draw, (x, y, x + width, y + height_px), f"panel{x}{y}", width=3, radius=10)
    return image


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Render a PR body infographic from short PR labels.")
    parser.add_argument("--facts", type=Path, help="JSON file with the PR labels")
    parser.add_argument("--out", type=Path, help="PNG file to write")
    parser.add_argument("--schema", action="store_true", help="print the JSON shape and exit")
    args = parser.parse_args(argv)
    if args.schema:
        print(json.dumps(SCHEMA, indent=2, ensure_ascii=False))
        return 0
    if not args.facts or not args.out:
        parser.error("--facts and --out are both required (or use --schema)")
    facts = json.loads(args.facts.read_text(encoding="utf-8-sig"))
    image = render(facts)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    image.save(args.out, format="PNG")
    print(f"{args.out} {image.width}x{image.height}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

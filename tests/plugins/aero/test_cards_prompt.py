"""The Aero card prompt: small, generated from the renderer's own catalog, and honest.

Two failures this file exists to catch: a prompt that grew past its budget (every
character is paid on every conversation), and a prompt that advertises a kind, an
attribute or an example the renderer does not draw.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from plugins.aero import prompt as card_prompt

REPO = Path(__file__).resolve().parents[3]
CONTRACT = (
    REPO / "apps" / "desktop" / "src" / "plugins" / "aero" / "directive-contract.json"
)

ATTR = re.compile(r'(\w+)="')


def contract() -> dict:
    return json.loads(CONTRACT.read_text(encoding="utf-8"))


def examples(text: str) -> list[str]:
    return [line for line in text.splitlines() if line.startswith("::")]


def test_the_block_stays_inside_its_budget() -> None:
    text = card_prompt.cards_prompt()

    assert len(text) == card_prompt.prompt_size()
    assert len(text) <= card_prompt.PROMPT_MAX_CHARS
    # The section ceiling core enforces is 4,000; the block must fit it with room.
    assert card_prompt.PROMPT_MAX_CHARS < 4_000


def test_every_kind_the_renderer_draws_is_named_with_its_own_attributes() -> None:
    kinds = {card["kind"]: card for card in card_prompt.catalog()["kinds"]}
    drawn = contract()["kinds"]

    assert set(kinds) == set(drawn)
    for kind, spec in drawn.items():
        assert kinds[kind]["attrs"] == spec["attrs"], kind
        assert kind in card_prompt.cards_prompt()


def test_one_example_per_kind_and_no_more() -> None:
    lines = examples(card_prompt.cards_prompt())

    assert len(lines) == len(card_prompt.catalog()["kinds"])
    assert [line.split('kind="')[1].split('"')[0] for line in lines] == [
        card["kind"] for card in card_prompt.catalog()["kinds"]
    ]


def expand(attrs: list[str]) -> set[str]:
    """`g1_options..g4_options` in the contract means g1..g4; expand it to the real names."""
    names: set[str] = set()
    for attr in attrs:
        if ".." not in attr:
            names.add(attr)
            continue
        first, last = attr.split("..")
        head, start, tail = re.match(r"^(.*?)(\d+)(\D*)$", first).groups()
        _, end, _ = re.match(r"^(.*?)(\d+)(\D*)$", last).groups()
        names.update(
            f"{head}{index}{tail}" for index in range(int(start), int(end) + 1)
        )
    return names


def test_every_example_is_a_directive_the_renderer_can_draw() -> None:
    documented = {
        kind: expand(spec["attrs"]) for kind, spec in contract()["kinds"].items()
    }

    for line in examples(card_prompt.cards_prompt()):
        assert line.startswith('::ui{version="1" '), line
        kind = line.split('kind="')[1].split('"')[0]
        # `version` and `id` are common to every kind; the rest must be that kind's own.
        used = set(ATTR.findall(line)) - {"version", "id", "kind"}
        assert used <= documented[kind], (kind, used - documented[kind])
        assert used, kind


def test_an_empty_catalog_adds_nothing_to_the_prompt() -> None:
    assert card_prompt.cards_prompt([]) == ""

    registered: list[str] = []

    class Ctx:
        def register_system_prompt_section(
            self, section_id: str, content: str, **_: object
        ) -> None:
            registered.append(section_id)

    from plugins.aero import register

    register.__globals__["cards_prompt"] = lambda: ""
    try:
        register(Ctx())
    finally:
        register.__globals__["cards_prompt"] = card_prompt.cards_prompt

    assert registered == []


def test_the_section_registers_under_its_own_id() -> None:
    seen: dict[str, object] = {}

    class Ctx:
        def register_system_prompt_section(
            self, section_id: str, content: str, *, position: str, max_chars: int
        ) -> None:
            seen.update(
                id=section_id, content=content, position=position, max_chars=max_chars
            )

    from plugins.aero import register

    register(Ctx())

    assert seen["id"] == "aero.cards"
    assert seen["position"] == "after_memory"
    assert seen["content"] == card_prompt.cards_prompt()
    assert seen["max_chars"] == card_prompt.PROMPT_MAX_CHARS

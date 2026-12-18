"""OpenUI's grammar in core: small, generated from the catalog, and never doubled.

Three failures this file exists to catch: a block that grew past its budget (every
character is paid on every turn), a block that advertises a kind or an attribute the
transcript's renderer does not draw, and a session that carries the grammar twice
because a plugin registered it as well.
"""

from __future__ import annotations

import re

from agent import openui_cards

ATTR = re.compile(r'(\w+)="')


def expand(attrs: list[str]) -> set[str]:
    """`g1_options..g4_options` means g1..g4; expand it to the real names."""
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


def examples(text: str) -> list[str]:
    return [line for line in text.splitlines() if line.startswith("::")]


def test_the_block_stays_inside_its_budget() -> None:
    text = openui_cards.cards_prompt()

    assert len(text) == openui_cards.prompt_size()
    assert len(text) <= openui_cards.PROMPT_MAX_CHARS


def test_every_kind_is_named_with_its_own_attributes() -> None:
    kinds = {card["kind"]: card for card in openui_cards.catalog()["kinds"]}
    text = openui_cards.cards_prompt()

    assert len(kinds) == 11
    for kind, card in kinds.items():
        assert kind in text
        assert f"{kind}({', '.join(card['attrs'])})" in text


def test_one_example_per_kind_and_each_is_a_directive() -> None:
    kinds = openui_cards.catalog()["kinds"]
    lines = examples(openui_cards.cards_prompt())

    assert len(lines) == len(kinds)
    for line, card in zip(lines, kinds, strict=True):
        assert line.startswith('::ui{version="1" ')
        assert f'kind="{card["kind"]}"' in line
        used = set(ATTR.findall(line)) - {"version", "id", "kind"}
        assert used <= expand(card["attrs"]), (
            card["kind"],
            used - expand(card["attrs"]),
        )
        assert used, card["kind"]


def test_an_empty_catalog_advertises_nothing() -> None:
    assert openui_cards.cards_prompt([]) == ""
    assert openui_cards.prompt_suffix(["openui.cards"]) == ""


def test_only_a_plugin_speaking_this_protocol_suppresses_the_core_copy() -> None:
    core = "\n\n" + openui_cards.cards_prompt()

    # Nothing registered, or a plugin with its own card language: core still speaks.
    assert openui_cards.prompt_suffix(()) == core
    assert openui_cards.prompt_suffix(["unrelated.section"]) == core
    assert openui_cards.prompt_suffix(["aero.cards"]) == core

    # A plugin that registered OpenUI's own grammar is the same protocol: one copy.
    assert openui_cards.prompt_suffix(["openui.cards"]) == ""


def test_an_unreadable_catalog_is_an_empty_catalog(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(openui_cards, "CATALOG_FILE", tmp_path / "missing.json")
    openui_cards.catalog.cache_clear()

    try:
        assert openui_cards.catalog()["kinds"] == []
        assert openui_cards.cards_prompt() == ""
    finally:
        monkeypatch.undo()
        openui_cards.catalog.cache_clear()


def test_app_chat_hints_carry_the_grammar_and_other_platforms_do_not() -> None:
    from agent.system_prompt import platform_hint

    class Agent:
        valid_tool_names: tuple = ()

    for surface in ("webapp", "desktop"):
        Agent.platform = surface
        assert "## OpenUI cards (ui)" in platform_hint(Agent()), surface

    for surface in ("slack", "telegram", "cron"):
        Agent.platform = surface
        assert "## OpenUI cards (ui)" not in platform_hint(Agent()), surface

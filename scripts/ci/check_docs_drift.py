#!/usr/bin/env python3
"""Docs drift ratchet: every DEFAULT_CONFIG key and slash command must be documented.

A config key counts as documented when the docs mention its dotted path (``agent.max_turns``),
a placeholder path covers it (``auxiliary.<task>.timeout``), or a YAML example in the docs nests
it under the right parents. A slash command counts when ``/name`` appears in
``apps/docs/content/en/reference/slash-commands.md``, and its usage string (``args_hint``)
must appear too, in any of the forms the hint allows (``/queue list`` documents
``[<prompt>|list|edit N <prompt>|rm N|move A B|clear]``).

What was undocumented when the ratchet landed lives in ``docs_drift_baseline.json``. Only NEW
gaps fail; documenting a baselined item or deleting it never breaks anything (``--update``
prunes the baseline). Pure stdlib + repo imports, no network, deterministic.

    python scripts/ci/check_docs_drift.py            # exit 1 on new undocumented items
    python scripts/ci/check_docs_drift.py --update   # rewrite the baseline to current gaps
"""
from __future__ import annotations

import argparse
from collections.abc import Iterable
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "apps" / "docs" / "content" / "en"
SLASH_PAGE = DOCS / "reference" / "slash-commands.md"
BASELINE = Path(__file__).with_name("docs_drift_baseline.json")
_FENCE = re.compile(r"```ya?ml[^\n]*\n(.*?)```", re.DOTALL)
_DOTTED = re.compile(r"(?<![\w.])[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)+")
_PLACEHOLDER = re.compile(r"(?<![\w.])((?:[a-z_][\w-]*\.)+(?:<[\w-]+>|\*)(?:\.(?:[a-z_][\w-]*|<[\w-]+>|\*))*)")
# Globs only count inside inline code (`auxiliary.*.provider`): bare `*` in prose is emphasis.
_CODE_SPAN = re.compile(r"`([^`\n]+)`")


def _docs_text() -> str:
    return "\n".join(p.read_text(encoding="utf-8-sig") for p in sorted(DOCS.rglob("*.md*")))


def config_leaves() -> list[str]:
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from hermes_cli.config_defaults import DEFAULT_CONFIG

    out: list[str] = []

    def walk(d: dict, pre: tuple[str, ...]) -> None:
        for k, v in d.items():
            p = (*pre, str(k))
            if str(k).startswith("_"):
                continue  # internal bookkeeping (_config_version), never user-facing
            if isinstance(v, dict) and v:
                walk(v, p)
            else:
                out.append(".".join(p))

    walk(DEFAULT_CONFIG, ())
    return sorted(out)


def slash_commands() -> list[str]:
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from hermes_cli.commands import COMMAND_REGISTRY

    return sorted(c.name for c in COMMAND_REGISTRY)


def _yaml_paths(text: str) -> set[str]:
    import warnings

    from hermes_yaml import safe_load
    from ruamel.yaml.error import YAMLError

    paths: set[str] = set()

    def flat(d: dict, pre: tuple[str, ...]) -> None:
        for k, v in d.items():
            p = (*pre, str(k))
            paths.add(".".join(p))
            if isinstance(v, dict):
                flat(v, p)

    for m in _FENCE.finditer(text):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")  # ruamel's YAML 1.1 float notes on doc snippets
            try:
                doc = safe_load(m.group(1))
            except YAMLError:  # a partial or templated snippet documents nothing reliably
                continue
        if isinstance(doc, dict):
            flat(doc, ())
    return paths


def _placeholder_patterns(text: str) -> list[re.Pattern[str]]:
    """``a.<task>.b`` / ``a.*.b`` cover one segment; a trailing ``.*`` covers every leaf below."""
    pats = set()
    spans = [m.group(1) for m in _CODE_SPAN.finditer(text)]
    for m in (p for s in spans for p in _PLACEHOLDER.finditer(s)):
        segs = m.group(1).split(".")
        tail = r"(?:\..+)?" if segs[-1] == "*" else ""
        if tail:
            segs = segs[:-1]
        parts = [r"[^.]+" if re.fullmatch(r"<[\w-]+>|\*", s) else re.escape(s) for s in segs]
        # `agent.*` in prose names a section, it doesn't document every key under it: a
        # trailing glob needs two segments ahead of it (`auxiliary.<task>.*`, `display.pet.*`).
        if len(parts) >= 2:
            pats.add(r"\.".join(parts) + tail)
    return [re.compile(p + r"$") for p in sorted(pats)]


def _split_union(text: str) -> list[str]:
    """Split on ``|`` outside brackets/angles; those nest in command hints."""
    parts, depth, cur = [], 0, ""
    for ch in text:
        if ch in "[<":
            depth += 1
        elif ch in "]>":
            depth -= 1
        if ch == "|" and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    parts.append(cur)
    return [p.strip() for p in parts]


def _first_group(text: str) -> tuple[int, int, str, bool] | None:
    """Outermost ``[...]``/``<...>`` group: (start, end, inner, is_optional).

    Optional groups are bracketed; required ones are angle-bracketed. The depth
    counter keeps nested groups intact (``restore <id>`` inside a union).
    """
    depth, start, close = 0, -1, ""
    for i, ch in enumerate(text):
        if ch in "[<":
            if depth == 0:
                start, close = i, "]" if ch == "[" else ">"
            depth += 1
        elif ch in "]>" and depth:
            depth -= 1
            if depth == 0:
                return start, i, text[start + 1:i], close == "]"
    return None


def _dedup(forms: Iterable[str]) -> list[str]:
    return list(dict.fromkeys(f for f in forms if f))


def _expand(text: str, *, full: bool) -> list[str]:
    """Render ``text`` with every union group resolved.

    ``full`` keeps every optional group (bracketed and bare); a partial pass also
    drops optional groups and keeps unions intact. Keeping unions intact in the
    partial pass is what stops ``/save <json>`` from counting as the
    ``<json|md|html> [filename] [redact]`` usage: a branch is only a usage when
    it carries the rest of the hint.
    """
    group = _first_group(text)
    if group is None:
        return [text]
    start, end, inner, optional = group
    if len(_split_union(inner)) > 1:
        if full:
            forms: list[str] = []
            wrap = not optional  # <a|b> keeps its brackets; [a|b] is shown bare
            for alt in _split_union(inner):
                rep = f"<{alt}>" if wrap else alt
                forms.extend(_expand(text[:start] + rep + text[end + 1:], full=True))
            return _dedup(forms)
        # Partial: hide the union, expand around it, then put it back.
        sentinel = f"\x00{len(text)}\x00"
        return [f.replace(sentinel, inner) for f in _dedup(
            _expand(text[:start] + sentinel + text[end + 1:], full=False))]
    base = text[start:end + 1]
    variants = [base]
    if optional:
        variants.append(inner)               # [x] <-> x
        if not full:
            variants.append("")              # omit optional group
    out: list[str] = []
    for variant in variants:
        prefix = text[:start] + variant
        out.extend(prefix + t for t in _expand(text[end + 1:], full=full))
    return _dedup(out)


def _is_top_level_union(hint: str) -> bool:
    """True when the hint is a union of alternatives (``/loop``, ``/queue``, ...).

    ``/loop`` spells the union without an outer pair of brackets
    (``... | status | pause``), so test for top-level pipes first; a wrapped
    group such as ``[<prompt>|list|]`` is detected through its outermost group.
    """
    if len(_split_union(hint)) > 1:
        return True
    group = _first_group(hint)
    return bool(group and group[1] == len(hint) - 1 and len(_split_union(group[2])) > 1)


def _usage_forms(hint: str) -> list[str]:
    """Complete usage forms an ``args_hint`` allows.

    A top-level union (``/loop``, ``/queue``, ``/backup``) contributes each
    alternative; a union nested in a longer hint (``/save``) contributes forms
    with one branch chosen *and the rest of the hint intact*. Bare branches are
    therefore not usages on their own.
    """
    forms = [hint]
    parts = _split_union(hint)
    if len(parts) > 1:
        # Unwrapped top-level union (/loop): each pipe-separated alternative.
        for alt in parts:
            forms.append(alt)
            forms.extend(_expand(alt, full=True))
            forms.extend(_expand(alt, full=False))
    elif _is_top_level_union(hint):
        # `_is_top_level_union` only answers True here through a complete outer group (top-level
        # pipes were taken above), so the group is present; read it defensively all the same.
        group = _first_group(hint)
        inner = group[2] if group else ""
        for alt in _split_union(inner):
            forms.append(alt)
            forms.extend(_expand(alt, full=True))
            forms.extend(_expand(alt, full=False))
    else:
        forms.extend(_expand(hint, full=True))
        forms.extend(_expand(hint, full=False))
    return _dedup(" ".join(f.split()) for f in forms)


def _is_substantial(form: str) -> bool:
    """Whether a form is more than a bare subcommand word.

    ``status`` alone is not evidence of the ``<prompt>`` form; a form with a
    placeholder, a flag, or several tokens is.
    """
    if re.search(r"<[^>]*>|--?[A-Za-z]|\b[A-Z][A-Z0-9]*\b", form):
        return True
    return not re.fullmatch(r"[a-z0-9-]+", form.strip())


def _has_usage(page: str, name: str, form: str) -> bool:
    return re.search(rf"/{re.escape(name)} {re.escape(form)}(?![\w-])", page) is not None


def _has_substantial_usage(page: str, name: str) -> bool:
    """Whether the page shows any usage of ``name`` with a placeholder or flag.

    Used for union hints whose first alternative is itself a list of subcommands
    (``/model``, ``/resume``, ``/suggestions``): their docs describe the choices
    with descriptive placeholders (``/model [model-name]``, ``/suggestions
    accept <id>``), so an exact match to the registry spelling is too strict.
    A bare subcommand word does not count.
    """
    pattern = re.compile(rf"/{re.escape(name)} (\S.*?)(?=\s*\||\s*$)")
    for match in pattern.finditer(page):
        form = match.group(1).strip().strip("`")
        if re.search(r"<[^>]*>|\[[^\]]*\]|--?[A-Za-z]", form):
            return True
    return False


def _main_union_alternative(first: str) -> bool:
    """Whether the first alternative of a union is the prompt-taking main form.

    ``/loop``'s first alternative is ``[interval] <prompt> ...``; ``/queue``'s is
    ``<prompt>``. Both must be documented, so a bare ``status``/``list`` cannot
    stand in. ``/model``/``/resume``/``/suggestions`` open with a union of
    subcommands and are documented by any substantial usage instead.
    """
    group = _first_group(first)
    if group and len(_split_union(group[2])) > 1:
        branches = _split_union(group[2])
        return bool(re.fullmatch(r"<[^>]+>", branches[0].strip()))
    stripped = re.sub(r"\[[^\]]*\]", "", first)
    return bool(re.search(r"<[^>]*>|\b[A-Z]\b", stripped))


def _is_generic_hint(hint: str) -> bool:
    """A bare placeholder such as ``[subcommand]`` names no vocabulary.

    Any usage line for the command then documents it (``/curator [status|run|pin|archive]``
    covers ``/curator [subcommand]``), so only a missing usage line is a gap.
    """
    generic = {"subcommand", "action", "command", "args", "arguments"}
    return hint in {f"<{w}>" for w in generic} | {f"[{w}]" for w in generic}


def _command_aliases() -> dict[str, tuple[str, ...]]:
    """Canonical command -> its aliases, so a docs row for ``/q`` covers ``/queue``."""
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from hermes_cli.commands import COMMAND_REGISTRY

    aliases: dict[str, tuple[str, ...]] = {}
    for command in COMMAND_REGISTRY:
        raw = getattr(command, "aliases", ()) or ()
        if isinstance(raw, str):
            raw = (raw,)
        aliases[command.name] = tuple(a for a in raw if a)
    return aliases


def _is_documented(name: str, hint: str, page: str,
                   aliases: tuple[str, ...] = ()) -> bool:
    if hint in page:
        return True
    names = (name, *aliases)
    if _is_generic_hint(hint):
        # A bare ``[subcommand]``/``[action]`` hint names no vocabulary: any
        # usage line with an argument documents it (``/cron list``).
        return any(re.search(rf"/{re.escape(n)} \S", page) for n in names)
    forms = _usage_forms(hint)
    if not forms:
        return False
    if _is_top_level_union(hint):
        parts = _split_union(hint)
        if len(parts) > 1:
            first = parts[0]
        else:
            group = _first_group(hint)
            branches = _split_union(group[2]) if group else [hint]
            first = branches[0]
        if not _main_union_alternative(first):
            # A union of subcommands: any substantial usage documents it, since
            # the docs may spell the choices with descriptive placeholders.
            return any(_has_substantial_usage(page, n) for n in names)
    matched = [f for f in forms if any(_has_usage(page, n, f) for n in names)]
    if not matched:
        return False
    if _is_top_level_union(hint):
        # A bare subcommand (``/loop status``) must not stand in for the form
        # that carries the prompt/arguments; at least one substantial form of
        # the main alternative has to be documented.
        substantial = [f for f in forms if _is_substantial(f)]
        if substantial and not any(f in substantial for f in matched):
            return False
    return True


def _arg_hints() -> dict[str, str]:
    """Registry name -> ``args_hint`` (empty when the command takes no arguments)."""
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from hermes_cli.commands import COMMAND_REGISTRY

    return {c.name: c.args_hint for c in COMMAND_REGISTRY}


def slash_arg_hints() -> list[str]:
    """Slash commands whose ``args_hint`` usage is absent from the reference page.

    The name-only ratchet passes even when ``/save <json|md|html>`` is undocumented.
    """
    page = re.sub(r"\s+", " ", SLASH_PAGE.read_text(encoding="utf-8-sig").replace("\\|", "|"))
    aliases = _command_aliases()
    return sorted(name for name, hint in _arg_hints().items()
                  if hint and not _is_documented(name, hint, page, aliases.get(name, ())))


def _dotted_mentions(text: str) -> set[str]:
    """Every dotted path written in the docs, plus each of its parent prefixes
    (``a.b.c`` documents ``a.b`` too). One pass instead of a regex scan per key."""
    seen: set[str] = set()
    for m in _DOTTED.finditer(text):
        parts = m.group(0).rstrip(".").split(".")
        for i in range(2, len(parts) + 1):
            seen.add(".".join(parts[:i]))
    return seen


def find_gaps() -> dict[str, list[str]]:
    text = _docs_text()
    mentions = _dotted_mentions(text) | _yaml_paths(text)
    words = set(re.findall(r"(?<![\w.])[A-Za-z_][\w-]*(?![\w.])", text))  # top-level single-word keys
    placeholders = _placeholder_patterns(text)

    def documented(dotted: str) -> bool:
        if dotted in mentions or ("." not in dotted and dotted in words):
            return True
        return any(p.match(dotted) for p in placeholders)

    slash = SLASH_PAGE.read_text(encoding="utf-8-sig")
    return {
        "config": [k for k in config_leaves() if not documented(k)],
        "slash_commands": [c for c in slash_commands()
                           if not re.search(r"`/" + re.escape(c) + r"(?![\w-])", slash)],
        "slash_args": slash_arg_hints(),
    }


def _load_baseline() -> dict[str, list[str]]:
    if not BASELINE.exists():
        return {"config": [], "slash_commands": []}
    return json.loads(BASELINE.read_text(encoding="utf-8-sig"))


def compare(gaps: dict[str, list[str]], baseline: dict[str, list[str]]) -> tuple[dict, dict]:
    new = {k: sorted(set(v) - set(baseline.get(k, []))) for k, v in gaps.items()}
    stale = {k: sorted(set(baseline.get(k, [])) - set(v)) for k, v in gaps.items()}
    return new, stale


def failure_message(new: dict[str, list[str]]) -> str:
    lines = ["Undocumented user-facing surface (docs drift ratchet):"]
    if new["config"]:
        lines.append("  config keys (mention the dotted path, or add a YAML example, in apps/docs/content/en/ "
                     "-- usually user-guide/configuration.mdx):")
        lines += [f"    {k}" for k in new["config"]]
    if new["slash_commands"]:
        lines.append("  slash commands (add a row to apps/docs/content/en/reference/slash-commands.md):")
        lines += [f"    /{c}" for c in new["slash_commands"]]
    if new.get("slash_args"):
        lines.append("  command usage (add the args_hint to that command's row in "
                     "apps/docs/content/en/reference/slash-commands.md):")
        hints = _arg_hints()
        lines += [f"    /{c} {hints.get(c, '')}" for c in new["slash_args"]]
    lines.append("Deliberately undocumented? `python scripts/ci/check_docs_drift.py --update` adds it to "
                 "the baseline; reviewers see that in the diff.")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Docs drift ratchet for config keys and slash commands.")
    ap.add_argument("--update", action="store_true", help="rewrite the baseline to the current gaps")
    args = ap.parse_args(argv)
    gaps = find_gaps()
    if args.update:
        BASELINE.write_text(json.dumps(gaps, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        print(f"baseline: {len(gaps['config'])} config keys, {len(gaps['slash_commands'])} "
              f"slash commands, {len(gaps.get('slash_args', []))} usage strings")
        return 0
    new, stale = compare(gaps, _load_baseline())
    for kind, items in stale.items():
        if items:
            print(f"note: {len(items)} baselined {kind} now documented or removed; "
                  "`--update` shrinks the baseline")
    if any(new.values()):
        print(failure_message(new))
        return 1
    print(f"docs drift: ok ({len(gaps['config'])} config keys, "
          f"{len(gaps['slash_commands'])} slash commands, "
          f"{len(gaps.get('slash_args', []))} usage strings still baselined)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

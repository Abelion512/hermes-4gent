"""Read bun.lock without a JSON5 dependency.

CI runs these scripts on the runner's bare Python, before any dependency is
installed. bun writes the text lockfile format: JSON with trailing commas.
anything that does not parse is an error, never a guess.
scripts/build/bun-lock.mjs is the Node twin of this reader.
"""
from __future__ import annotations

import json
import re

# A comma before a closing brace or bracket, which JSON does not allow.
_TRAILING_COMMA = re.compile(r",(?=\s*[}\]])")


def load(text: str) -> dict:
    """The lock as a dict: bun's text format minus the trailing commas."""
    try:
        lock = json.loads(_TRAILING_COMMA.sub("", text))
    except json.JSONDecodeError as error:
        raise ValueError(f"bun.lock: not a JSON document ({error})") from error
    if not isinstance(lock.get("lockfileVersion"), int):
        raise ValueError("bun.lock: no lockfileVersion")
    return lock


def section_keys(text: str, section: str) -> dict:
    """One top-level section of the lock, e.g. ``workspaces``: the project map."""
    lock = load(text)
    value = lock.get(section)
    if not isinstance(value, dict):
        raise ValueError(f"bun.lock: no {section} section")
    return value

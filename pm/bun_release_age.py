"""Hold back a package version younger than the release-age window during `hermes pm update --bun`.

pnpm enforced this itself (`minimumReleaseAge`); bun has no such gate, so the check runs here, on
the picks a refresh would add or move: each one's publish date comes from the npm registry, and a
pick younger than the window is named so the refresh stops before it writes a lock holding it.
"""
from __future__ import annotations

import json
import re
import urllib.request
from datetime import datetime, timedelta, timezone

MINIMUM_RELEASE_AGE_DAYS = 14

# The exemptions pnpm-workspace.yaml carried, with the reason each was granted. A bare name or a
# glob would lift the gate for every future version, so every entry names one version.
EXCLUDE = {
    "pele@1.13.0": "the desktop diagram swap was parity-checked on it",
    "cross-spawn@7.1.2": "GHSA-ghv9-86vm-4v8m and the Windows batch-file regression fix",
    "tar@8.0.2": "the node-tar symlink/PAX/OOM advisories are only fixed in 8.x",
    "@nous-research/ui@0.19.2": "0.19.1 without the licensed font files",
}


def locked_packages(lock_text: str) -> dict[str, str]:
    """`{name: version}` from bun.lock's `packages` map (bun's JSONC text format)."""
    lock = json.loads(re.sub(r",(?=\s*[}\]])", "", lock_text))
    packages = lock.get("packages")
    if not isinstance(packages, dict):
        raise ValueError("bun.lock: no packages section")
    resolved = {}
    for name, entry in packages.items():
        identifier = entry[0] if isinstance(entry, list) and entry else entry
        if not isinstance(identifier, str) or "@" not in identifier:
            raise ValueError(f"bun.lock: unreadable entry for {name}")
        resolved[name] = identifier.rsplit("@", 1)[-1]
    return resolved


def picks(previous: str, current: str) -> list[str]:
    """`name@version` this refresh adds or moves. An unchanged version is not re-checked."""
    before, after = locked_packages(previous), locked_packages(current)
    return sorted(f"{name}@{version}" for name, version in after.items() if before.get(name) != version)


def published_at(name: str, version: str, *, timeout: int = 30) -> datetime | None:
    """When the registry published that version, or None when it records no date for it."""
    url = f"https://registry.npmjs.org/{name.replace('/', '%2f')}"
    with urllib.request.urlopen(url, timeout=timeout) as response:  # noqa: S310 -- fixed https host
        document = json.load(response)
    stamp = (document.get("time") or {}).get(version)
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")) if stamp else None


def immature(entries, fetch=published_at, *, now=None, days=MINIMUM_RELEASE_AGE_DAYS, exclude=EXCLUDE) -> list[str]:
    """The picks younger than the window. A registry that cannot answer is not a refusal."""
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=days)
    young = []
    for entry in entries:
        if entry in exclude:
            continue
        name, version = entry.rsplit("@", 1)
        try:
            stamp = fetch(name, version)
        except Exception:
            continue
        if stamp is not None and stamp > cutoff:
            young.append(entry)
    return young


def exclude_hint(entries: list[str]) -> str:
    """What to do about the picks, in the words a `pm update` run can print."""
    if not entries:
        return ""
    listed = "\n".join(f"  {entry} was published less than {MINIMUM_RELEASE_AGE_DAYS} days ago" for entry in entries)
    return (f"{listed}\nWait for the window, or name the version in pm/bun_release_age.py's EXCLUDE "
            "with the reason it cannot wait.")

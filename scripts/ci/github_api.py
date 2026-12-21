#!/usr/bin/env python3
"""One read against the GitHub API, for the guards that need a field the git checkout cannot hold.

Small on purpose: the guards run on a stock runner with a token in the environment and nothing else,
so this is the standard library's urllib and nothing more.
"""

from __future__ import annotations

import json
import urllib.request


def api_fetch(base_url: str, token: str, timeout: int = 30):
    """A fetch that reads one path under the GitHub API and returns the parsed JSON."""
    def fetch(path: str):
        request = urllib.request.Request(base_url.rstrip("/") + path, headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "hermes-repo-guards",
        })
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    return fetch

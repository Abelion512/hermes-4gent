"""Which local AI gateway answered? Ask it, the port cannot tell you.

An OpenAI-compatible endpoint on ``localhost:20128`` may be 9Router
(``decolua/9router``) or OmniRoute (``cheaper-inference/OmniRoute``): OmniRoute ships
9Router's default port, so the port number identifies neither one. Both are Next.js
apps and both serve a web-app manifest at ``/manifest.webmanifest`` whose product name
is a hardcoded string in their source:

* 9Router: ``{"name": "9Router - AI Infrastructure Management",
  "short_name": "9Router"}`` (``src/app/manifest.js``, read at v0.6.3)
* OmniRoute: ``{"name": "OmniRoute AI Gateway", "short_name": "OmniRoute"}``
  (``src/app/manifest.ts``, read at v3.8.49)

That manifest is the only thing read here. A neutral label beats a confident wrong
one, so anything unexpected (no answer, another product, a manifest that names
neither) stays unnamed.

The probe is deliberately small: loopback/LAN hosts only, one request, a short
timeout, and the verdict cached per base_url so a settings save or a picker does not
re-ask on every render.
"""

from __future__ import annotations

import json
import threading
import time
from http.client import HTTPException
from typing import Any, Optional
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

MANIFEST_PATH = "/manifest.webmanifest"
#: Budget for the one request. A dead local port refuses instantly; this only bounds a
#: host that accepts the connection and then says nothing.
PROBE_TIMEOUT_S = 1.0
#: How long a positive verdict stands, and how long "names neither product" is kept.
CACHE_TTL_S = 900.0
UNKNOWN_TTL_S = 120.0
_MAX_CACHE_ENTRIES = 64
_MAX_MANIFEST_BYTES = 64 * 1024

#: (token in the manifest's product name, brand), for the two products sharing 20128.
_BRANDS = (("9router", "9Router"), ("omniroute", "OmniRoute"))

#: Tailnet hostnames (``*.ts.net``) resolve only inside the user's own tailnet.
_PRIVATE_HOST_SUFFIXES = (".ts.net",)

_cache: dict[str, tuple[float, Optional[str]]] = {}
_cache_lock = threading.Lock()


def _origin_of(base_url: Any) -> Optional[str]:
    """``scheme://host[:port]`` for a base URL, path and credentials dropped."""
    text = str(base_url or "").strip()
    if not text:
        return None
    if "://" not in text:
        text = "http://" + text
    try:
        parts = urlsplit(text)
        host = parts.hostname
        port = parts.port
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not host:
        return None
    netloc = f"[{host}]" if ":" in host else host
    if port:
        netloc = f"{netloc}:{port}"
    return f"{parts.scheme}://{netloc}"


def _is_private_endpoint(origin: str) -> bool:
    """Loopback, LAN or tailnet only: a public endpoint is never probed."""
    try:
        host = (urlsplit(origin).hostname or "").lower()
    except ValueError:
        return False
    if host.endswith(_PRIVATE_HOST_SUFFIXES):
        return True
    try:
        from agent.model_metadata import is_local_endpoint
    except ImportError:
        # No model-metadata layer here (stripped install): probe nothing rather than guess.
        return False
    # is_local_endpoint() already answers False for a URL it cannot parse.
    return bool(is_local_endpoint(origin))


def _brand_from_manifest(payload: Any) -> Optional[str]:
    """Brand named by a manifest, or None when it names neither product."""
    if not isinstance(payload, dict):
        return None
    # ``short_name`` first: it is the hardcoded product name in both manifests, while
    # ``name`` (and the dashboard title) can carry a user-chosen instance name.
    for field in ("short_name", "name"):
        text = str(payload.get(field) or "").strip().lower()
        if not text:
            continue
        for token, brand in _BRANDS:
            if token in text:
                return brand
    return None


def _read_manifest(origin: str, timeout: float) -> Any:
    """GET the web-app manifest, the one request this module makes."""
    request = Request(
        origin + MANIFEST_PATH,
        headers={
            "Accept": "application/manifest+json, application/json;q=0.9",
            "User-Agent": "hermes-provider-discovery",
        },
    )
    # The URL is built from an origin this module already checked is private.
    with urlopen(request, timeout=timeout) as response:
        return json.loads(response.read(_MAX_MANIFEST_BYTES).decode("utf-8", "replace"))


def _remember(key: str, now: float, brand: Optional[str]) -> None:
    """Store a verdict, dropping expired entries and capping the map's size."""
    if len(_cache) >= _MAX_CACHE_ENTRIES:
        expired = [k for k, (at, _b) in _cache.items() if now - at >= UNKNOWN_TTL_S]
        for stale in expired:
            _cache.pop(stale, None)
        while len(_cache) >= _MAX_CACHE_ENTRIES:
            _cache.pop(next(iter(_cache)), None)
    _cache[key] = (now, brand)


def detect_gateway_brand(
    base_url: Any, *, use_cache: bool = True, timeout: float = PROBE_TIMEOUT_S
) -> Optional[str]:
    """``"9Router"``/``"OmniRoute"`` when the endpoint at *base_url* says so, else None.

    Only loopback/LAN/tailnet endpoints are probed, and the answer is cached per
    origin, so a different base_url is always asked afresh.
    """
    origin = _origin_of(base_url)
    if not origin or not _is_private_endpoint(origin):
        return None
    key = origin.lower()
    now = time.monotonic()
    if use_cache:
        with _cache_lock:
            cached = _cache.get(key)
        if cached is not None:
            ttl = CACHE_TTL_S if cached[1] else UNKNOWN_TTL_S
            if now - cached[0] < ttl:
                return cached[1]
    try:
        brand = _brand_from_manifest(_read_manifest(origin, timeout))
    except (OSError, ValueError, HTTPException):
        # Unreachable, not a manifest, or a manifest this module cannot read: all mean
        # "unnamed", never a guessed brand.
        brand = None
    if use_cache:
        with _cache_lock:
            _remember(key, now, brand)
    return brand



def gateway_label(base_url: Any) -> Optional[str]:
    """``"9Router (localhost:20128)"`` for a recognised gateway, else None.

    The one formatting rule shared by the setup default and the picker row, so the
    name a user is offered is the name they later see in the list.
    """
    brand = detect_gateway_brand(base_url)
    if not brand:
        return None
    origin = _origin_of(base_url) or ""
    host = origin.split("://", 1)[-1]
    return f"{brand} ({host})" if host else brand


def clear_cache() -> None:
    """Forget every verdict (tests, or a gateway replaced under the same URL)."""
    with _cache_lock:
        _cache.clear()

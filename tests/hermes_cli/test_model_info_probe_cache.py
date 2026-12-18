"""`GET /api/model/info` never waits on the context-length probe.

Measured on a phone over a tunnel: the probe to the provider endpoint blew the 5 s budget on every
boot and answered "unknown" anyway, so each boot paid 5 s for nothing. The response now serves a
cached answer or "unknown" and the probe fills the cache behind it.
"""

from __future__ import annotations

import time

import pytest

from hermes_cli.web_routers import models as models_mod


@pytest.fixture(autouse=True)
def _clean_cache():
    with models_mod._model_info_cache_lock:
        models_mod._model_info_cache.clear()
        models_mod._model_info_inflight.clear()
    yield
    with models_mod._model_info_cache_lock:
        models_mod._model_info_cache.clear()
        models_mod._model_info_inflight.clear()


def test_the_response_does_not_wait_for_the_probe(monkeypatch):
    started = []
    release = __import__("threading").Event()

    def slow_probe(*_args, **_kwargs):
        started.append(1)
        release.wait(timeout=10)  # a probe that has not answered yet
        return 200_000

    monkeypatch.setattr(models_mod, "_bounded_context_length_probe", slow_probe)

    began = time.monotonic()
    value = models_mod._cached_context_length_or_probe("m", {}, "https://endpoint.invalid", "p", None)
    elapsed = time.monotonic() - began
    release.set()

    assert value == 0, "no cached answer means unknown, not a wait"
    assert elapsed < 1.0, f"the response waited {elapsed:.2f}s on the probe"
    assert started == [1], "the probe is still kicked off in the background"


def test_the_second_call_uses_the_cache(monkeypatch):
    calls = []

    def probe(*_args, **_kwargs):
        calls.append(1)
        return 200_000

    monkeypatch.setattr(models_mod, "_bounded_context_length_probe", probe)

    key = models_mod._context_length_cache_key("m", "p", "https://endpoint.invalid")
    models_mod._store_context_length(key, 200_000)

    assert models_mod._cached_context_length_or_probe("m", {}, "https://endpoint.invalid", "p", None) == 200_000
    assert calls == [], "a warm cache must not probe"


def test_unknown_is_reported_as_unknown_and_retried_sooner(monkeypatch):
    monkeypatch.setattr(models_mod, "_bounded_context_length_probe", lambda *_a, **_k: 0)
    key = models_mod._context_length_cache_key("m", "p", "")

    models_mod._store_context_length(key, 0)
    assert models_mod._cached_context_length_or_probe("m", {}, "", "p", None) == 0

    # A negative answer ages out faster than a positive one: the endpoint may come back.
    with models_mod._model_info_cache_lock:
        recorded_at, value = models_mod._model_info_cache[key]
        models_mod._model_info_cache[key] = (recorded_at - models_mod._MODEL_INFO_UNKNOWN_TTL_S - 1, value)
    assert models_mod._cached_context_length(key) is None, "the unknown answer is retried after its TTL"

    models_mod._store_context_length(key, 200_000)
    with models_mod._model_info_cache_lock:
        recorded_at, value = models_mod._model_info_cache[key]
        models_mod._model_info_cache[key] = (recorded_at - models_mod._MODEL_INFO_UNKNOWN_TTL_S - 1, value)
    assert models_mod._cached_context_length(key) == 200_000, "a positive answer outlives the unknown TTL"


def test_a_probe_failure_caches_unknown_instead_of_raising(monkeypatch):
    def boom(*_args, **_kwargs):
        raise RuntimeError("probe exploded")

    monkeypatch.setattr(models_mod, "_bounded_context_length_probe", boom)
    key = models_mod._context_length_cache_key("m", "p", "")

    models_mod._start_context_length_probe(key, "m", {}, "", "p", None)
    for _ in range(100):
        if models_mod._cached_context_length(key) is not None:
            break
        time.sleep(0.01)

    assert models_mod._cached_context_length(key) == 0


def test_model_info_reads_capabilities_from_the_selected_profile(tmp_path, monkeypatch):
    from hermes_cli.config import save_config
    from hermes_cli.web_server_profiles import _hermes_home_scope

    config = {"model": {"default": "example-model", "provider": "example-provider"}}
    for name, streaming in (("launch", True), ("selected", False)):
        home = tmp_path / name
        home.mkdir()
        with _hermes_home_scope(home):
            save_config({**config, "model_overrides": {"example-provider": {"example-model": {
                "supports_tools": streaming,
                "supports_json_mode": True,
                "supports_streaming": streaming,
            }}}})

    monkeypatch.setattr("hermes_cli.web_server_profiles._resolve_profile_dir", lambda profile: tmp_path / profile)
    monkeypatch.setattr(models_mod, "_free_tier_pins_main_model", lambda _profile: False)
    monkeypatch.setattr(models_mod, "_cached_context_length_or_probe", lambda *_args: 0)
    with _hermes_home_scope(tmp_path / "launch"):
        info = models_mod.get_model_info("selected")

    assert info["capabilities"]["supports_tools"] is False
    assert info["capabilities"]["supports_json_mode"] is True
    assert info["capabilities"]["supports_streaming"] is False

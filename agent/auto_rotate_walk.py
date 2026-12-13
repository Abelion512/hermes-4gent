"""Auto-rotate fallback walk: probe, per-turn state, and the activation loop.

Extracted from ``agent.chat_completion_helpers``; that module keeps
``try_activate_fallback`` as its public entry (thin forwarder) plus the
legacy candidate-skip/bind helpers this walk calls. ``auto_rotate=False``
keeps the exact legacy loop in :func:`try_activate_fallback`.
"""

from __future__ import annotations

import logging
import math
import time
from dataclasses import dataclass, field
from types import SimpleNamespace
from typing import Any

import hermes_time
from agent.error_classifier import FailoverReason

logger = logging.getLogger(__name__)

_auto_rotate_probe_failure_logged = False
_auto_rotate_walk_failure_logged = False
_probe_resolution_failure_logged = False
_probe_classify_failure_logged = False


def clear_auto_rotate_stash(agent: Any) -> None:
    """Drop the per-turn classified/needs stash left on ``agent`` (turn-start)."""
    for attr in ("_auto_rotate_last_classified", "_auto_rotate_stashed_needs"):
        if hasattr(agent, attr):
            delattr(agent, attr)


def _consume_auto_rotate_stash(agent: Any) -> tuple[Any, Any]:
    """Take (and clear) this activation's classified/needs stash, once."""
    stashed_classified = getattr(agent, "_auto_rotate_last_classified", None)
    if stashed_classified is not None:
        try:
            delattr(agent, "_auto_rotate_last_classified")
        except AttributeError:
            pass
    stashed_needs = getattr(agent, "_auto_rotate_stashed_needs", None)
    if stashed_needs is not None:
        try:
            delattr(agent, "_auto_rotate_stashed_needs")
        except AttributeError:
            pass
    return stashed_classified, stashed_needs


def _probe_auto_rotate_candidate(fb: dict, fb_provider: str, fb_model: str):
    """One minimal request on a freshly resolved candidate client, BEFORE any
    bind or identity rewrite — the agent route is untouched whatever the
    outcome. Returns ``(usable, route, outcome)``: on success the resolved
    route is handed back for the bind to reuse (one resolution per candidate).
    Router facades (``moa``/``auto``) are not probeable as single models and
    are inconclusive. Only a limit-classified probe failure benches/skips
    (outcome False); transport/auth/config failures prove nothing about the
    bucket (outcome None — caller records nothing, candidate binds, and the
    real call with its pool-rotation/retry ladder decides)."""
    global _probe_resolution_failure_logged, _probe_classify_failure_logged
    if fb_provider in {"moa", "auto"}:
        return True, None, None
    from agent.model_limit_buckets import PROBE_MAX_OUTPUT_TOKENS
    from agent.route_binding import resolve_route_entry_client

    try:
        # raw_codex=True (the bind's own resolution): every wire's client here
        # exposes the chat-completions shim the probe create() uses.
        route = resolve_route_entry_client(fb, fb_provider, fb_model, raw_codex=True)
    except Exception:  # health: allow BLE001 -- probe resolution boundary; logged once, candidate skipped
        if not _probe_resolution_failure_logged:
            _probe_resolution_failure_logged = True
            logger.error(
                "auto-rotate probe resolution failed for %s/%s; skipping candidate",
                fb_provider, fb_model, exc_info=True,
            )
        # Resolution itself failed — the bind would raise the same way; skip.
        return False, None, None
    try:
        if route.client is None:
            return False, None, None
        if getattr(route.client, "chat", None) is None:
            # No chat-completions surface to probe through (native-wire client):
            # inconclusive — bind and let the real call decide.
            return True, route, None
        route.client.chat.completions.create(
            model=route.model, messages=[{"role": "user", "content": "ping"}],
            max_tokens=PROBE_MAX_OUTPUT_TOKENS)
        return True, route, True
    except Exception as exc:  # health: allow BLE001 -- probe failure is classified below; non-limit outcomes are inconclusive
        try:
            from agent.error_classifier import classify_api_error

            verdict = classify_api_error(exc, provider=fb_provider, model=fb_model)
            if verdict.reason in {FailoverReason.rate_limit, FailoverReason.upstream_rate_limit,
                                  FailoverReason.billing, FailoverReason.model_not_found}:
                return False, None, False
        except Exception:  # health: allow BLE001 -- classify failure is inconclusive; logged once, candidate binds
            if not _probe_classify_failure_logged:
                _probe_classify_failure_logged = True
                logger.error(
                    "auto-rotate probe classification failed for %s/%s; "
                    "treating the probe as inconclusive",
                    fb_provider, fb_model, exc_info=True,
                )
        return True, None, None


def _stash_auto_rotate_needs(agent, api_messages, approx_tokens) -> None:
    """Record this turn's vision/context needs from the failing payload, for
    the fallback walk's capability ordering. Called beside learning recording
    in the classified-error handler; never raises into the turn."""
    try:
        vision = False
        for message in api_messages or []:
            if not isinstance(message, dict):
                continue
            content = message.get("content")
            if isinstance(content, list):
                for part in content:
                    if isinstance(part, dict) and part.get("type") in {"image_url", "input_image"}:
                        vision = True
                        break
            if vision:
                break
        tokens = int(approx_tokens) if isinstance(approx_tokens, (int, float)) and approx_tokens > 0 else 0
        agent._auto_rotate_stashed_needs = (vision, tokens)
    except Exception:
        logger.debug("auto-rotate needs stash failed", exc_info=True)


def _auto_rotate_turn_needs(agent, stashed_needs=None) -> tuple[bool, bool, int]:
    """(needs_vision, needs_reasoning, context_tokens) for capability tiers.

    Vision: stashed payload scan, else images natively attached to the active
    user turn (contextvar). Reasoning: the agent's resolved reasoning config
    is enabled. Context floor: stashed payload estimate, else the compressor's
    last real prompt-token reading."""
    vision = False
    context_tokens = 0
    if stashed_needs is not None:
        try:
            vision, context_tokens = bool(stashed_needs[0]), int(stashed_needs[1] or 0)
        except Exception:  # health: allow BLE001 -- malformed stashed needs degrade to no vision/context floor
            vision, context_tokens = False, 0
    if not vision:
        try:
            from tools.vision_tools_history_budget import _native_turn_images

            vision = bool(_native_turn_images.get())
        except Exception:  # health: allow BLE001 -- native-image contextvar best-effort; other need sources still apply
            vision = False
    compressor = getattr(agent, "context_compressor", None)
    if compressor is not None:
        for attr in ("last_prompt_tokens", "last_real_prompt_tokens"):
            value = getattr(compressor, attr, None)
            if isinstance(value, (int, float)) and value > context_tokens:
                context_tokens = int(value)
    context_tokens = max(context_tokens, 0)
    reasoning_config = getattr(agent, "reasoning_config", None)
    needs_reasoning = bool(reasoning_config) and not (
        isinstance(reasoning_config, dict) and reasoning_config.get("enabled") is False
    )
    return vision, needs_reasoning, context_tokens


def _rotation_entry_identity(entry: dict) -> tuple[str, str, str]:
    return (
        str(entry.get("provider") or "").strip().lower(),
        str(entry.get("model") or "").strip().lower(),
        str(entry.get("base_url") or "").strip().rstrip("/").lower(),
    )


def _record_auto_rotate_probe_outcome(key, *, ok: bool, now: float) -> None:
    """Persist a probe outcome PER-MODEL only.

    ``record_probe_outcome`` finds entries per-model -> per-account, so a
    bucket-wide entry would be overwritten (and its bench cleared) by a
    probe_success for one model. Filtering the bucket entry out before the
    transition and writing back only the per-model entry keeps sibling
    benches intact; a probe success therefore also does not rehabilitate a
    ``removed_from_discovery`` flag, which the per-model entry preserves.
    """
    global _auto_rotate_probe_failure_logged
    try:
        from dataclasses import replace

        from agent.model_limit_buckets import (
            learned_entry_id, load_learned_state, record_probe_outcome, save_learned_state,
        )
        entries = load_learned_state()
        bucket_entry_id = learned_entry_id(key, "per-account")
        scoped = {eid: entry for eid, entry in entries.items() if eid != bucket_entry_id}
        updated = record_probe_outcome(scoped, key, ok=ok, now=now)
        per_model_id = learned_entry_id(key, "per-model")
        new_entry = updated.get(per_model_id)
        if new_entry is None:
            return
        if new_entry.bench_scope != "per-model":
            new_entry = replace(new_entry, bench_scope="per-model")
        entries[per_model_id] = new_entry
        save_learned_state(entries)
    except Exception:
        if not _auto_rotate_probe_failure_logged:
            _auto_rotate_probe_failure_logged = True
            logger.error("auto-rotate probe outcome recording failed; degrading to legacy routing",
                         exc_info=True)


def _record_auto_rotate_bucket(agent, bucket_id: str, provider: str, model: str, reset_at) -> None:
    """One terminal-listing record per bucket (provider/model kept from the
    first attempt, reset the latest stated value seen for the bucket)."""
    records = getattr(agent, "_auto_rotate_bucket_records", None)
    # Only a real record list can be appended to; a fake agent may expose a
    # callable under this name (same guard as auto_rotate_bucket_lines).
    if not isinstance(records, list):
        records = agent._auto_rotate_bucket_records = []
    reset = float(reset_at) if isinstance(reset_at, (int, float)) and not isinstance(reset_at, bool) else None
    for record in records:
        if record.get("bucket_id") == bucket_id:
            if reset is not None and (record.get("reset_at") is None or reset > record["reset_at"]):
                record["reset_at"] = reset
            return
    records.append({
        "bucket_id": bucket_id, "provider": str(provider or ""), "model": str(model or ""),
        "reset_at": reset,
    })


def _is_primary_route_entry(agent, entry: dict) -> bool:
    """True when ``entry`` names the route this turn started on (the primary).

    Rotating back onto the primary mid-turn re-runs the provider that just failed
    first and can turn a spent chain into a "success" on the primary's own answer.
    """
    rt = getattr(agent, "_primary_runtime", None)
    if not isinstance(rt, dict) or not rt or not isinstance(entry, dict):
        return False
    if str(rt.get("provider") or "").strip().lower() != str(entry.get("provider") or "").strip().lower():
        return False
    if str(rt.get("model") or "").strip().lower() != str(entry.get("model") or "").strip().lower():
        return False
    return _probe_base_key(rt.get("base_url")) == _probe_base_key(entry.get("base_url"))


def _probe_base_key(base_url: Any) -> str:
    """Endpoint identity for the probe guard: case-folded, no trailing slash or ``/v1``."""
    text = str(base_url or "").strip().rstrip("/").lower()
    return text[:-3].rstrip("/") if text.endswith("/v1") else text


def _probe_is_same_bucket_as_live_route(agent, view) -> bool:
    """True when ``view`` names the provider+base_url the agent is failing on right now."""
    key = getattr(view, "key", None)
    if key is None:
        return False
    live_provider = str(getattr(agent, "provider", "") or "").strip().lower()
    live_base = _probe_base_key(getattr(agent, "base_url", ""))
    cand_provider = str(getattr(key, "provider", "") or "").strip().lower()
    cand_base = _probe_base_key(getattr(key, "base_url", ""))
    if not live_base or not cand_base:
        return False
    return bool(live_provider) and live_provider == cand_provider and live_base == cand_base


def _maybe_probe_candidate(agent, fb: dict, fb_provider: str, fb_model: str, view) -> tuple[bool, Any]:
    """Probe an unknown candidate pre-bind when due. ``(proceed, route)``:
    a failed limit probe blocks the bind (route untouched); every other
    outcome proceeds, reusing the probe's resolved route when present."""
    if view.label != "unknown" or fb_provider in {"moa", "auto"}:
        return True, None
    # The bucket the turn is already talking to just answered with the failure that sent us
    # here; probing it would spend a second request on a route we have live evidence for.
    if _probe_is_same_bucket_as_live_route(agent, view):
        return True, None
    from agent.model_limit_buckets import load_learned_state, probe_due

    probe_now = time.time()
    if not probe_due(view.key, load_learned_state(), probe_now):
        return True, None
    probe_ok, prefetched_route, probe_outcome = _probe_auto_rotate_candidate(
        fb, fb_provider, fb_model)
    if probe_outcome is not None:
        _record_auto_rotate_probe_outcome(view.key, ok=bool(probe_outcome), now=probe_now)
    return probe_ok, prefetched_route


def _fallback_switch_notice(
    agent, reason, cooldown_seconds, *, old_model, old_provider, fb_provider, fb_model,
    auto: bool, view, needs_vision: bool, needs_reasoning: bool, context_tokens: int,
) -> str:
    from agent.fallback_notice import fallback_trigger_text

    notice = (
        f"⚠️ Model fallback: {old_model} via {old_provider} could not respond "
        f"({fallback_trigger_text(agent, reason)}); using {fb_model} via {fb_provider}.")
    if auto and view is not None:
        from agent.model_limit_buckets import capability_tier

        if capability_tier(view.capabilities, needs_vision=needs_vision,
                           needs_reasoning=needs_reasoning,
                           context_tokens=context_tokens) == "degraded":
            notice += f" (reduced capability: {fb_provider}/{fb_model})"
    if cooldown_seconds is not None:
        remaining = max(0, math.ceil(agent._rate_limited_until - hermes_time.deadline_clock()))
        notice += f" Primary retry eligible in ~{remaining} s; recovery is not guaranteed."
    return notice


@dataclass
class _WalkPreparation:
    auto: bool = False
    cfg: Any = None
    config_dict: dict = field(default_factory=dict)
    views_by_index: dict = field(default_factory=dict)
    ordered_indices: list = field(default_factory=list)
    consumed: set = field(default_factory=set)
    needs_vision: bool = False
    needs_reasoning: bool = False
    context_tokens: int = 0
    capped: bool = False


def _load_walk_config() -> tuple[Any, dict, bool]:
    """Auto-rotate config for the walk; any failure degrades to legacy once."""
    global _auto_rotate_walk_failure_logged
    try:
        from hermes_cli.config import load_config

        config_dict = load_config() or {}
        from agent.model_limit_buckets import parse_auto_rotate_config

        raw_cfg = config_dict.get("fallback")
        if not isinstance(raw_cfg, dict) and any(
            key in config_dict for key in ("auto_rotate", "allow_paid_metered", "max_rotations_per_turn", "auto_exclude")
        ):
            raw_cfg = config_dict
        cfg = parse_auto_rotate_config(raw_cfg, config_dict.get("model_overrides"))
        return cfg, config_dict, bool(cfg.auto_rotate)
    except Exception:
        if not _auto_rotate_walk_failure_logged:
            _auto_rotate_walk_failure_logged = True
            logger.error("auto-rotate config unavailable; degrading to legacy fallback walk", exc_info=True)
        return None, {}, False


def _ensure_walk_state(agent, start_index: int) -> tuple[set, bool]:
    """Per-turn walk state on the agent; returns ``(consumed, turn_reset)``.

    Per-turn state reset: turn-start primary restore zeroes _fallback_index
    and clears _fallback_activated (and the live route is the primary again).
    A mid-turn call can also see index 0 (an untried degraded entry sits
    first), but then a fallback is activated and the route is not primary.
    """
    if getattr(agent, "_auto_rotate_tried_bucket_ids", None) is None:
        agent._auto_rotate_tried_bucket_ids = set()
    if getattr(agent, "_auto_rotate_tried_candidate_keys", None) is None:
        agent._auto_rotate_tried_candidate_keys = set()
    if getattr(agent, "_auto_rotate_bucket_by_candidate", None) is None:
        agent._auto_rotate_bucket_by_candidate = {}
    if getattr(agent, "_auto_rotate_activations", None) is None:
        agent._auto_rotate_activations = 0
    if getattr(agent, "_auto_rotate_consumed_indices", None) is None:
        agent._auto_rotate_consumed_indices = set()
    consumed = agent._auto_rotate_consumed_indices
    reset = False
    if start_index == 0 and (agent._auto_rotate_tried_bucket_ids or agent._auto_rotate_tried_candidate_keys):
        from agent.fallback_cooldown import _on_primary_route

        if _on_primary_route(agent) or not getattr(agent, "_fallback_activated", False):
            agent._auto_rotate_tried_bucket_ids.clear()
            agent._auto_rotate_tried_candidate_keys.clear()
            agent._auto_rotate_bucket_by_candidate.clear()
            agent._auto_rotate_consumed_indices.clear()
            agent._auto_rotate_activations = 0
            if getattr(agent, "_auto_rotate_bucket_records", None) is not None:
                agent._auto_rotate_bucket_records = []
            # Leftover stash attributes belong to the prior turn; the
            # consumed locals are discarded by the caller on reset.
            clear_auto_rotate_stash(agent)
            reset = True
    return consumed, reset


def _failed_route_view(agent, reason, reset_at, stashed_classified, config_dict, learned, now):
    """(failed_view, failed_scope) for the route live at walk entry.

    Scope comes solely from ``infer_bench_scope`` over the stashed classified
    error (turn_recovery eager sites), else a synthesized verdict from
    reason/reset only.
    """
    from agent.model_limit_buckets import infer_bench_scope
    from hermes_cli.fallback_config import bucket_view_for_entry

    if stashed_classified is not None:
        failed_classified = stashed_classified
    else:
        failed_classified = SimpleNamespace(
            reason=reason,
            error_context={"reset_at": reset_at} if isinstance(reset_at, (int, float)) else {},
            status_code=None, message="",
        )
    failed_scope = infer_bench_scope(failed_classified)
    failed_view = None
    if str(getattr(agent, "provider", "") or "").strip() and str(getattr(agent, "model", "") or "").strip():
        # The failed route's live resolved base_url/api_key — the same
        # fields record_learning_from_error keys its bench under, so
        # views, writes and this comparison share one namespace.
        failed_view = bucket_view_for_entry(
            {"provider": agent.provider, "model": agent.model,
             "base_url": str(getattr(agent, "base_url", "") or ""),
             "api_key": agent.api_key if isinstance(getattr(agent, "api_key", None), str) else None},
            config=config_dict, learned=learned, curated=False, now=now,
        )
    return failed_view, failed_scope


def _install_discovered_pool(agent, config_dict, learned, now) -> set:
    """Install the discovered pool once per agent session; return curated ids.

    Curated chain (config fallback_providers + whatever init installed)
    first, then build_candidate_chain's ranked discovered segment. Curated
    views keep curated=True (paid honoured); discovered get curated=False
    (paid gate live in the filter).
    """
    curated_ids = getattr(agent, "_auto_rotate_curated_entry_ids", None)
    if not getattr(agent, "_auto_rotate_discovered_installed", False):
        from hermes_cli.fallback_config import (
            build_candidate_chain, discover_credentialed_candidates, get_fallback_chain,
        )

        curated_ids = {_rotation_entry_identity(entry) for entry in agent._fallback_chain}
        curated_ids.update(_rotation_entry_identity(entry) for entry in get_fallback_chain(config_dict))
        built_chain = build_candidate_chain(
            config_dict, discover_credentialed_candidates(config_dict),
            learned=learned, now=now,
        )
        existing_ids = {_rotation_entry_identity(entry) for entry in agent._fallback_chain}
        for entry in built_chain:
            identity = _rotation_entry_identity(entry)
            if identity not in existing_ids:
                agent._fallback_chain.append(entry)
                existing_ids.add(identity)
        agent._auto_rotate_curated_entry_ids = curated_ids
        agent._auto_rotate_discovered_installed = True
    if curated_ids is None:
        curated_ids = {_rotation_entry_identity(entry) for entry in agent._fallback_chain}
    return curated_ids


def _build_ordered_views(
    agent, *, config_dict, learned, now, curated_ids, consumed, start_index,
    failed_view, failed_scope, cfg, needs_vision, needs_reasoning, context_tokens,
) -> tuple[dict, list]:
    from agent.model_limit_buckets import filter_rotation_views, tried_candidate_key
    from hermes_cli.fallback_config import bucket_view_for_entry

    views_by_index: dict[int, Any] = {}
    all_views = []
    for idx in range(start_index, len(agent._fallback_chain)):
        if idx in consumed:
            continue
        view = bucket_view_for_entry(
            agent._fallback_chain[idx], config=config_dict, learned=learned,
            curated=_rotation_entry_identity(agent._fallback_chain[idx]) in curated_ids,
            now=now,
        )
        views_by_index[idx] = view
        all_views.append(view)
    # The failed candidate is always tried at candidate level; its bucket is
    # marked tried only for account/provider-scope failures, so the
    # same-bucket skip survives synthesized per-model scopes on later calls
    # without consuming same-bucket siblings after a per-model failure.
    if failed_view is not None:
        agent._auto_rotate_tried_candidate_keys.add(tried_candidate_key(failed_view.key))
        if failed_scope == "per-account":
            agent._auto_rotate_tried_bucket_ids.add(failed_view.bucket_id)
            # Entry views resolve in the chain-entry namespace, which can
            # differ from the live failed route's namespace; promote the
            # bucket recorded at selection time for this candidate too.
            entry_bucket = agent._auto_rotate_bucket_by_candidate.get(
                (failed_view.key.provider.strip().lower(), failed_view.key.model.strip().lower())
            )
            if entry_bucket:
                agent._auto_rotate_tried_bucket_ids.add(entry_bucket)
        elif failed_scope == "per-provider":
            for view in all_views:
                if view.key.provider.strip().lower() == failed_view.key.provider.strip().lower():
                    agent._auto_rotate_tried_bucket_ids.add(view.bucket_id)

    ordered_views = filter_rotation_views(
        all_views,
        tried_bucket_ids=agent._auto_rotate_tried_bucket_ids,
        tried_candidate_keys=agent._auto_rotate_tried_candidate_keys,
        failed=failed_view, failed_scope=failed_scope, cfg=cfg,
        needs_vision=needs_vision, needs_reasoning=needs_reasoning,
        context_tokens=context_tokens, now=now,
    )
    index_by_view_id = {id(view): idx for idx, view in views_by_index.items()}
    return views_by_index, [index_by_view_id[id(view)] for view in ordered_views]


# Failure reasons that make auto-rotate worthwhile: the quota wall is about this route, not this
# request, so another bucket may answer. Everything else keeps the legacy chain.
_AUTO_ROTATE_REASONS = frozenset({
    FailoverReason.rate_limit,
    FailoverReason.upstream_rate_limit,
    FailoverReason.billing,
})


def _is_wrapped_output_cap(classified: Any) -> bool:
    """True when the classified error is an output-cap rejection (often wrapped as a 429)."""
    from agent.model_limit_buckets import is_output_cap_rejection

    return is_output_cap_rejection(classified)


def _prepare_auto_rotate_walk(
    agent, *, reason, reset_at, stashed_classified, stashed_needs, start_index: int,
) -> _WalkPreparation:
    """Walk preparation (auto_rotate=False ⇒ exact legacy loop preparation)."""
    global _auto_rotate_walk_failure_logged
    cfg, config_dict, auto = _load_walk_config()
    prep = _WalkPreparation(
        auto=False, cfg=cfg, config_dict=config_dict,
        ordered_indices=list(range(start_index, len(agent._fallback_chain))),
    )
    if not auto:
        return prep
    # Narrow scope by decision: auto-rotate exists for quota walls. A format, transient-auth or
    # other non-limit failure keeps the legacy curated-chain walk — rotating providers cannot fix
    # a deterministic request shape, and a transient throttle is retried on the same route.
    if reason not in _AUTO_ROTATE_REASONS:
        return prep
    # A relay-wrapped output-cap 429 is a deterministic request-shape problem: the max_tokens
    # clamp fixes it in one retry, and no other bucket changes the answer.
    if _is_wrapped_output_cap(stashed_classified):
        return prep
    # A confirmed model lock empties the chain on purpose (the gateway builds a locked agent
    # with fallback_model=None). Discovery must not refill it: a locked session is served by
    # its locked route or it fails, never by another provider.
    if getattr(agent, "_fallback_locked", False):
        return prep
    consumed, reset = _ensure_walk_state(agent, start_index)
    prep.consumed = consumed
    prep.auto = True
    if reset:
        # Stash consumed at entry predates this turn's reset: discard it
        # so a stale scope/needs pair cannot steer an unrelated walk.
        stashed_classified = None
        stashed_needs = None
    if cfg.max_rotations_per_turn > 0 and agent._auto_rotate_activations >= cfg.max_rotations_per_turn:
        prep.capped = True
        return prep
    try:
        from agent.model_limit_buckets import load_learned_state

        now = time.time()
        learned = load_learned_state()
        failed_view, failed_scope = _failed_route_view(
            agent, reason, reset_at, stashed_classified, config_dict, learned, now,
        )
        if failed_view is not None:
            _record_auto_rotate_bucket(
                agent, failed_view.bucket_id, failed_view.key.provider, failed_view.key.model,
                reset_at if isinstance(reset_at, (int, float)) else failed_view.reset_at,
            )
        curated_ids = _install_discovered_pool(agent, config_dict, learned, now)
        needs_vision, needs_reasoning, context_tokens = _auto_rotate_turn_needs(agent, stashed_needs)
        views_by_index, ordered_indices = _build_ordered_views(
            agent, config_dict=config_dict, learned=learned, now=now,
            curated_ids=curated_ids, consumed=consumed, start_index=start_index,
            failed_view=failed_view, failed_scope=failed_scope, cfg=cfg,
            needs_vision=needs_vision, needs_reasoning=needs_reasoning,
            context_tokens=context_tokens,
        )
        prep.views_by_index = views_by_index
        prep.ordered_indices = ordered_indices
        prep.needs_vision = needs_vision
        prep.needs_reasoning = needs_reasoning
        prep.context_tokens = context_tokens
        return prep
    except Exception:
        if not _auto_rotate_walk_failure_logged:
            _auto_rotate_walk_failure_logged = True
            logger.error("auto-rotate walk preparation failed; degrading to legacy fallback walk",
                         exc_info=True)
        prep.auto = False
        prep.capped = False
        prep.views_by_index = {}
        prep.consumed = set()
        prep.needs_vision = prep.needs_reasoning = False
        prep.context_tokens = 0
        prep.ordered_indices = list(range(start_index, len(agent._fallback_chain)))
        return prep


def try_activate_fallback(agent, reason: FailoverReason | None = None, reset_at=None) -> bool:
    """Switch to the next fallback model/provider in the chain; False when exhausted. Swaps client,
    model slug and provider in place so the retry loop continues on the new backend; client
    construction goes through resolve_provider_client (no duplicated provider→key mappings)."""
    from agent.chat_completion_helpers import (
        _fallback_entry_key, _log_fallback_activated, _reset_stale_streak,
        _should_skip_fallback_candidate, rewrite_prompt_model_identity,
    )
    from agent.fallback_cooldown import (
        _arm_rate_limit_cooldown, _fallback_chain_exhausted, switch_deferred_by_reset,
    )
    from agent.fallback_notice import announce_fallback_switch
    from agent.model_limit_buckets import tried_candidate_key

    # Consume the eager site's classified stash once, here, so an early return
    # below can never leak a stale scope into a later failure's walk.
    _stashed_classified, _stashed_needs = _consume_auto_rotate_stash(agent)
    if switch_deferred_by_reset(agent, reason, reset_at):
        return False
    cooldown_seconds = _arm_rate_limit_cooldown(agent, reason, reset_at=reset_at)

    # ── Auto-rotate walk preparation (auto_rotate=False ⇒ exact legacy loop) ──
    start_index = agent._fallback_index
    prep = _prepare_auto_rotate_walk(
        agent, reason=reason, reset_at=reset_at,
        stashed_classified=_stashed_classified, stashed_needs=_stashed_needs,
        start_index=start_index,
    )
    auto = prep.auto
    views_by_index = prep.views_by_index
    ordered_indices = prep.ordered_indices
    consumed = prep.consumed
    needs_vision = prep.needs_vision
    needs_reasoning = prep.needs_reasoning
    turn_context_tokens = prep.context_tokens
    if prep.capped:
        return _fallback_chain_exhausted(agent, reason)

    def _sync_fallback_index() -> None:
        idx = start_index
        while idx < len(agent._fallback_chain) and idx in consumed:
            idx += 1
        agent._fallback_index = idx

    for fb_index in ordered_indices:
        fb = agent._fallback_chain[fb_index]
        if not auto:
            agent._fallback_index = fb_index + 1
        fb_key = _fallback_entry_key(fb)
        if getattr(agent, "_unavailable_fallback_keys", None) is None:
            agent._unavailable_fallback_keys = set()
        unavailable = agent._unavailable_fallback_keys
        fb_provider = (fb.get("provider") or "").strip().lower()
        fb_model = (fb.get("model") or "").strip()
        view = views_by_index.get(fb_index) if auto else None
        if auto and _is_primary_route_entry(agent, fb):
            consumed.add(fb_index)
            _sync_fallback_index()
            continue
        if _should_skip_fallback_candidate(agent, fb, fb_key, fb_provider, fb_model, unavailable):
            if auto:
                consumed.add(fb_index)
                _sync_fallback_index()
            continue
        if auto and view is not None:
            # Candidate-level tried always; bucket-level tried is recorded
            # only when a later failure scopes per-account/per-provider.
            agent._auto_rotate_tried_candidate_keys.add(tried_candidate_key(view.key))
            agent._auto_rotate_bucket_by_candidate[
                (view.key.provider.strip().lower(), view.key.model.strip().lower())
            ] = view.bucket_id
            _record_auto_rotate_bucket(agent, view.bucket_id, fb_provider, fb_model, view.reset_at)
            consumed.add(fb_index)
            _sync_fallback_index()

        # Probe pre-bind on a freshly resolved client: a failed probe leaves
        # the agent route/client/prompt identity exactly as they were. A
        # successful probe's route is reused for the bind (one resolution).
        # Only a candidate the user listed is probed: a probe is a real request,
        # and a turn's failure path must never open a socket to an endpoint that
        # came from discovery alone (`hermes fallback check --live` is where
        # discovered candidates are probed).
        prefetched_route = None
        if auto and view is not None and getattr(view, "curated", False):
            proceed, prefetched_route = _maybe_probe_candidate(agent, fb, fb_provider, fb_model, view)
            if not proceed:
                continue

        try:
            from agent.route_binding import bind_route_entry
            bound = bind_route_entry(agent, fb, fb_provider, fb_model,
                                     prefetched_route=prefetched_route)
            if bound is None:
                logger.warning("Fallback to %s failed: provider not configured", fb_provider)
                unavailable.add(fb_key)
                continue
            old_model, old_provider = bound
            fb_model = agent.model  # normalized by the binder
            rewrite_prompt_model_identity(agent, fb_model, fb_provider)

            notice = _fallback_switch_notice(
                agent, reason, cooldown_seconds,
                old_model=old_model, old_provider=old_provider,
                fb_provider=fb_provider, fb_model=fb_model, auto=auto, view=view,
                needs_vision=needs_vision, needs_reasoning=needs_reasoning,
                context_tokens=turn_context_tokens,
            )
            announce_fallback_switch(agent, notice)
            # ``_fallback_activated`` is also reused by `/model --once` restoration; separate
            # provenance so the restore path only emits a recovery notice after a real fallback.
            agent._provider_fallback_active = True
            agent._provider_fallback_route = (str(fb_model), str(fb_provider))
            _log_fallback_activated(agent, reason, old_model, old_provider, fb_model, fb_provider)
            from hermes_cli.observability.shared_metrics_events import record_fallback
            record_fallback(from_provider=old_provider, to_provider=fb_provider, reason=reason)
            # The stale-call streak measured the OLD provider; carrying it over would
            # short-circuit the fresh fallback before its first stream attempt.
            _reset_stale_streak(agent)
            from agent.native_compaction import resolve_native_compaction_capabilities
            agent.runtime_capabilities = resolve_native_compaction_capabilities(
                model=agent.model, base_url=agent.base_url, provider=fb_provider, is_codex_backend=fb_provider == "openai-codex")
            if auto:
                agent._auto_rotate_activations += 1
                _sync_fallback_index()
            return True
        except Exception as e:  # health: allow BLE001 -- per-candidate activation boundary; logged, next candidate tried
            if fb_provider == "nous":
                unavailable.add(fb_key)
            logger.error("Failed to activate fallback %s: %s", fb_model, e)
            continue  # try next in chain
    if auto:
        _sync_fallback_index()
    return _fallback_chain_exhausted(agent, reason)

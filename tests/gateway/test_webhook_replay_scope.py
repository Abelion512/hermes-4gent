"""Webhook replay/credential invariants that the durable ledger does not cover (PR #106742 security lane)."""
import asyncio
import base64
import hashlib
import hmac
import json
import time
from unittest.mock import MagicMock

import pytest
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from gateway.config import PlatformConfig
from gateway.platforms.base import SendResult
from gateway.platforms.webhook import WebhookAdapter


def _adapter(routes):
    return WebhookAdapter(PlatformConfig(enabled=True, extra={"host": "127.0.0.1", "port": 0, "routes": routes}))


def test_adding_a_dynamic_route_keeps_the_adapter_credential():
    """An unrelated hot-reloaded subscription must not re-key the connector of admitted deliveries."""
    from gateway.run import GatewayRunner
    a = _adapter({"victim": {"secret": "v", "prompt": "x"}})
    before = GatewayRunner._adapter_credential_fingerprint(a)
    a._dynamic_routes = {"agent-made": {"secret": "n", "prompt": "y"}}
    a._routes = {**a._dynamic_routes, **a._static_routes}
    assert GatewayRunner._adapter_credential_fingerprint(a) == before


def _hex(secret, data):
    return hmac.new(secret.encode(), data, hashlib.sha256).hexdigest()


_WHSEC_KEY = b"k" * 24


def _family_headers(family, body, ts):
    """Headers a sender of *family* signs *body* with (secret ``s``), no delivery id header."""
    if family == "v2":
        return {"X-Webhook-Signature-V2": _hex("s", ts.encode() + b"." + body), "X-Webhook-Timestamp": ts}
    if family == "github":
        return {"X-Hub-Signature-256": "sha256=" + _hex("s", body), "X-GitHub-Event": "issues"}
    if family == "linear":
        return {"Linear-Signature": _hex("s", body)}
    if family == "gitlab":
        return {"X-Gitlab-Token": "s", "X-Gitlab-Event": "Push Hook", "webhook-timestamp": ts}
    sig = base64.b64encode(hmac.new(_WHSEC_KEY, b"msg_1." + ts.encode() + b"." + body, hashlib.sha256).digest())
    return {"svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": "v1," + sig.decode()}


def _secret(family):
    return "whsec_" + base64.b64encode(_WHSEC_KEY).decode() if family == "standard" else "s"


async def _cron_runs(family, requests):
    """POST each ``(body, headers)`` to a signed cron_job route through the real handler; the runs fired."""
    a = _adapter({"r": {"secret": _secret(family), "prompt": "x", "cron_job": "job1"}})
    fired = []
    a._handle_cron_trigger = lambda *args, **kw: (fired.append(args[4]),
                                                 web.json_response({"status": "accepted"}, status=202))[1]
    app = web.Application()
    app.router.add_post("/webhooks/{route_name}", a._handle_webhook)
    async with TestClient(TestServer(app)) as c:
        for body, headers in requests:
            response = await c.post("/webhooks/r", data=body, headers={**headers, "Content-Type": "application/json"})
            assert response.status in (200, 202), await response.text()
    return fired


@pytest.mark.asyncio
@pytest.mark.parametrize("family, id_header", [
    ("v2", "X-Request-ID"), ("github", "X-GitHub-Delivery"), ("linear", "X-Request-ID"),
    ("gitlab", "webhook-id"), ("standard", "X-GitHub-Delivery"), ("standard", "webhook-id")])
async def test_signed_request_resent_under_a_fresh_id_header_runs_once(family, id_header):
    """The id header is not covered by the signature, so changing it must not make the same signed
    request a new delivery; the identity comes from what the authenticated scheme signs."""
    body, ts = b'{"k":1}', str(int(time.time()))
    signed = _family_headers(family, body, ts)
    fired = await _cron_runs(family, [(body, {**signed, id_header: delivery}) for delivery in ("A", "B", "C")])
    assert len(fired) == 1, fired


@pytest.mark.asyncio
@pytest.mark.parametrize("family", ["v2", "github", "linear", "gitlab", "standard"])
async def test_provider_redelivery_is_still_a_duplicate_and_distinct_events_still_run(family):
    ts = str(int(time.time()))
    first, second = b'{"k":1}', b'{"k":2}'
    first_headers = {**_family_headers(family, first, ts), "X-GitHub-Delivery": "D1"}
    second_headers = _family_headers(family, second, ts)
    if family == "standard":  # a Standard Webhooks sender gives every event its own signed message id
        sig = base64.b64encode(hmac.new(_WHSEC_KEY, b"msg_2." + ts.encode() + b"." + second, hashlib.sha256).digest())
        second_headers = {"svix-id": "msg_2", "svix-timestamp": ts, "svix-signature": "v1," + sig.decode()}
    fired = await _cron_runs(family, [(first, first_headers), (first, first_headers),
                                      (second, {**second_headers, "X-GitHub-Delivery": "D2"})])
    assert len(fired) == 2 and len(set(fired)) == 2, fired


@pytest.mark.asyncio
async def test_v2_identity_is_the_signed_timestamp_and_body():
    """Generic V2 signs ``<timestamp>.<body>``: the same body signed at another time is another delivery,
    and the exact signed pair stays one delivery. All three share one X-Request-ID, so only the signed
    timestamp tells the first two apart (the parametrized test above covers a changed id header)."""
    body, now = b'{"k":1}', int(time.time())
    first, later = _family_headers("v2", body, str(now)), _family_headers("v2", body, str(now - 5))
    fired = await _cron_runs("v2", [(body, {**first, "X-Request-ID": "A"}), (body, {**later, "X-Request-ID": "A"}),
                                    (body, {**first, "X-Request-ID": "A"})])
    assert len(fired) == 2, fired


def _cross_family_requests(direction):
    """One captured HMAC, presented under Standard/Svix and Linear spellings in both directions."""
    timestamp = str(int(time.time()))
    body = b'{"text":"same signed event"}'
    signed = b"msg_1." + timestamp.encode() + b"." + body
    digest = hmac.new(b"s", signed, hashlib.sha256).digest()
    standard = {"svix-id": "msg_1", "svix-timestamp": timestamp,
                "svix-signature": "v1," + base64.b64encode(digest).decode()}
    linear = {"linear-signature": digest.hex()}
    if direction == "standard-to-linear":
        return [(body, standard), (signed, linear)]
    return [(signed, linear), (body, standard)]


async def _cross_family_effects(mode, requests, *, overlap=False, restart=False):
    route = {"secret": "s", "prompt": "{text}"}
    effects = []
    if mode == "cron":
        route["cron_job"] = "routine"
    elif mode == "deliver":
        route.update(deliver_only=True, deliver="log")
    else:
        route["coalesce"] = {"key": "text", "window_seconds": 60}

    def make_adapter():
        adapter = _adapter({"r": route})
        if mode == "cron":
            def trigger(*args):
                effects.append(args[4])
                return web.json_response({"status": "accepted"}, status=202)
            adapter._handle_cron_trigger = trigger
        elif mode == "deliver":
            async def deliver(_prompt, _delivery):
                effects.append("delivered")
                return SendResult(success=True)
            adapter._direct_deliver = deliver
        else:
            def enqueue(**event):
                effects.append(event["delivery_id"])
                return True
            adapter._coalescer.enqueue = enqueue
        return adapter

    def request(body, headers):
        req = MagicMock()
        req.headers = headers
        req.content_length = len(body)
        req.match_info = {"route_name": "r"}
        req.method = "POST"

        async def read():
            return body
        req.read = read
        return req

    adapter = make_adapter()
    if restart:
        first = await adapter._handle_webhook(request(*requests[0]))
        adapter = make_adapter()  # the second request must match the persistent alias, not memory
        second = await adapter._handle_webhook(request(*requests[1]))
        responses = [first, second]
    else:
        calls = [adapter._handle_webhook(request(body, headers)) for body, headers in requests]
        responses = await asyncio.gather(*calls) if overlap else [await call for call in calls]
    return effects, responses


@pytest.mark.asyncio
@pytest.mark.parametrize("direction", ["standard-to-linear", "linear-to-standard"])
@pytest.mark.parametrize("mode", ["deliver", "cron", "coalesce"])
async def test_cross_family_relabel_cannot_repeat_a_non_durable_effect(direction, mode):
    """Two header spellings for the same authenticated bytes claim one replay identity and aliases."""
    effects, responses = await _cross_family_effects(mode, _cross_family_requests(direction))

    assert responses[0].status in (200, 202)
    assert responses[1].status == 200
    assert json.loads(responses[1].body)["status"] == "duplicate"
    assert len(effects) == 1


@pytest.mark.asyncio
async def test_overlapping_cross_family_relabels_claim_the_effect_once():
    """Alias lookup and its receipt claim are atomic with the direct effect's admission."""
    effects, responses = await _cross_family_effects(
        "deliver", _cross_family_requests("standard-to-linear"), overlap=True)

    assert sorted(response.status for response in responses) == [200, 200]
    assert sum(json.loads(response.body)["status"] == "duplicate" for response in responses) == 1
    assert len(effects) == 1


@pytest.mark.asyncio
async def test_cross_family_alias_survives_an_adapter_restart():
    effects, responses = await _cross_family_effects(
        "deliver", _cross_family_requests("standard-to-linear"), restart=True)

    assert responses[0].status == 200
    assert json.loads(responses[1].body)["status"] == "duplicate"
    assert len(effects) == 1


@pytest.mark.asyncio
async def test_standard_deliveries_with_one_body_but_distinct_signed_ids_both_run():
    """The signed-content alias never degrades into body-only Standard deduplication."""
    timestamp = str(int(time.time()))
    body = b'{"text":"a repeated provider payload"}'
    requests = []
    for msg_id in ("msg_1", "msg_2"):
        signed = msg_id.encode() + b"." + timestamp.encode() + b"." + body
        signature = base64.b64encode(hmac.new(b"s", signed, hashlib.sha256).digest()).decode()
        requests.append((body, {"svix-id": msg_id, "svix-timestamp": timestamp,
                                "svix-signature": "v1," + signature}))

    effects, responses = await _cross_family_effects("deliver", requests)

    assert [response.status for response in responses] == [200, 200]
    assert len(effects) == 2

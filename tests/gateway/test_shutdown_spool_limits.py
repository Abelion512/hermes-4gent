"""Recovery must decode spool payloads one at a time, not the whole backlog at once.

The contract this file pins is concurrency, not bytes: ``recover_pending_to_db`` may hold the
payload it is replaying plus the next one it is decoding for the ordering pass, and nothing more.
That number must not grow when the backlog grows.

Byte ceilings are kept only as a runaway net. Measured peaks under pytest move by an order of
magnitude between runs on identical code (harness state, allocator, tracemalloc bookkeeping), so a
tight byte assertion fails for reasons that have nothing to do with recovery.
"""

import json as _json
import tracemalloc
import weakref
from pathlib import Path

import pytest

from gateway import shutdown_flush

_PAYLOAD_BYTES = 256 * 1024
#: One replayed payload plus one decoded for ordering. Not a byte budget: the point is that this
#: number is constant in the backlog, which the assertions below check directly.
_MAX_CONCURRENT_PAYLOADS = 2
#: Runaway net only (see module docstring). Generous on purpose.
_BYTE_CEILING = 96 * 1024 * 1024


class _DecodedPayload(dict):
    """dict subclass, so a decoded payload can be weak-referenced and counted while alive."""


class _DecodedSequence(list):
    """list subclass, so a decoded JSON array is counted on the same terms as a dict payload."""


class _ConcurrencyProbe:
    """Counts decoded payloads that are alive at the same time.

    Every value the proxy hands back is counted, not just the dicts: a recovery pass
    that held a decoded JSON array (or any other non-dict payload) used to be invisible
    to the bound. Containers are tracked by weak reference, because they are the only
    shape recovery can hold on to. JSON scalars cannot be weak-referenced and small ones
    are interned, so their lifetime is not observable; they are counted as decoded
    (``decoded``) rather than as live.
    """

    def __init__(self) -> None:
        self.live = 0
        self.peak = 0
        self.decoded = 0
        self._refs: list = []

    def track(self, payload):
        self.decoded += 1
        if isinstance(payload, dict):
            tracked = _DecodedPayload(payload)
        elif isinstance(payload, list):
            tracked = _DecodedSequence(payload)
        else:
            return payload
        self.live += 1
        self.peak = max(self.peak, self.live)
        self._refs.append(weakref.ref(tracked, self._released))
        return tracked

    def _released(self, _ref) -> None:
        self.live -= 1


class _JsonProxy:
    """Stand-in for the module's ``json`` so every decode inside recovery goes through the probe."""

    def __init__(self, probe: _ConcurrencyProbe) -> None:
        self._probe = probe

    def __getattr__(self, name):
        return getattr(_json, name)

    def loads(self, *args, **kwargs):
        return self._probe.track(_json.loads(*args, **kwargs))


def _recover(spool_dir: Path, monkeypatch: pytest.MonkeyPatch, backlog: int):
    """Spool ``backlog`` payloads, recover them, and return (recovered, peak live, peak bytes)."""
    spool_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(shutdown_flush, "_get_flush_dir", lambda: spool_dir)
    content = "x" * _PAYLOAD_BYTES
    for seq in range(backlog):
        shutdown_flush.spool_dropped_transcript_message(
            "sess", {"role": "user", "content": content, "timestamp": seq},
        )

    probe = _ConcurrencyProbe()
    monkeypatch.setattr(shutdown_flush, "json", _JsonProxy(probe))

    class Messages:
        def append(self, session_id: str, message) -> None:
            assert message.content == content

    class Sink:
        messages = Messages()

    tracemalloc.start()
    try:
        recovered = shutdown_flush.recover_pending_to_db(Sink())
        peak_bytes = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()

    assert not list(spool_dir.glob("*.json"))
    return recovered, probe.peak, peak_bytes


def test_probe_counts_every_decoded_value() -> None:
    """A non-dict payload must not slip past the probe uncounted.

    ``track`` used to return every non-dict value untouched, so a recovery pass that
    held a decoded JSON array was invisible to the concurrency bound.
    """
    probe = _ConcurrencyProbe()
    held = [probe.track(value) for value in ({"a": 1}, [1, 2], "text", 7, None, True)]
    assert probe.decoded == 6
    assert probe.live == 2, "both containers are alive and counted; scalars are not trackable"
    assert probe.peak == 2
    del held
    assert probe.live == 0


@pytest.mark.parametrize("body", ["[1, 2, 3]", '"just a string"', "42", "null", "true"])
def test_malformed_spool_payloads_are_counted_and_skipped(tmp_path, monkeypatch, body: str) -> None:
    """Unusable spool files are decoded through the probe and never replayed.

    The probe has to see these too: they are decoded payloads like any other, and a
    recovery pass that kept them alive would otherwise stay under the bound.
    """
    spool_dir = tmp_path / "malformed"
    spool_dir.mkdir(parents=True)
    files = 8
    for seq in range(files):
        (spool_dir / f"pending-{seq:02d}.json").write_text(body, encoding="utf-8")
    monkeypatch.setattr(shutdown_flush, "_get_flush_dir", lambda: spool_dir)
    probe = _ConcurrencyProbe()
    monkeypatch.setattr(shutdown_flush, "json", _JsonProxy(probe))
    # Every skipped file logs a warning; pytest keeps the log record, and the record keeps the
    # exception, whose traceback keeps the decoded payload alive. That is the harness holding a
    # payload, not recovery, so it must not show up in the peak measured here.
    monkeypatch.setattr(shutdown_flush.logger, "disabled", True)

    class Messages:
        @staticmethod
        def append(session_id, message) -> None:
            raise AssertionError("a malformed payload must never be replayed")

    class Sink:
        messages = Messages()

    assert shutdown_flush.recover_pending_to_db(Sink()) == 0
    # Two decodes per file: the ordering peek and then the replay attempt. Both must
    # go through the probe, or a non-dict payload would be held without being counted.
    assert probe.decoded == 2 * files, "every decoded payload goes through the probe"
    assert probe.peak <= _MAX_CONCURRENT_PAYLOADS
    assert len(list(spool_dir.glob("*.json"))) == files, "unusable spool files are kept, not deleted"


@pytest.mark.parametrize("backlog", [24, 48])
def test_recovery_decodes_payloads_one_at_a_time(tmp_path, monkeypatch, backlog: int) -> None:
    recovered, peak_live, peak_bytes = _recover(tmp_path / f"backlog-{backlog}", monkeypatch, backlog)
    assert recovered == backlog
    assert peak_live <= _MAX_CONCURRENT_PAYLOADS, (
        f"recovery held {peak_live} decoded payloads at once with a {backlog}-file backlog"
    )
    assert peak_bytes < _BYTE_CEILING, f"recovery retained {peak_bytes} bytes"


def test_recovery_payload_memory_does_not_scale_with_backlog(tmp_path, monkeypatch) -> None:
    """Doubling the backlog must not raise the number of payloads decoded at once."""
    small = _recover(tmp_path / "small", monkeypatch, 24)
    large = _recover(tmp_path / "large", monkeypatch, 48)
    assert small[0] == 24 and large[0] == 48
    assert small[1] <= _MAX_CONCURRENT_PAYLOADS and large[1] <= _MAX_CONCURRENT_PAYLOADS
    assert large[1] == small[1], (
        f"concurrent decoded payloads grew with the backlog: {small[1]} at 24 files, "
        f"{large[1]} at 48 files"
    )
    assert small[2] < _BYTE_CEILING and large[2] < _BYTE_CEILING


def test_same_second_shutdown_slot_precedes_overflow(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    from types import SimpleNamespace
    from unittest.mock import MagicMock

    monkeypatch.setattr(shutdown_flush, "_get_flush_dir", lambda: tmp_path)
    monkeypatch.setattr(shutdown_flush.time, "time", lambda: 100)
    names = iter(["zzz", "aaa", "bbb"])
    monkeypatch.setattr(shutdown_flush.uuid, "uuid4", lambda: SimpleNamespace(hex=next(names)))
    assert shutdown_flush.flush_pending_to_file({"session": {"text": "A", "session_id": "sess"}}) == 1
    assert shutdown_flush.flush_overflow_to_file({"session": [
        {"text": "B", "session_id": "sess"}, {"text": "C", "session_id": "sess"},
    ]}) == 2
    store = MagicMock()
    assert shutdown_flush.recover_pending_to_db(store) == 3
    assert [call.args[1].content for call in store.messages.append.call_args_list] == ["A", "B", "C"]
    assert not list(tmp_path.glob("*.json"))

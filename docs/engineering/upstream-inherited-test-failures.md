# Test failures inherited from upstream

Every failure below happens in a test file that is **byte-identical to upstream**
`NousResearch/hermes-agent` at `b15b1618534a3ae6ae334320a86e7e1141fc865e` (merged here in
`4ec38df8b7`), and it reproduces on a pristine upstream checkout of that commit. It is not a
fork-side regression, and no fork-side patch should paper over it: the fix belongs upstream.

This file exists for the same reason `upstream-codeql-alerts.md` does. GitHub Issues is disabled
in this repository, so a red lane that is upstream's own bug is recorded here instead of being
silenced with a skip, and the record survives the next reconcile.

Method: check out `b15b161853` in a clean worktree, `uv sync --frozen --group dev`, then run the
test with the same selection CI uses. A failure there is upstream's, because none of this fork's
commits are in that tree.

## `tests/acp_adapter/test_gateway_editor_wire.py`

| Where | CI symptom | Local, pristine upstream `b15b161853` | Local, this fork `f223b33a` |
|---|---|---|---|
| `test_acp_load_from_another_folder_moves_the_session_there` | 3 fixture ERRORs in the Python tests shard | `TimeoutError` after 47.3s | `TimeoutError` after 49.6s |

The test never reaches an assertion: the fixture waits for the ACP editor wire to answer and the
wait expires (`asyncio.timeouts` raising `TimeoutError`). The same test, the same error, on
upstream's own tree, so this is an upstream bug in the ACP adapter or its fixture, not slowness
on our runner. Raising a timeout would not fix it, which is why this one is recorded rather than
adjusted.

Upstream's own CI cannot answer the question either: every `ci.yaml` run in
`NousResearch/hermes-agent` at the time of writing completed with **zero jobs** (push run on
`8852f5a`, PR run on `039343f`, both `failure` with 0 jobs; the rest `action_required` or still
running). The workflow fails to start there, so there is no upstream verdict to compare against.

## `tests/acp_adapter/test_gateway_registry_commands.py`

| Where | CI symptom | Local, pristine upstream `b15b161853` | Local, this fork `f223b33a` |
|---|---|---|---|
| `test_registered_commands_answer_or_refuse_by_name_never_internal_error` | error in the Python tests shard | **failed in 54,42s** (`TimeoutError` on `initialize`) | failed in 50,09s (`TimeoutError` on `initialize`) |

Same family as the row above: the ACP client sends `initialize` and no reply arrives inside the
40s wait in `tests/acp_adapter/test_gateway_sessions.py::rpc`. It fails on upstream's own tree, so
it is upstream's ACP wire to fix, not ours. Raising the timeout here would only lengthen the wait
for a reply that never comes, which is why it is recorded rather than adjusted.

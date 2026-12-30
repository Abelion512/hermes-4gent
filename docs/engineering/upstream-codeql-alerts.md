# Upstream CodeQL alerts (wait-list)

CodeQL alerts that show up on this fork's `main` but live in code inherited from
`NousResearch/hermes-agent`. Upstream owns that code: a fork-only patch would be
rewritten by the next reconcile, so the fork records the alert here and waits for
upstream's fix to arrive through a reconcile PR.

Checked 2026-12-30 against `main`.

## How origin was decided

For each alert, the flagged file was compared byte for byte with
`NousResearch/hermes-agent` at the last commit that touched that path in this fork
(`GET /repos/Abelion512/hermes-4gent/commits?path=...`). An identical file means the
fork made no edit to it, so the flagged code is upstream's. All five alerts below were
first detected in commit `9b0e57a` (Merge branch 'NousResearch:main' into main), the
fork's last upstream sync. Alert numbers are this fork's.

## Open (Critical, 5)

| Alert | Rule | Location | Origin | Upstream status |
|---|---|---|---|---|
| #181 | `py/full-ssrf` | `hermes_cli/web_routers/files.py:646` | upstream, file identical to upstream `4a7b5bcf` (2026-12-26) | no fix in upstream `main` |
| #180 | `py/full-ssrf` | `hermes_cli/web_routers/config_env.py:1187` | upstream, file identical to upstream `d801fdce` (2026-12-27) | fixed in `9f80710a` (2026-12-29) |
| #171 | `py/command-line-injection` | `hermes_cli/web_routers/profiles.py:1341` | upstream, file identical to upstream `62e0d436` (2026-12-27) | no fix in upstream `main` |
| #52 | `py/partial-ssrf` | `plugins/platforms/bluebubbles/adapter.py:605` | upstream, file identical to upstream `80680e48` (2026-12-23) and to upstream `main` | no fix in upstream `main` |
| #51 | `py/partial-ssrf` | `hermes_cli/proxy/server.py:180` | upstream, file identical to upstream `3fd793d4` (2026-12-10), 5 lines behind upstream `main` | no fix in upstream `main` |

### Notes

- **#181** `_media_proxy_get` fetches a CDN URL for `/api/media/proxy` and re-checks every
  redirect hop against `_MEDIA_PROXY_ALLOWED_HOSTS` before following it. The initial URL is
  allowlist-checked in `proxy_remote_media` before the call. CodeQL does not model the
  allowlist, so it reports the request as fully user controlled. Not dismissed: the allowlist
  covers the initial URL and each redirect hop, but that has not been verified against every
  hop CodeQL traces, so the alert stays open until upstream fixes it.
- **#180** `_probe_openai_compatible_models` GETs `{base}/models` on a user-entered endpoint.
  Upstream fixed this class on 2026-12-29 in `9f80710a` ("fix(dashboard): never send an
  endpoint test to a cloud metadata service"): a request hook refuses cloud metadata hosts
  on the open connection, with `utils/url_safety.py` and tests. The fork predates that
  commit, so this row clears when reconcile PR #45 (draft, head `b3705a3a`, 2026-12-30) lands.
- **#171** is a command-line injection alert (CWE-78/CWE-88), not SSRF. The Linux terminal
  spawn in the profile launch route passes a user command to `subprocess.Popen` after a
  `which` check. The same code is in upstream `main`.
- **#52** is the BlueBubbles attachment download: the attachment GUID is URL-quoted and
  `.`/`..` are refused, which CodeQL still reports as partial SSRF.
- **#51** is the CLI proxy's forward path (`session.request(request.method, upstream_url, ...)`).
  The proxy is token-gated and forwards to the configured upstream, which CodeQL does not model.

## How a row leaves this list

A reconcile that brings in upstream's fix removes its row. Nothing here is patched in the
fork, and nothing here is dismissed by hand: the alert stays open until the fixed code lands,
so it doubles as a reminder that the reconcile is pending.

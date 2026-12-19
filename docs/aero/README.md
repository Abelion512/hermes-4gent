# Aero port parity evidence

`p1-parity-1280-390.png` is the Aero renderer running from this repository's own
plugin sources: the twelve `::ui` kinds and one `::visualcard`, rendered at a
1280px and a 390px viewport and placed side by side.

How it was produced (no app chrome, no host state beyond a stub):

1. Bundle the ported entry with esbuild, aliasing `@hermes/plugin-sdk` to a stub
   that exports `TRANSCRIPT_DIRECTIVE_AREA`, `host` and `haptic`, and rendering
   each documented directive example from the Stellarium `docs/DIRECTIVES.md`
   through the registered `render` functions:

   ```
   ./node_modules/.bin/esbuild entry.jsx --bundle --format=esm --outfile=bundle.js \
     --loader:.mjs=js --jsx=automatic --alias:@hermes/plugin-sdk=./sdk-stub.js
   ```

2. Load the page in headless Chromium at 1280x900 and 390x844 (device scale 2)
   and take a full-page screenshot of each.

Both runs reported zero page errors and zero empty cards. The card CSS is the
plugin's own, so the page needs no application stylesheet.

## The chat's cards, drawn by OpenUI

`::ui` answers reach the transcript as data (`directive-contract.json`). Since 18 Dec
the app draws them through `@openuidev/intelligent-ui-library` — the same package,
and the same ported programs, as the gallery — instead of the baseline's own
components:

- `apps/desktop/src/plugins/aero/openui-chat.ts` reads a directive into the card's
  data and writes the OpenUI Lang program for it, one builder per kind. It is pure:
  no package import, so a build without the packages still compiles and the
  flag-off path never fetches them.
- `apps/desktop/src/plugins/aero/openui-chat-surface.tsx` draws that program and
  keeps the baseline card as the fallback: a kind with no program, a chunk that
  fails, or a program the library rejects still shows the answer.
- `apps/desktop/src/plugins/aero/plugin.ts` wires the `::ui` directive to it.

**One switch.** `localStorage['hermes.aero.openui'] = '0'` (or `'false'`) turns every
OpenUI surface off on the next load — the chat's `::ui` cards, the `::openui` choice
and the library's gallery — with no rebuild. There is no second flag and no
build-time twin. Any other value, and an unreadable store, leaves it on.

Proof in the running Webapp: `apps/desktop/e2e/core/openui-chat.spec.ts` photographs
the switch-off pass (baseline card, zero OpenUI cards) and the default pass (all
twelve kinds drawn by the library, full page), and writes `openui-chat-report.txt`
with the per-kind measurements and the card counts. The lane that runs it is
`.github/workflows/aero-cards-e2e.yml`.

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

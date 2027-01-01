# Where the status bar sits, and how its chips line up

Read this before you change the status bar, its chips, or anything that moves them: a build that loses these numbers is how the bar ends up in the window corner with its chips touching.

Everything here was read from the code on this branch and measured on the running page, not from memory.

## 1. What places the bar

File: `apps/desktop/src/app/redesign/portal-status-bar.css`, rule `[data-slot='portal-status-bar']`. Values come from `redesign/tokens/space.css` and `redesign/tokens/shape.css`.

| What | Rule | Value |
|---|---|---|
| Position | `position: fixed` | it floats over the frame, it is not laid out in it |
| Height | `height: var(--portal-status-bar-height)` | `1.25rem` = 20px. On a coarse pointer (touch) it becomes `--portal-touch-target` = `2.75rem` = 44px |
| Distance from the bottom | `inset-block-end: calc(--portal-workspace-inset-bottom + --portal-status-bar-corner)` | 6px + 7px |
| Distance from the right | `inset-inline-end: calc(--portal-workspace-inset-end + --portal-page-scrollbar-gutter + --portal-status-bar-corner)` | 6px + the scrollbar gutter + 7px |
| Widest it may get | `max-width: calc(100vw - --global-nav-width - 2 * --portal-workspace-inset-end)` | it shrinks before it runs off the window |
| Corners | none on the bar itself (`border-radius: 0`); each chip carries `--portal-radius-surface` = `6px` | |
| Hidden below | `max-width: 639.98px` or `max-height: 30rem`, and on a short viewport or open keyboard | the readouts move to the System popover |

`[data-open]` overrides both insets with `--portal-status-bar-floor` (12px) and `--portal-workspace-inset-end`, so an open bar sits closer to the corner than a collapsed one.

## 2. What lines the contents up

Same file, rule `[data-slot='portal-status-bar-items']`:

- `display: flex`, `align-items: center`, `height: 100%`.
- `justify-content: flex-end` — the chips are **not** centred. They sit against the right end of the bar, and the bar itself grows leftward as chips are added.
- `gap: var(--portal-status-bar-gap)` = `0.5625rem` = 9px between chips.
- `overflow-x: clip` — anything past the end is cut, not scrolled.

Each chip (`[data-slot='portal-status-bar-chip']`) is `flex: none`, `height: 100%`, radius 6px. A chip is the box a drag moves, so its own padding is what keeps the glyphs off each other.

## 3. Measured on the running page

Page: `9160`, build `v=49`, measured 30 Dec 2026 19:56 WIB, in the desktop shell with the bar collapsed.

| Window | Bar size | From the right | From the bottom | Height | Gap |
|---|---|---|---|---|---|
| 1600 × 813 | 342 × 20 px | 6 px | 12 px | 20 px | 9 px |
| 720 × 900 | 508 × 20 px | 6 px | 12 px | 20 px | 9 px |

Chips at 1600: 57, 66, 172 px wide, all 20 px tall, each starting exactly 9 px after the previous one ends. At 720 the row is wider than the bar: the last chip starts at x=719 while the bar ends at 714, so it is clipped by `overflow-x: clip`. That is the known narrow-width behaviour, not a second bug: the row does not scroll, it is cut.

## 4. What goes wrong when these rules are missing

Both of these happened on 30 Dec 2026, twice in one day, and both came from building the same screen out of a different copy of the files:

- **A patch for this bar changed nothing.** Its target lines already existed in the tree, so it applied without error and without effect. The bar looked untouched, and the patch looked like it had worked. Check the rule is actually in the tree the build reads, not only in the patch.
- **A build from another copy lost the offsets and the gap.** The symptom is not subtle: the bar sits flush in the window's corner with 0 px from the edge instead of 6 px, the chips touch each other instead of sitting 9 px apart, and on a narrow window the last chips disappear under the window edge. The bar is also the wrong height, so it rides over the composer instead of above it.

When the bar looks wrong, compare these five numbers against the table above before changing any of them: height, bottom inset, right inset, gap, and the chips' radius.

## How the numbers above were taken

So anyone can repeat them: open `https://9160-agrcauo3qnfyr6zgapv7t3hw2i.instabox.tech/webapp/?v=49#/` in the browser at 1600×813, then again at 720×900, and run this in the page console:

```js
const bar = document.querySelector('[data-slot=portal-status-bar]')
const r = bar.getBoundingClientRect(), c = getComputedStyle(bar)
console.log(r.width, r.height, innerWidth - r.right, innerHeight - r.bottom, c.gap)
```

The four numbers it prints are the bar's width, its height, its distance from the right edge, and its distance from the bottom, plus the gap between chips. The chips' own boxes come from `[data-slot=portal-status-bar-chip]` the same way. Measured 30 Dec 2026 19:56 WIB on build `v=49`; a different build may answer differently, which is the point of writing the numbers down.

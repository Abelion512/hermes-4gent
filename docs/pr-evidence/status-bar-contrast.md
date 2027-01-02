# Status bar contrast: the model, and what the app has to confirm

> **This is an offline model, not an app measurement.** It is what `status-bar-contrast.ts` computes
> from the artwork files the app ships and the token values the CSS declares. The render is the
> arbiter: a render at head `530dbe88` showed the bar unadapted, the four defects behind that are
> fixed, and the numbers below still have to be confirmed by a render at this head.

The backdrop is modelled as the artwork pixel over the shell's ground, then the chip's own fill
(`--portal-status-chip-fill`), then the bar's resting opacity (`--portal-status-bar-rest-opacity`,
0.95). Leaving the stage veil out is deliberate: the bar is fixed to the window, above the painter
that lays that veil inside the workspace, and under-reading the backdrop can only adapt the bar
harder than needed, never less.

Contrast is WCAG 2.2 with both luminances scaled by the display's brightness: the plan is computed
at 20%, so it holds at every brightness above it.

| artwork | mode | before, full | before, 20% | after, full | after, 20% | adaptation |
|---|---|---|---|---|---|---|
| angel | dark | 8.42 | 3.61 | 16.86 | 4.50 | scrim 0.995, bar opaque |
| ascend | dark | 14.54 | 4.10 | 16.84 | 4.50 | scrim 0.935, bar opaque |
| cathedral | dark | 14.37 | 4.09 | 16.84 | 4.50 | scrim 0.95, bar opaque |
| forest | dark | 7.87 | 3.53 | 16.86 | 4.50 | scrim 0.995, bar opaque |
| karborn | dark | 14.45 | 4.10 | 16.84 | 4.50 | scrim 0.945, bar opaque |
| lattice | dark | 14.75 | 4.10 | 16.84 | 4.50 | scrim 0.91, bar opaque |
| sword | dark | 5.57 | 3.10 | 16.84 | 4.50 | scrim 0.995, bar opaque |
| throne | dark | 6.68 | 3.34 | 16.85 | 4.50 | scrim 0.995, bar opaque |
| vanilla | dark | 15.26 | 4.12 | 16.89 | 4.50 | none needed, bar opaque |
| wing | dark | 15.26 | 4.12 | 16.89 | 4.50 | none needed, bar opaque |
| ascend | light | 5.86 | 2.09 | 16.43 | 4.50 | scrim 0.925, bar opaque |
| vanilla | light | 5.76 | 2.07 | 16.45 | 4.51 | scrim 0.905, bar opaque |

Worst case at 20% brightness: **2.07:1 before, 4.50:1 after**.
12 of 12 artwork/mode pairs sit under 4.5:1 at 20% brightness before the change.

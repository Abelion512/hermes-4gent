# Status bar contrast, measured from the artwork assets

> **This is an offline model, not an app measurement.** It is what the maths in
> `status-bar-contrast.ts` says the bar should read, computed from the shipped artwork files and the
> token values the CSS declares. A render of the running app at head `530dbe88` showed no change at
> all (the bar moved and the scrim stayed at 0) because the hook never reached the plan; the four
> defects behind that are fixed, and the real numbers have to be measured again in the app before
> anything here is quoted as the result.

Every number below comes from the artwork files the app ships (`apps/desktop/src/assets/`),
the geometry `portal-artwork.css` paints them with, and the maths in `status-bar-contrast.ts`.
Window 1440x900, the bar's band is the 20px strip 13px above the window's bottom edge
(`--portal-status-bar-height` 1.25rem, bottom inset 0.375rem + corner 0.4375rem).

The backdrop under the bar is modelled as the chip's own translucent fill
(`--portal-status-chip-fill`: white 5% over black 60% over the brand tint at 20% in dark,
white 60% in light) over the artwork pixel, with the bar's resting opacity 0.95 applied
to both the fill and the ink. Contrast is WCAG 2.2; the 20% column scales both luminances
by 0.2, which is what a display at 20% brightness emits.

| artwork | mode | before, full | before, 20% | after, full | after, 20% | adaptation |
|---|---|---|---|---|---|---|
| angel | dark | 9.41 | 3.83 | 16.86 | 4.50 | scrim 0.875 |
| ascend | dark | 16.07 | 4.45 | 16.84 | 4.50 | scrim 0.425 |
| cathedral | dark | 15.86 | 4.44 | 16.84 | 4.50 | scrim 0.485 |
| forest | dark | 8.79 | 3.74 | 16.87 | 4.50 | scrim 0.955 |
| karborn | dark | 15.93 | 4.44 | 16.84 | 4.50 | scrim 0.48 |
| lattice | dark | 16.31 | 4.47 | 16.85 | 4.50 | scrim 0.345 |
| sword | dark | 6.25 | 3.27 | 16.88 | 4.50 | scrim 0.97 |
| throne | dark | 7.48 | 3.53 | 16.84 | 4.50 | scrim 0.96 |
| vanilla | dark | 16.89 | 4.50 | 16.89 | 4.50 | none needed |
| wing | dark | 16.89 | 4.50 | 16.89 | 4.50 | none needed |
| ascend | light | 6.38 | 2.22 | 16.47 | 4.51 | scrim 0.905 |
| vanilla | light | 6.28 | 2.20 | 16.45 | 4.51 | scrim 0.905 |

Worst case at 20% brightness: **2.20:1 before, 4.50:1 after**. 
10 of 12 artwork/mode pairs sit under 4.5:1 at 20% brightness before the change.

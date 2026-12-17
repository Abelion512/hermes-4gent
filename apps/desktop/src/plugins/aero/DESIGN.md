# Aero design direction (v1)

> **v1, waiting on input.** This version is written from Apple's Human Interface Guidelines
> as the base direction and the Intelligent UI tokens as the concrete numbers. A second
> input is still being read elsewhere: Abelion's own notes from his ChatGPT and Gemini
> conversations. When those arrive this becomes v2, with a separate section naming which
> line came from those conversations, which from Apple, and where they disagree, which one
> wins. Audit and renders run against v1 in the meantime; nothing waits on v2.

## Direction

Apple's Human Interface Guidelines set the direction: its type scale, its spacing and
touch targets, its motion, and the way it separates levels of information (one clear
subject, supporting detail quieter, a single obvious action). The Intelligent UI tokens
supply the concrete numbers where Apple leaves a choice: the 4px spacing scale, the
6/10/12/14/20 radius scale, the 8% hairline and the ink focus ring. Where a token and
Apple disagree, **Apple wins**, and the clash is recorded in "Conflicts" below. The
owner's 44px row is not a conflict: it matches Apple's minimum touch target.

Aero draws the answer, not the container. A card appears inside a transcript because a
list of things, a set of choices, or a change over time is easier to read as a card than
as a paragraph, and it should read as the same page as the conversation around it: one
ink ladder, one spacing scale, one type scale, no frame that competes with the words.
Hierarchy comes from weight and ink, never from a new colour, a new radius, or a second
border. Every number below is either inherited from the app's tokens or named here once
and used everywhere.

## Colour

Every colour is a role the theme resolves, so light and dark are the same design:

| Role | Token | Used for |
| --- | --- | --- |
| Ink, primary | `--ui-text-primary` | a card's subject, a row's own words, the filled primary |
| Ink, secondary | `--ui-text-secondary` | labels, captions, the count under a subject |
| Ink, tertiary | `--ui-text-tertiary` | a state word, a hint, a row that is fine |
| Stroke | `--ui-stroke-secondary` | the one hairline a card is allowed |
| Card ground | `--portal-surface-card-inline` | the card's own surface |
| Row ground | `--portal-surface-stage` | a row that can be picked, before it is picked |
| Picked row | `--portal-surface-row-hover` | the row under the pointer, or the chosen one |
| Primary fill | `--portal-composer-cta-fill` | the one filled action in a card |
| Primary ink | `--portal-composer-cta-ink` | the words inside that action |
| Shadow | `--portal-shadow-floating` | the card's shadow, and nothing else's |

No hex, no accent, no gradient. State is ink: a failed check is ink at full strength, a
waiting one is ink at tertiary. A selected stage is ink, not a colour.

## Type

One scale, four sizes, three weights. A card never invents a size between them.

| Size | Weight | Role |
| --- | --- | --- |
| 22px | 600 | the number a card exists to say (status count) |
| 17px | 650 | the subject of the card, and the question a wizard asks |
| 15px | 400 | a row's own words, an option's label |
| 13px | 400 / 600 | a state word, a caption, a source line; 600 when it is the answer |

Line height is 1.35 for the 17px and 22px steps, 1.5 for 13px and 15px.

## Spacing

One scale, four steps, no per-card exceptions: **4, 8, 12, 16, 24**. Gaps between rows
are 8; a block inside a card is 12; the card's own padding is 16 horizontally and 14
vertically; the space between a card and the next transcript item is 16.

## Geometry

| Thing | Value | Why |
| --- | --- | --- |
| Row height | **44px** | the owner's requirement, measured in the app, not the 28px the component library defaults to |
| Button height | 44px | the same row unit, so a card has one rhythm |
| Button radius | **999px** (full pill) | the owner's decision; a button is the only pill in Aero |
| Row radius | 10px | a row you can pick is not a button |
| Card radius | 20px | one step above the largest token radius, for the frame only |
| Reading width | 680px | see "Width" below |
| Wide width | 760px | table and compare only, because their content is two columns |
| Hairline | 1px at 8% of ink | the token's stroke, never a hand-mixed alpha |
| Focus ring | 2px ink, offset 3px | keyboard focus is always visible; a focus ring is not slop |

## Width

The card does not have a width of its own; it is derived from the transcript column.
NVIDIA's page-chat pattern sets the message column to 520px and each message bubble to
80% of it, with the composer in a separate footer of the same width. In this app the
transcript column is about 720px, so the same rule gives a one-column card 576–600px.
The number used is **680px**, the upper end of that range, because Aero's rows carry a
label and a right-aligned datum at 13px and the narrower figure wrapped them. Table and
compare keep 760px: their content is genuinely two columns, and squeezing them would
trade a wide card for a broken comparison. The empty space sits outside the card, never
inside it.

## Content

- **The heading names the subject.** "MacBook Air M1", not "Tiga toko, satu laptop". A
  counting phrase describes the shape of data the rows already show, so it is never the
  heading: it becomes a 13px caption under the subject, and a title that only counts
  leaves no heading at all. The card never invents a name.
- A row keeps the order it was sent in. A state is written as a word, not only as a
  shape. A number carries its unit. An absent value says so; it never renders as zero.

## Conflicts, and which side wins

| Conflict | Resolution |
| --- | --- |
| Apple's guidance and an Intelligent UI token disagree | **Apple wins**, and the clash is listed here. The tokens are concrete numbers, not the authority. |
| The component library's row default is 28px; the owner requires 44px | **44px.** The library default is a density choice for data tables, not for a transcript card read on a phone. |
| Intelligent UI radius scale is 6 / 10 / 12 / 14 / 20; the button is 999 | **999 wins for buttons** because the owner locked it, and it is named here rather than silently added to the scale. Rows keep 10, cards keep 20, both from the scale. |
| The 4px spacing scale has no 14px step; the card's vertical padding is 14 | **12px or 16px** for anything new; the existing 14px is kept only where it is already shipped, and no new 14 is introduced. |
| NVIDIA's column is 520px; the transcript column here is ~720px | **Derive, do not copy:** the ratio decides, the app's column supplies the number (680px). |
| A "sterile" reading of this document would delete every border | **Not done.** A card keeps exactly one hairline, because a card without an edge inside a transcript is a floating block of text. Removing every border is the slop the rulebook calls Sterile Default. |
| A card inside a bordered card (nested boxes) | **Never.** A card is one border, one shadow, one surface. No icon boxes, no second container for a heading. |

## What this direction does not do

- It does not add a colour, a gradient, a glow, or a second shadow role.
- It does not animate anything that is not a state change, and no animation exceeds
  150ms.
- It does not replace a token with a hex value for one theme; both themes are the same
  roles resolved differently.

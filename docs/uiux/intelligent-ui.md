# UI/UX: Intelligent UI

Status: draft, written 2026-12-28.

This file holds the design rules for the transcript surface. It does not restate the product decisions (`docs/prd/intelligent-ui.md`) or the renderer contract (`docs/sdd/intelligent-ui.md`).

## 1. Design language

- **Apple HIG is the standard.** "semua nya by apple HIG terutama biar Standard apple" (2026-11-29 21:04). The Apple design skill and the anti-slop references sit under the official HIG, not above it.
- **Monochrome UI.** Black and white, no coloured accent inside the surface. "hitam-putih aja" (2026-11-20 18:20); on the accent, "pakai hitam aja" (2026-11-19 14:33).
- **Borderless.** Separation comes from spacing and type hierarchy, not from boxes. The borderless variant was chosen as the base for all same-kind sets (2026-11-18 13:48).
- **No nested borders.** A card inside a bordered card is the clearest AI-slop signal he named: "nested border itu ai-slop" (2026-11-19 05:37).
- **Spacing is readability.** "terlalu mepet mepet kurang space for readibility", "coba mengulang uiux dasar" (2026-11-28 21:10). Whitespace and typography come before decoration.
- **Short text, visual first.** "shorter text, informatif, visualis" (2026-12-17 05:02). A card that needs a paragraph to explain itself has failed.
- **No AI-slop markers:** no gradient fills, no glow, no decorative icons, no badge that looks clickable but is not, no rating number without a source, no "simulasi" label.
- **Motion carries meaning.** "setiap effect memberikan makna, bukan sekedar effect" (2026-11-25 20:40). No animation that only decorates, and nothing too fast to read.
- **Thin Apple-style scrollbar** for any scroll area inside the transcript, not the platform default.

## 2. Component rules

### Product, place, and media cards
- One card = image, name, price or one-line spec. Image dominant, tags small.
- Same-kind cards sit in one horizontal row, three across where the width allows, sized for a laptop screen. Only that row scrolls sideways; forms, quizzes, tables and explanations flow down.
- Card body opens the detail popup. The image opens the image viewer. They are different targets.
- If the card opens a popup, there is no separate "Detail" button. Source lives in the popup only.
- No checkmark in the corner of a selected option: the click already says it, and the duplicate marker is a UX regression.
- No in-card duplicate of a title the surrounding frame already shows.

### Tables
- A real table, not a list of lines pretending to be one.
- Scrolls horizontally inside the panel when too wide; it never widens the transcript.

### Charts and maps
- A chart answers one question. No legend the reader has to decode.
- A map is a small preview with one clear action to open it properly. Do not embed a keyed map provider without deciding that separately.

### Forms, choices, quizzes
- Radio and its description sit next to each other; no extra focus ring, no stacked double ring that reads as an eye.
- One card may hold a multi-question interview as display only: the answers stay readable and exportable for other agents.
- Buttons: no outline. Words where the meaning is not universal, icons only where it is.

### Progress and thinking
- One line. See `docs/adr/0005-one-line-progress-surface.md`.
- While live, a long line shows its newest words and moves as tokens arrive.
- The run's finished steps fold into one line and expand on demand.

### Notices and fallbacks
- A program that cannot be drawn gets one short line of notice above the answer's own words. No apology paragraph, no debug detail.
- Feedback confirmation is one short toast, one slot, auto-dismissed. It is not a transcript row.

## 3. Per-surface specs

| Surface | Spec |
|---|---|
| Answer area | Fills the transcript width, with a right margin so it does not crowd the conversation timeline. Must survive a narrow panel, because he runs two or three sessions side by side |
| Horizontal sets | Three across at laptop width, fewer as the panel narrows, never a fixed pixel width that breaks the chat |
| Popup | Larger than the card, blurred backdrop, image first, then specs, price, source. Close control is a plain cross |
| Toast | One line, one slot per session, about 1.5 seconds, collapsed when several arrive at once |
| Panels (`/ui stats`, `/ui list`) | Dismissible panel, not a transcript row, not a new page |
| Diagnostics page | Settings › Diagnostics › UI feedback: sortable table, rows clickable to open the session |

## 4. What is not decided here

- Whether chat cards adopt icon-only send controls or keep the word "Send". The voice surface went icon-only; the chat surface was never settled (unconfirmed).
- Whether a light theme is ever the default for long sessions. His eye-comfort notes point the other way (unconfirmed for this surface).
- Exact spacing scale and type ramp values. No source states numbers; do not invent them.

# PRD: Intelligent UI

Status: draft, written 2026-12-28.
Owner of product decisions: Abelion. Implementation: the agent team.
Companion documents: `docs/sdd/intelligent-ui.md` (how it is built), `docs/goal.md`, `docs/progress.md`, `docs/testing/prompt-corpus.md`.

This document exists because the decisions below lived only in chat. When an agent's context was lost, the same decisions were re-litigated or invented again. Everything here is either quoted from a decision that was made, or marked **unconfirmed** at the end.

## 1. Why Intelligent UI exists

The reason is reading speed. Abelion does not want to read long answers in a chat, and he reads a visual answer faster than a paragraph.

- "gw mau implement intelligent UI ke hermes" (2026-11-17 19:38).
- "Untuk tim yang belajar cepat menggunakan visualisasi daripada reading saya merasa sangat terbantu" (2026-11-18 06:45).
- "cocok buat gw yang gasuka baca panjang" (2026-11-18 12:08).

So the product goal is not "pretty cards". It is fewer words on screen for the same understanding: a comparison becomes a table, a set of options becomes a card the reader picks from, a place becomes a small map, a schedule becomes a list with times.

The bar for a solution, in his words (2026-12-15): "generalisasi for non-IT. Syarat sebuah solusi bisa di implementasikan jika: 1. Murah. 2. Cepat. 3. Mudah digunakan (non-IT / non teknis bisa pakai)". A surface that needs a special prompt from the reader to appear does not clear that bar.

## 2. Who it is for

1. Abelion reading his own agent's answers, on the desktop app.
2. Anyone who reads the same transcript later, including someone non-technical. The card must make sense without the surrounding conversation.

It is not for the sidebar, the composer, or the settings pages. Those keep their current design.

## 3. The two lanes

Every answer is drawn in one of two lanes. The lane is a display decision, not a different agent.

| Lane | What the reader sees | What the model is told |
|---|---|---|
| `default` | Plain text and markdown, the way the chat has always answered | Nothing extra. A program, if one arrives anyway, is shown as text |
| `visual` | An OpenUI Lang program drawn by the official renderer with the Intelligent UI library | A note carrying the generated system prompt for that library, once per turn |

Rules that hold in both lanes:

- **One transcript.** Switching the lane never rewrites history. The lane decides how a message is drawn, not what was said.
- **An answer never arrives empty when the mode changes.** A lane change, a reload, or a program that cannot be drawn must still leave the reader with the answer's words. This is the rule that `fix/openui-renderer-tolerant` (PR #41) exists to enforce.
- **The model's words are the model's words.** No field is invented. A card without a title gets no heading. A card that cannot be drawn faithfully falls back to text instead of being approximated.
- **No fabricated links or citations.** A card that cannot point at a real source says so, or falls back to text.
- **No new service, no network, no cost.** Everything runs in the app the user already has.

## 4. Lane selection

The lane is a setting, not a per-message instruction:

- Stored in the desktop app under the appearance setting "Chat mode" (`default` | `visual`), persisted locally.
- The older door, `?openui=1` in the address bar, still exists and is opt-in only. It was the first way to see the surface before the setting existed.
- A reader who never touches the setting gets `default` and the chat he already knows.

## 5. Non-goals

These were named explicitly and are out of scope. An implementation that grows into them is a defect.

- **Not the sidebar, composer, or settings.** "saya cuma mau yang di permukaan atau chat area tempat muncul nya response output ai" (2026-12-17 05:31).
- **Not the TUI.** "hermes ui di webapp ya, ga termasuk TUI" (2026-12-17 04:58).
- **Not a remake of Hermes.** The surface sits on the native transcript; it does not replace the app's own components.
- **Not a plugin that the reader has to install or invoke.** It is native and opt-in, and it appears from an ordinary prompt.
- **Not a per-message UI request.** The reader does not type a command to get a card. The model decides the shape of its answer.

## 6. What success looks like

1. A plain prompt produces a visual answer with no special wording from the reader.
2. The same answer is still readable in `default`, as text.
3. Switching the lane never leaves a blank message.
4. The reader can say whether an answer's visual form worked, without that feedback polluting the transcript (see `docs/sdd/intelligent-ui.md`, feedback channel).

## 7. Unconfirmed

These are open, and an agent must not invent an answer:

- **The 35 prompts.** The corpus in `docs/testing/prompt-corpus.md` is supposed to hold 35 prompts taken from the ChatGPT answers Abelion sent. They were never delivered to this agent. See that document for what is missing.
- **Feedback scope.** `/ui` was designed on 2026-12-27 for the desktop app's visual mode. Whether the same command must also work on other surfaces (TUI, messaging) was never decided.
- **Which surfaces count as "the transcript"** beyond the assistant answer: whether tool output, clarify prompts, and file previews are in scope for visual treatment is not settled in writing.

# Glossary

Terms that get misread in this area. If a term is not here and it matters, add it with its source.

## Intelligent UI
The product surface: an answer in the Hermes transcript drawn as a generated interface instead of a paragraph. It is native and opt-in. It is not a plugin, not a separate app, and not the renderer's name.

## visual mode
The lane in which an answer is an OpenUI Lang program drawn by the renderer. Stored as `hermes.desktop.ui-mode.v1 = "visual"`. Also called the visual lane. Do not call it "visual mode UI" or "UI mode on": those read as a different feature.

## default mode
The lane in which an answer is plain text and markdown. It is the lane a reader gets without touching settings. A program that arrives in this lane is shown as text, never hidden.

## lane
One of the two drawing paths, `default` or `visual`. A lane is a display decision about one answer. It is not a model, not a session, and not a user role.

## openui-lang
The program format the model writes and the renderer parses (`@openuidev/react-lang` with `@openuidev/intelligent-ui-library`). "OpenUI" is the framework. "OpenUI Lang" is the language. Neither is the product name.

## `/ui`
A feedback command for the visual lane: `/ui ok`, `/ui bad gambar|layout|kosong|lambat|link [n] [- catatan]`, `/ui undo`, `/ui stats`, `/ui list`. It records a judgement about one answer in `state.db`: which rendered item (`n`), the reader's note, and the work the row owes (`queued`, `in_progress`, `fixed`, `wontfix`, with an owner and a ref) — and never becomes a message. It is not a command that asks the model for a card, and it is not a reply-menu entry. Code: `tui_gateway/ui_feedback.py` and `persistence/gateway/feedback.py`; see `docs/adr/0003-ui-feedback-command.md`.

## surface
One place where an answer is drawn: the transcript answer area, a popup, a toast, a diagnostics panel. "Surface" never means the sidebar, the composer, or settings, which are out of scope.

## Aero
**Retired name.** This was the old name for the Intelligent UI work, and the plugin that carried it is disabled. Do not use it for the feature, in code, docs, commits, PR bodies, or comments. If you find it in old code or an old document, do not treat it as a definition; use this glossary and `docs/prd/intelligent-ui.md` instead.

## 9160
The development machine that serves the desktop webapp build used for visual checks. Its runbook is `docs/runbook/9160.md`.

## Note (emission / suppression)
The instruction the model receives about the lane, appended to the turn rather than typed by the reader. The emission note asks for a program in the visual lane; the suppression note asks for prose otherwise. A message starting with `/` never gets one.

## Program
The OpenUI Lang text an answer consists of in the visual lane. "Program" is not a code sample the reader has to read: if it cannot be drawn, the reader sees the answer's words instead.

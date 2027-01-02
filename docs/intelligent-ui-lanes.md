# Intelligent UI lanes

This file is the source of the rules for how the desktop app answers visually. When
another document, a pull request or an agent's plan disagrees with it, this file wins.
Change it in its own pull request, with the reason, and then bring the code back in line.

The rules below are binding decisions, not suggestions.

## 1. Two lanes, and the default lane stays untouched

Answers travel on one of two lanes:

- **Default lane.** Plain text in the conversation. Nothing about it changes: same
  bubbles, same streaming, same markdown, same attachments.
- **Visual lane.** An answer that is meant to be read as a picture (a card, a form, a
  choice, a status panel) is drawn by the Intelligent UI surface.

A change that makes the visual lane work must not alter what the default lane renders.
If a change needs to touch the default lane to make the visual lane work, that change is
wrong and has to be reconsidered.

## 2. Intelligent UI is not a card. A card is one kind of it

The Intelligent UI surface is the renderer for the visual lane. A card is one of the
things it can draw, not the thing itself. Anything visual the assistant wants to show
goes through that surface: it does not get its own bespoke component in the chat
transcript, and it does not get drawn by the message bubble.

## 3. Tolerant in render, strict in schema and actions

The surface has two different jobs and must not apply one job's standard to the other:

- **Tolerant in render.** When a program arrives and one statement in it cannot be
  drawn, that statement is dropped and the rest still renders. One broken statement
  costs its own line, never the whole answer, and never a blank surface. A visible
  partial answer is the correct outcome; an empty card is not.
- **Strict in schema and the action API.** What the model is allowed to emit is
  validated, and the actions a rendered program can invoke are checked the same way.
  Tolerating a bad statement at render time does not mean accepting it as valid input.

## 4. Two modes: popup by default, card in visual mode

- In **default mode**, the visual answer opens as a popup. The conversation stays text.
- In **visual mode**, the same answer is drawn as a card inside the surface.
- Both modes accept an optional comment field, so a person can answer with a note
  rather than only picking.
- In visual mode there is no native surface: the answer is not also drawn by the
  message row, and the two do not duplicate each other.

## 5. The update dialog branches on what is known, and a dismissal is per version

The update offer must never claim more than it can support:

- **Version known:** offer the update with the version.
- **Release date known, version not:** offer it with the date.
- **Neither known:** stay silent. An update is not announced on a guess.

A dismissal ("maybe later") is remembered against the version it was said to. The same
offer stays quiet after a restart; a newer version asks again.

## 6. Not done yet

The visual lane still draws some things through native surfaces. These are known gaps
and must not be counted as finished:

- the tool-call row
- the "Worked for Xs" line
- the model status bar

Until each of those is moved onto the Intelligent UI surface, the visual lane is
partially converted, and any claim that it is fully converted is wrong.

## 7. A feedback row is the lane's queue

`/ui` writes one row per judgement (`docs/adr/0003-ui-feedback-command.md`). The row is work, not analytics: `queued` means nobody took it, `in_progress` means an agent claimed it and set `owner`, `fixed` means the PR that answers it merged and `ref` names that PR or commit, `wontfix` means it was refused on purpose and `ref` holds the reason.

- The reader's command never moves a row past `queued`. An agent claims with `update_status(status="in_progress", owner=…)` on the feedback repository, and closes with `fixed` and a `ref`; `fixed` without a `ref` is refused, so a row cannot be closed on a claim.
- `fixed` and `wontfix` are terminal. A row that comes back is a new row.
- Nothing wakes an agent from a row and nothing is pushed back to the reader: the queue is read (`/ui list`), not subscribed to.

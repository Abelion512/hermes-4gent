# ADR 0002: Intelligent UI is OpenUI Lang plus Apple design, on top of the Hermes transcript

- Date: 2026-12-28 (records the definition he stated 2026-12-09 and again 2026-12-17)

## Context

The work had several names and several candidate shapes: a plugin with its own cards, a separate renderer, a design language. None of those is what he wants, and the drift between them made agents rebuild the wrong thing.

## Decision

Intelligent UI is the product surface. It has two ingredients and one foundation:

1. **OpenUI Lang** as the renderer and program format: the published `@openuidev/intelligent-ui-library`, extended only with what this app alone can do.
2. **Apple design** as the visual language: Apple HIG as the standard, monochrome, borderless, spacing over borders.
3. On top of the **existing Hermes transcript**, not in place of it. "native. Intelligent UI = OpenUI + Apple Design di atas pondasi Hermes UI saat ini" (2026-12-17 05:01).

It is native and opt-in, not a plugin the reader installs or invokes. There is one product surface; OpenUI is the framework under it.

## Alternatives rejected

- **A plugin with its own card components.** Rejected: it produced a build that felt made from scratch, and the target is the native transcript.
- **A separate UI system or app.** Rejected: it duplicates the transcript and splits the reader's attention.
- **Plain OpenUI without the Apple layer.** Rejected: "saya suka apple design nya" (2026-11-18 07:26).
- **A product name for the renderer.** Rejected: the renderer is a framework, the product is Intelligent UI.

## Consequences

- Design work happens in the renderer and in the library registration, not in the model or the tools ("revisi di frontend renderer, bukan model nya atau tools nya", 2026-11-28 18:44).
- Anything the library already ships must not be re-implemented; the app adds only what it alone can do.
- A component the app adds must be registered on the transcript path, because the renderer drops unknown components silently.

## Source

- 2026-12-09 11:36 to 11:37, where he named Intelligent UI as built on the native Hermes UI and as "adopt from chatgpt, gemini, dll OpenUI + apple-design". He used the feature's old name in that message; the glossary records that name as retired and it is not used here.
- "native. Intelligent UI = OpenUI + Apple Design di atas pondasi Hermes UI saat ini" (2026-12-17 05:01).
- Code: `apps/desktop/src/openui/lang-library.tsx`, `apps/desktop/src/openui/openui-native.tsx`.

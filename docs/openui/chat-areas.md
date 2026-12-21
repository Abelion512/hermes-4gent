# Where a chat is drawn, and which renderer draws it

OpenUI is the renderer for `::ui` cards. This page lists every place in the
Desktop app where a chat transcript appears, says which renderer that place
uses, and how each one is proven. It is an inventory, not a plan: nothing here
proposes a change.

The rule the inventory tests: **one switch** decides all of them —
`localStorage['hermes.aero.openui']`, read by `openuiEnabled()` in
`apps/desktop/src/openui/openui-surface.tsx`. `'0'` or `'false'` turns every
OpenUI surface off; anything else (including nothing stored) leaves it on. The
reader's door to the same key is Settings ▸ Plugins ▸ Aero ▸ Visual mode
(`visual-mode-setting.tsx`): OpenUI or Default, applied at once and remembered.

## The one tree

Every chat pane in the app mounts the same component tree:

```
ChatView            apps/desktop/src/app/chat/index.tsx
└── Thread          apps/desktop/src/components/assistant-ui/thread/index.tsx
    └── ThreadMessageList → AssistantMessage → MESSAGE_PARTS_COMPONENTS
        └── MarkdownText → MarkdownTextSurface   apps/desktop/src/components/assistant-ui/markdown-text.tsx
            └── MarkdownParagraph → useResolvedParagraph → TranscriptDirectiveLeaf
```

The paragraph slot is the only door a `::ui` card comes through
(`markdown-text.tsx`, `MarkdownParagraph`). A surface either renders assistant
text through `MarkdownTextSurface` and gets the cards, or it does not and gets
prose.

## The areas

| Area | Where it is mounted | Renderer | Verdict |
| --- | --- | --- | --- |
| Primary session chat | `app/contrib/surfaces.tsx` → `ChatView` (`chatRoutes`) | `Thread` → `MarkdownTextSurface` | OpenUI. Proven by screenshot + numbers. |
| A second chat pane (split, tab, tile) | `app/chat/session-tile.tsx` → the same `ChatView` | same | OpenUI. Proven by screenshot + numbers. |
| HUD floating chat | `app/hud/hud-shell.tsx` → `<WiredPane part="chatRoutes" />` — the app's own chat surface | same | OpenUI by construction (same mount). Not screenshot-proven; the HUD is its own Electron window and no spec opens it. |
| Bot group room, live entries | `plugins/hermes-bots/group-chat-view.tsx` → `MessageTextContent` (`markdown-text.tsx`) without `previewOnly` | `MarkdownTextSurface` | OpenUI by the same paragraph slot. Not screenshot-proven yet: the room needs a real group, real members and real turns. |
| Bot group room, gated "earlier messages" | `plugins/hermes-bots/group-chat-view.tsx` → `GateEarlierMessages`, `previewOnly` | plain paragraphs (`previewOnly` skips `MarkdownParagraph`) | No cards, by design: history read under the execution gate is inert (no `MEDIA:`, no file or session resolution, no directive cards). |
| System notices inside a transcript | `components/assistant-ui/thread/system-message.tsx` → `MarkdownTextContent` (not `previewOnly`) | `MarkdownTextSurface` | OpenUI by the same paragraph slot. Not separately photographed. |

## Not chat areas, and why they are listed

| Surface | Why it is not a chat area |
| --- | --- |
| Session import preview (`app/session-import/index.tsx`) | `previewOnly` import preview of a transcript from another machine: no composer, no session, inert text by design. No cards. |
| Kanban task drawer (`plugins/kanban/drawer.tsx`) | Task comments and result text, rendered with `MessageTextContent`. Text, not a chat. |
| Library, artifacts, capabilities | Document and catalog previews (`MarkdownPreviewView`, `CompactMarkdown`). |
| Command center, inbox | Lists and logs, no transcript. |
| Quick entry (`app/quick-entry/`) | A composer in its own window; no transcript. |

## The numbers (lane run 50431778978, head d1dbbc6, spec `openui-areas.spec.ts`)

Two panes on screen at once, each drawing its own card, nothing falling back:

```
switch=hermes.aero.openui=1 panes=2 cards=2 openui=2
pane=0 kind=chart  textLen=131 buttons=0 height=543 width=660
pane=1 kind=choice textLen=93  buttons=1 height=309 width=660
```

The spec asserts the second card's `closest('[data-chat-surface]')` is the pane
that does not hold the first card, so a card drawn into the wrong pane fails
instead of passing. Pictures: `openui-areas-two-panes.png`,
`openui-areas-pane-1.png`, `openui-areas-pane-2.png` in the lane artifact.

Phone width (390×844) is measured separately, per kind, by
`openui-phone.spec.ts` on the branch that carries it.

## What would close the two open verdicts

- **HUD**: open the HUD window in an Electron spec, send a `::ui` prompt, count
  `[data-aero-openui="card"]` inside `[data-hud-shell]`.
- **Bot group room**: create a group with two agents, send a marker prompt whose
  scripted reply carries a `::ui` directive, and count the card inside
  `[data-slot="group-chat-message-content"]`. The shape to copy is
  `e2e/core/group-approval-mode.spec.ts`, which already drives real group
  creation, member turns and approvals.

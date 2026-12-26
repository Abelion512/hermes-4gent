/**
 * The library the model writes against.
 *
 * It is the published `@openuidev/intelligent-ui-library` — 52 primitives and
 * 59 `@functions` — extended the way the reference app extends it: the package
 * library first, then only what this app alone can do. Nothing here
 * re-implements a component the package already ships.
 */
import { library as intelligentUiLibrary } from '@openuidev/intelligent-ui-library'
import { defineAction } from '@openuidev/react-lang'
import { z } from 'zod'

/** Copy text the model assembled, e.g. a list built with `@Join`. */
export const CopyToClipboard = defineAction({
  name: 'CopyToClipboard',
  description: 'Copy text to the clipboard, e.g. a list built with @Join',
  params: z.object({ text: z.string() })
})

export const langLibrary = intelligentUiLibrary.extend({
  components: { add: [] },
  actions: { add: [CopyToClipboard] }
})

export const langActions = [CopyToClipboard]

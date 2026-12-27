/**
 * The library the model writes against.
 *
 * It is the published `@openuidev/intelligent-ui-library` — 52 primitives and
 * 59 `@functions` — extended the way the reference app extends it: the package
 * library first, then only what this app alone can do. Nothing here
 * re-implements a component the package already ships.
 *
 * The app-level additions are the reference app's own (`src/lib/library.ts`
 * there): `SearchImage` for photos, the map, and `CopyToClipboard`. They were
 * registered on the gallery path only, and the renderer drops a component it
 * does not know without reporting an error, so a chat program that asked for a
 * photo drew an empty grid. Registering them here is what makes the reference
 * programs draw in the transcript.
 */
import { library as intelligentUiLibrary } from '@openuidev/intelligent-ui-library'

import { CopyToClipboard, extendIntelligentUiLibrary } from './intelligent-ui-extensions'

export const langLibrary = extendIntelligentUiLibrary(intelligentUiLibrary)

export const langActions = [CopyToClipboard]

/** This app's own action; null for a step the library itself handles. */
export { runLibraryAction } from './intelligent-ui-extensions'

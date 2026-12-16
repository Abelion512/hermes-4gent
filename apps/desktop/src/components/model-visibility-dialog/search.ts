/** Search, status and row-state rules for the Models dialog.
 *
 *  Everything here is pure: the dialog keeps the state, this module keeps the
 *  branches, which is what lets the component stay under the code-health
 *  complexity cap (scripts/code_health/config.py). */
import type { ModelOptionProvider, ModelOptionsResult, ModelPricing } from '@hermes/shared'

import { displayModelName } from '@/lib/model-status-label'
import { normalize, searchFold } from '@/lib/text'
import { customModelCandidate } from '@/store/custom-models'
import { familyModelIds, type ModelFamily } from '@/store/model-visibility'

/** The gateway's `warning` is free text written for a human. Only a line that tells
 *  the user to do something earns space in the header: a missing key, a sign-in it
 *  needs, an exhausted quota. Product announcements ("free plan: paid models unlock
 *  with a subscription") ask for nothing, so they are dropped, and a provider whose
 *  warnings are all announcements shows none. */
const ACTIONABLE_WARNING =
  /\b(api[ _-]?key|access key|paste|sign[ -]?in|log[ -]?in|re-?auth\w*|authenticate|credential\w*|quota|rate[ -]?limit|exhaust\w*|expired?|top[ -]?up|out of credit\w*|add (?:your|a) key|set (?:the|your) \w+)\b/i

/** An env var the user can paste (`NOUS_API_KEY`). Case-sensitive on purpose: with
 *  `/i` every capitalized word would qualify and a plain announcement would pass. */
const ENV_VAR_NAME = /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/

export function providerWarning(provider: { warning?: null | string }): null | string {
  const warning = provider.warning?.trim()

  if (!warning) {
    return null
  }

  return ACTIONABLE_WARNING.test(warning) || ENV_VAR_NAME.test(warning) ? warning : null
}

export type ProviderSetupKind = 'needsSetup' | 'needsSignIn'

/** What a provider header says at most: two words, no sentence. The method comes
 *  from the gateway's own `auth_type` (an `oauth_*` provider is signed in, not keyed),
 *  never from guessing at prose; the gateway's `warning` sentence moves into the
 *  status tooltip. Wording is the settings vocabulary the toolset rows already use
 *  (`t.settings.toolsets.needsSignIn` / `needsSetup`), not a second set of terms. */
export function providerSetupKind(provider: {
  auth_type?: null | string
  authenticated?: boolean | null
  warning?: null | string
}): null | ProviderSetupKind {
  if (provider.authenticated !== false && !providerWarning(provider)) {
    return null
  }

  return (provider.auth_type ?? '').toLowerCase().startsWith('oauth_') ? 'needsSignIn' : 'needsSetup'
}

/** Fold both sides of the display/id comparison: separators and case stop matter,
 *  so `deepseek-v4.1-flash` and `DeepSeek V4.1 Flash` compare equal and only a
 *  genuinely dropped token makes them differ. */
const foldText = (value: string): string => searchFold(value).replace(/\s+/g, ' ').trim()

/** The prettifier drops things that tell two rows apart (a `bor/` prefix, a `:free`
 *  token, a `-1017` version tag). When the display text no longer carries the whole
 *  id, the row repeats the id verbatim underneath, never re-cased. */
export function displayDropsId(id: string, name: string, tag: string): boolean {
  return foldText(`${name} ${tag}`) !== foldText(id)
}

/** A colon token narrows the list by state; every other token is text, so a typo
 *  after a colon searches for what it literally says instead of becoming a filter
 *  that quietly empties the list. */
export type ModelQualifier = 'free' | 'paid' | 'unavailable'

const QUALIFIERS: readonly ModelQualifier[] = ['free', 'paid', 'unavailable']

export interface ModelSearch {
  filters: Set<ModelQualifier>
  text: string
}

export function parseModelSearch(raw: string): ModelSearch {
  const filters = new Set<ModelQualifier>()
  const words: string[] = []

  for (const token of normalize(raw).split(/\s+/).filter(Boolean)) {
    const qualifier = token.startsWith(':') ? token.slice(1) : ''

    if ((QUALIFIERS as readonly string[]).includes(qualifier)) {
      filters.add(qualifier as ModelQualifier)
      continue
    }

    words.push(token)
  }

  return { filters, text: words.join(' ') }
}

function matchesQualifier(provider: ModelOptionProvider, family: ModelFamily, filter: ModelQualifier): boolean {
  const price = provider.pricing?.[family.id]

  if (filter === 'free') {
    return Boolean(price?.free)
  }

  if (filter === 'paid') {
    return Boolean(price && !price.free && (price.input || price.output))
  }

  return (provider.unavailable_models ?? []).includes(family.id)
}

/** One field for the provider, one for the model: the token has to hit one of them.
 *  A model hit always outranks a provider hit (0 exact, 1 prefix, 2 substring, 3 the
 *  provider's own name), so typing `deepseek-v4` lands on the model instead of the
 *  group and typing `deepseek` still lists everything that provider offers. */
function rankMatch(provider: ModelOptionProvider, model: string, q: string): number {
  if (!q) {
    return 0
  }

  const names = [model, displayModelName(model)].map(value => value.toLowerCase())

  if (names.some(value => value === q)) {
    return 0
  }

  if (names.some(value => value.startsWith(q))) {
    return 1
  }

  if (names.some(value => value.includes(q))) {
    return 2
  }

  return [provider.name, provider.slug].some(value => value.toLowerCase().includes(q)) ? 3 : 99
}

/** The rows a provider shows for one search: qualifiers narrow, a word ranks, and
 *  no word keeps the catalog's own order. */
export function rankFamilies(
  provider: ModelOptionProvider,
  families: readonly ModelFamily[],
  search: ModelSearch
): ModelFamily[] {
  const { filters, text } = search
  const selected = filters.size
    ? families.filter(family => [...filters].every(filter => matchesQualifier(provider, family, filter)))
    : [...families]

  if (!text) {
    return selected
  }

  return selected
    .map(family => ({ family, rank: rankMatch(provider, family.id, text) }))
    .filter(entry => entry.rank < 99)
    .sort(
      (a, b) => a.rank - b.rank || displayModelName(a.family.id).localeCompare(displayModelName(b.family.id))
    )
    .map(entry => entry.family)
}

/** The provider checkbox: on, off, or mixed across the rows it governs. */
export function providerCheckState(
  families: readonly ModelFamily[],
  isOn: (family: ModelFamily) => boolean
): 'indeterminate' | boolean {
  const onCount = families.filter(isOn).length

  if (onCount === 0) {
    return false
  }

  return onCount === families.length ? true : 'indeterminate'
}

/** Rows the dialog actually lists: a provider with no models contributes nothing. */
export function catalogProviders(data: ModelOptionsResult | undefined): readonly ModelOptionProvider[] {
  return (data?.providers ?? []).filter(provider => (provider.models ?? []).length > 0)
}

/** The catalog as the gateway sent it, before custom ids are folded in. */
export function catalogIdIndex(data: ModelOptionsResult | undefined): Map<string, Set<string>> {
  const ids = new Map<string, Set<string>>()

  for (const provider of data?.providers ?? []) {
    ids.set(provider.slug, new Set(provider.models ?? []))
  }

  return ids
}

/** The cached-only path (`pricing_pending` / `free_tier_pending`) means the gateway
 *  is still filling its own cache, so the dialog must not claim anything is gone. */
export function catalogPending(data: ModelOptionsResult | undefined): boolean {
  return (data?.providers ?? []).some(provider => provider.pricing_pending || provider.free_tier_pending)
}

/** Rows older than this may be behind the gateway; the dialog only says how old. */
const STALE_AFTER_MS = 15 * 60 * 1000

export function catalogStale(updatedAt: Date | null, openedAt: number, pending: boolean): boolean {
  if (pending) {
    return true
  }

  return Boolean(updatedAt && openedAt - updatedAt.getTime() > STALE_AFTER_MS)
}

export interface QueryFlags {
  failed: boolean
  loading: boolean
  refreshFailed: boolean
}

export function queryFlags(state: {
  data: unknown
  isError: boolean
  isPending: boolean
}): QueryFlags {
  return {
    failed: state.isError && !state.data,
    loading: state.isPending && !state.data,
    refreshFailed: state.isError && Boolean(state.data)
  }
}

/** Typing an id no provider lists offers to add it — unless the query is a filter
 *  (a qualifier or a leading colon), which is not a model id. */
export function customCandidateFor(
  search: string,
  providers: readonly ModelOptionProvider[],
  searching: boolean
): null | string {
  return searching || search.trim().startsWith(':') ? null : customModelCandidate(search, providers)
}

/** `Updated 14:20` for the header, or nothing before the first successful load. */
export function catalogUpdatedLabel(
  refreshedAt: Date | null,
  dataUpdatedAt: number,
  format: (time: string) => string
): null | string {
  const at = refreshedAt ?? (dataUpdatedAt ? new Date(dataUpdatedAt) : null)

  return at ? format(at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })) : null
}

/** The model/provider pair the dialog marks as current: the catalog's answer wins,
 *  the composer's store fills in before it lands. */
export function currentSelection(
  data: { model?: string; provider?: string } | undefined,
  composerModel: string,
  composerProvider: string
): { currentModel: string; currentProvider: string } {
  return {
    currentModel: data?.model || composerModel,
    currentProvider: data?.provider || composerProvider
  }
}

export interface RowFacts {
  blocked: boolean
  custom: boolean
  dropsId: boolean
  hasPrice: boolean
  inert: boolean
  isCurrent: boolean
  key: string
  name: string
  note: null | string
  price?: ModelPricing
  tag: string
}

/** Everything a row decides, so the component only paints it. `locked` is the
 *  provider's setup state, `inCatalog` whether the settled catalog still lists the id. */
export function rowFacts(input: {
  catalogSettled: boolean
  copy: { notInCatalog: string; unavailable: string }
  currentModel: string
  currentProvider: string
  custom: boolean
  display: { name: string; tag: string }
  family: ModelFamily
  inCatalog: boolean
  locked: boolean
  matchesCurrentProvider: boolean
  provider: ModelOptionProvider
}): RowFacts {
  const { catalogSettled, copy, currentModel, currentProvider, custom, display, family, inCatalog, locked, provider } =
    input
  const price = provider.pricing?.[family.id]
  const blocked = (provider.unavailable_models ?? []).includes(family.id)
  const notInCatalog = custom && catalogSettled && !inCatalog
  const hasPrice = Boolean(price?.free) || Boolean(price && (price.input || price.output))
  const note = blocked ? copy.unavailable : notInCatalog ? copy.notInCatalog : null
  const isCurrent =
    Boolean(currentModel) && familyModelIds(family).includes(currentModel) && (!currentProvider || input.matchesCurrentProvider)

  return {
    blocked,
    custom,
    dropsId: displayDropsId(family.id, display.name, display.tag),
    hasPrice,
    inert: blocked || locked,
    isCurrent,
    key: `${provider.slug}::${family.id}`,
    name: display.name,
    note,
    price,
    tag: display.tag
  }
}

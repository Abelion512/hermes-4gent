import type { ModelOptionProvider, ModelOptionsResult, ModelPricing } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DisclosureCaret } from '@/components/ui/disclosure-caret'
import { EmptyState } from '@/components/ui/empty-state'
import { ErrorState } from '@/components/ui/error-state'
import { FadeScroll } from '@/components/ui/fade-scroll'
import { GlyphSpinner } from '@/components/ui/glyph-spinner'
import { HighlightMatches } from '@/components/ui/highlight-matches'
import { RowButton } from '@/components/ui/row-button'
import { SearchField } from '@/components/ui/search-field'
import { Switch } from '@/components/ui/switch'
import type { HermesGateway } from '@/hermes'
import { useI18n } from '@/i18n'
import { Plus, X } from '@/lib/icons'
import { catalogProviderMatches, modelOptionsQueryKey, requestModelOptions } from '@/lib/model-options'
import { displayModelName, modelDisplayParts } from '@/lib/model-status-label'
import { normalize, searchFold } from '@/lib/text'
import { cn } from '@/lib/utils'
import { confirm } from '@/store/confirm'
import {
  $customModels,
  addCustomModel,
  customModelCandidate,
  isCustomModel,
  removeCustomModel,
  resetModelVisibilityKeepingCustoms,
  withCustomModels
} from '@/store/custom-models'
import {
  $knownModels,
  $visibleModels,
  collapseModelFamilies,
  effectiveVisibleKeys,
  familyModelIds,
  modelVisibilityKey,
  seedKnownModels,
  setProviderVisibility,
  setVisibleModels,
  toggleModelVisibility
} from '@/store/model-visibility'
import { $collapsedProviders, toggleCollapsedProvider } from '@/store/provider-collapse'
import { $currentModel, $currentProvider } from '@/store/session'
import { ambientRequestFor } from '@/store/session-gone-latch'
import { sessionOwnerIsKnown } from '@/store/session-owner-resolution'
import { knownOwnerForSession, requestForOwnedSession } from '@/store/session-states'

/** Rows older than this may be behind the gateway (the dropdown's Refresh models row is the
 *  one control that re-asks it); the dialog only says how old they are. */
const STALE_AFTER_MS = 15 * 60 * 1000

/** The gateway's `warning` is free text written for a human. Only a line that tells
 *  the user to do something earns space under the provider: a missing key, a sign-in
 *  it needs, an exhausted quota. Product announcements ("free plan: paid models
 *  unlock with a subscription") ask for nothing, so they are dropped, and a provider
 *  whose warnings are all announcements shows none. */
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

/** A colon token narrows the list by state; every other token is text, so a typo
 *  after a colon searches for what it literally says instead of becoming a filter
 *  that quietly empties the list. */
export type ModelQualifier = 'free' | 'paid' | 'unavailable'

const QUALIFIERS: readonly ModelQualifier[] = ['free', 'paid', 'unavailable']

export function parseModelSearch(raw: string): { filters: Set<ModelQualifier>; text: string } {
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

/** A session-scoped `model.options` goes to the session's OWNER: the ambient
 *  socket refuses a secondary profile's session_id and the dialog fell back to
 *  the launch profile's REST catalog. An owner nothing names yet keeps the
 *  ambient path (and its REST recovery) — this is a settings view, not a write. */
export function ownerModelOptionsRequest(gw: HermesGateway | undefined, sessionId: null | string | undefined) {
  if (!gw || !sessionId || !sessionOwnerIsKnown(knownOwnerForSession(sessionId))) {
    return undefined
  }

  const ambient = ambientRequestFor(gw)

  return <T,>(method: string, params?: Record<string, unknown>) =>
    requestForOwnedSession<T>(sessionId, ambient, method, params)
}

interface ModelVisibilityDialogProps {
  gw?: HermesGateway
  onOpenChange: (open: boolean) => void
  onOpenProviders: () => void
  open: boolean
  ownerConnectionId?: string
  profile?: string
  sessionId?: string | null
}

interface ModelGroup {
  allFamilies: ReturnType<typeof collapseModelFamilies>
  families: ReturnType<typeof collapseModelFamilies>
  provider: ModelOptionProvider
}

export function ModelVisibilityDialog({
  gw,
  onOpenChange,
  onOpenProviders,
  open,
  ownerConnectionId,
  profile = 'default',
  sessionId
}: ModelVisibilityDialogProps) {
  const { t } = useI18n()
  const copy = t.modelVisibility
  const [search, setSearch] = useState('')
  const stored = useStore($visibleModels)
  const knownModels = useStore($knownModels)
  const collapsedProviders = useStore($collapsedProviders)
  const customModels = useStore($customModels)
  const composerModel = useStore($currentModel)
  const composerProvider = useStore($currentProvider)

  const queryClient = useQueryClient()
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null)
  const [openedAt, setOpenedAt] = useState(() => Date.now())

  const modelOptions = useQuery({
    queryKey: modelOptionsQueryKey(profile, sessionId, ownerConnectionId),
    queryFn: (catalog): Promise<ModelOptionsResult> =>
      requestModelOptions({
        catalog,
        gateway: gw,
        profile,
        request: ownerModelOptionsRequest(gw, sessionId),
        sessionId
      }),
    enabled: open
  })

  const catalogKey = modelOptionsQueryKey(profile, sessionId, ownerConnectionId)

  // A refresh means "ask the gateway again": `refresh=1` re-reads its catalog, and the
  // query cache is invalidated so every reader of this key (the picker included) sees
  // the new rows instead of the ones it painted from cache.
  const refreshCatalog = async () => {
    await queryClient.invalidateQueries({ queryKey: catalogKey })
    const fresh = await requestModelOptions({
      gateway: gw,
      profile,
      refresh: true,
      request: ownerModelOptionsRequest(gw, sessionId),
      sessionId
    })
    queryClient.setQueryData(catalogKey, fresh)
    setRefreshedAt(new Date())
  }

  const updatedAt = refreshedAt ?? (modelOptions.dataUpdatedAt ? new Date(modelOptions.dataUpdatedAt) : null)
  const updatedLabel = updatedAt
    ? copy.lastUpdated(updatedAt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }))
    : null

  useEffect(() => {
    if (open) {
      setOpenedAt(Date.now())
    }
  }, [open])

  // The dropdown's own "Refresh models" row owns the refresh call (same query key,
  // same cache). This dialog only surfaces the age: a small text affordance appears
  // when the rows it paints may be behind the gateway — older than 15 minutes, or
  // still on the cached-only path (`pricing_pending` / `free_tier_pending`).
  const catalogPending = (modelOptions.data?.providers ?? []).some(
    provider => provider.pricing_pending || provider.free_tier_pending
  )
  const stale = Boolean(modelOptions.data) && (catalogPending || Boolean(updatedAt && openedAt - updatedAt.getTime() > STALE_AFTER_MS))

  // The catalog as the gateway sent it, before custom ids are folded in: a custom
  // model the provider no longer lists is kept and labelled, never dropped. While
  // the payload is on the cached-only path we do not claim anything is gone.
  const catalogIds = useMemo(() => {
    const ids = new Map<string, Set<string>>()

    for (const provider of modelOptions.data?.providers ?? []) {
      ids.set(provider.slug, new Set(provider.models ?? []))
    }

    return ids
  }, [modelOptions.data])
  const catalogSettled = Boolean(modelOptions.data) && !catalogPending

  const providers = useMemo(
    () =>
      withCustomModels(
        (modelOptions.data?.providers ?? []).filter(provider => (provider.models ?? []).length > 0),
        customModels
      ),
    [modelOptions.data, customModels]
  )

  useEffect(() => seedKnownModels(providers), [providers])

  // `knownModels` is an input, not a detail: adoption (seedKnownModels) can
  // flip which defaults resolve visible without stored/providers changing.
  const visible = useMemo(() => effectiveVisibleKeys(stored, providers, knownModels), [stored, providers, knownModels])

  // `isPending` is the first load only; a cached catalog paints at once and
  // refreshes behind the list (react-query keeps the previous data).
  const loading = modelOptions.isPending && !modelOptions.data
  // A refresh that fails while a cached catalog is on screen keeps that catalog: `error` stays set
  // after a failed refetch even though `data` survived, so the failure alone is not a dead end.
  const failed = modelOptions.isError && !modelOptions.data
  // A background refresh that fails over a cached catalog keeps the list, but
  // the catalog is stale now — say so above it instead of silently.
  const refreshFailed = modelOptions.isError && Boolean(modelOptions.data)

  const currentModel = modelOptions.data?.model || composerModel
  const currentProvider = modelOptions.data?.provider || composerProvider

  const { filters, text: q } = useMemo(() => parseModelSearch(search), [search])
  const searching = Boolean(q) || filters.size > 0

  /** One field for the provider, one for the model: the token has to hit one of them.
   *  A model hit always outranks a provider hit (0 exact, 1 prefix, 2 substring, 3 the
   *  provider's own name), so typing `deepseek-v4` lands on the model instead of the group
   *  and typing `deepseek` still lists everything that provider offers. */
  const rankMatch = (provider: ModelOptionProvider, model: string) => {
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

  const groups = useMemo<ModelGroup[]>(
    () =>
      providers
        .map(provider => {
          const allFamilies = collapseModelFamilies(provider)
          // No query keeps the catalog's own order; a query ranks it (exact, prefix,
          // substring, provider) and ties fall back to the display name.
          const unavailableIds = new Set(provider.unavailable_models ?? [])
          // A qualifier narrows rows before ranking; a word still ranks. No text
          // keeps the catalog's own order.
          const selected = allFamilies.filter(family => {
            if (filters.size === 0) {
              return true
            }

            const price = provider.pricing?.[family.id]

            return [...filters].every(filter => {
              if (filter === 'free') {
                return Boolean(price?.free)
              }

              if (filter === 'paid') {
                return Boolean(price && !price.free && (price.input || price.output))
              }

              return unavailableIds.has(family.id)
            })
          })
          const ranked = q
            ? selected
                .map(family => ({ family, rank: rankMatch(provider, family.id) }))
                .filter(entry => entry.rank < 99)
                .sort(
                  (a, b) =>
                    a.rank - b.rank || displayModelName(a.family.id).localeCompare(displayModelName(b.family.id))
                )
            : selected.map(family => ({ family, rank: 0 }))

          return {
            allFamilies,
            families: ranked.map(entry => entry.family),
            provider
          }
        })
        .filter(group => group.families.length > 0),
    // `matches` and the qualifiers close over the query; `providers` is the other input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providers, q, filters]
  )

  const toggle = (provider: ModelOptionProvider, model: string) => {
    setVisibleModels(toggleModelVisibility($visibleModels.get(), providers, provider.slug, model), providers)
  }

  const setProviderVisible = (provider: ModelOptionProvider, next: boolean) => {
    setVisibleModels(setProviderVisibility($visibleModels.get(), providers, provider.slug, next), providers)
  }

  const resetToDefaults = async () => {
    const ok = await confirm({
      confirmLabel: copy.resetAction,
      description: copy.resetDescription,
      destructive: true,
      title: copy.resetConfirm
    })

    if (ok) {
      resetModelVisibilityKeepingCustoms(providers)
    }
  }

  const openProviders = () => {
    onOpenChange(false)
    onOpenProviders()
  }

  // Typing an id no provider lists offers to add it — same gesture as the
  // pickers, minus the switch — and the new row lands visible. Only once the
  // query matches nothing, so a partial search isn't shadowed by the offer.
  const hasMatches = groups.length > 0

  const customSlug =
    hasMatches || filters.size > 0 || search.trim().startsWith(':') ? null : customModelCandidate(search, providers)

  const renderEmpty = () => {
    if (providers.length === 0) {
      return (
        <EmptyState
          action={
            <Button onClick={openProviders} size="xs" variant="outline">
              <Plus />
              {copy.addProvider}
            </Button>
          }
          className="min-h-0 px-6 py-6"
          description={copy.noProvidersDescription}
          title={copy.noProvidersTitle}
        />
      )
    }

    return (
      <EmptyState
        className="min-h-0 px-6 py-6"
        description={customSlug ? copy.noMatchesHint : copy.noMatchesDescription}
        title={copy.noMatchesTitle(search.trim())}
      />
    )
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        bodyClassName="gap-0 overflow-hidden p-0"
        className="w-[calc(100vw-1.5rem)] max-w-lg"
        onEscapeKeyDown={event => {
          // Radix closes on Escape from its own listener, ahead of any synthetic
          // handler stopPropagation — holding it here is what lets the first
          // Escape clear the query instead of closing, wherever focus sits.
          if (search) {
            event.preventDefault()
            setSearch('')
          }
        }}
      >
        <div>
          <DialogHeader className="flex flex-row items-center justify-between gap-2 px-3 pb-1 pr-9 pt-3 text-left">
            <span className="flex min-w-0 items-baseline gap-2">
              <DialogTitle className="text-[0.8125rem]">{copy.title}</DialogTitle>
              {updatedLabel ? (
                <span className="truncate text-[0.625rem] text-(--ui-text-tertiary)">{updatedLabel}</span>
              ) : null}
            </span>
            {stale ? (
              <Button
                className="shrink-0 text-(--ui-text-tertiary)"
                disabled={modelOptions.isFetching}
                onClick={() => void refreshCatalog()}
                size="xs"
                type="button"
                variant="text"
              >
                {copy.refresh}
              </Button>
            ) : null}
          </DialogHeader>
          <div className="px-3 py-1.5">
            <SearchField
              aria-label={copy.search}
              containerClassName="w-full"
              escapeClears
              onChange={setSearch}
              placeholder={copy.search}
              value={search}
            />
          </div>

          {refreshFailed ? (
            <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2" role="alert">
              <span className="min-w-0 truncate text-xs text-destructive">{copy.refreshFailed}</span>
              <Button onClick={() => void modelOptions.refetch()} size="xs" type="button" variant="text">
                {t.common.retry}
              </Button>
            </div>
          ) : null}

          <FadeScroll className="pb-6" maxHeight="55vh" pad="0">
            {loading ? (
              <div className="px-3 py-5 text-center">
                <GlyphSpinner className="mx-auto text-sm" />
                <span className="sr-only">{copy.loadingModels}</span>
              </div>
            ) : failed ? (
              <ErrorState
                className="px-4 py-5"
                description={
                  modelOptions.error instanceof Error ? modelOptions.error.message : String(modelOptions.error)
                }
                title={copy.loadFailed}
              >
                <Button onClick={() => void modelOptions.refetch()} size="xs" type="button" variant="text">
                  {t.common.retry}
                </Button>
              </ErrorState>
            ) : providers.length === 0 || !hasMatches ? (
              renderEmpty()
            ) : null}

            {!loading && !failed && hasMatches
              ? groups.map(({ allFamilies, families, provider }) => {
                  const onCount = allFamilies.filter(family =>
                    visible.has(modelVisibilityKey(provider.slug, family.id))
                  ).length
                  const checkState = onCount === 0 ? false : onCount === allFamilies.length ? true : 'indeterminate'
                  const collapsed = collapsedProviders.includes(provider.slug) && !searching
                  // The gateway names the ids this account cannot pick; the row stays visible
                  // (the switch still records the choice) but says so and dims.
                  const unavailable = new Set(provider.unavailable_models ?? [])

                  const warning = providerWarning(provider)
                  // A provider that still needs setup (a key, a sign-in) cannot serve any
                  // of its models yet: the header wears one short status and every row under
                  // it is inert, instead of letting a switch promise something that fails.
                  const setupKind = providerSetupKind(provider)
                  const setupNeeded = setupKind !== null
                  const setupLabel = setupKind ? t.settings.toolsets[setupKind] : null

                  return (
                    <div className="pt-(--portal-space-compact) first:pt-1" key={provider.slug}>
                      <div className="flex items-center gap-2 px-3 pb-1">
                        <Checkbox
                          aria-label={copy.toggleProvider(provider.name)}
                          checked={checkState}
                          onCheckedChange={next => setProviderVisible(provider, next !== false)}
                        />
                        <RowButton
                          aria-expanded={!collapsed}
                          className="group/label flex min-h-8 min-w-0 flex-1 items-center gap-1 text-left"
                          onClick={() => toggleCollapsedProvider(provider.slug)}
                        >
                          <span className="min-w-0 truncate text-[0.625rem] font-semibold uppercase tracking-wider text-(--ui-text-secondary)">
                            <HighlightMatches foldSeparators query={q} text={provider.name} />
                          </span>
                          {setupLabel ? (
                            <span
                              className="ml-auto shrink-0 pl-2 text-[0.625rem] font-normal normal-case tracking-normal text-(--ui-text-tertiary)"
                              title={warning ?? undefined}
                            >
                              {setupLabel}
                            </span>
                          ) : null}
                          <DisclosureCaret
                            className="shrink-0 opacity-0 transition group-hover/label:opacity-100"
                            open={!collapsed}
                            size="0.625rem"
                          />
                        </RowButton>
                      </div>
                      {!collapsed &&
                        families.map(family => {
                          const { name, tag } = modelDisplayParts(family.id)
                          const key = modelVisibilityKey(provider.slug, family.id)
                          const isCurrent =
                            Boolean(currentModel) &&
                            familyModelIds(family).includes(currentModel) &&
                            (!currentProvider || catalogProviderMatches(provider, currentProvider))
                          const priced = provider.pricing?.[family.id]
                          const blocked = unavailable.has(family.id)
                          const custom = isCustomModel(customModels, provider.slug, family.id)
                          const notInCatalog =
                            custom && catalogSettled && !catalogIds.get(provider.slug)?.has(family.id)
                          const hasPrice =
                            Boolean(priced?.free) || Boolean(priced && (priced.input || priced.output))
                          const note = blocked ? copy.unavailable : notInCatalog ? copy.notInCatalog : null
                          const locked = blocked || setupNeeded
                          // The prettifier drops things that tell two rows apart (a `bor/` prefix,
                          // a `:free` token, a `-1017` version tag). Whenever the display text no
                          // longer carries the whole id, the row repeats the id verbatim underneath,
                          // never re-cased: that is what keeps 99 look-alike names distinguishable.
                          const dropsId = foldText(`${name} ${tag}`) !== foldText(family.id)

                          return (
                            <label
                              className={cn(
                                'group flex min-h-11 items-center gap-3 px-3 py-2 text-xs sm:min-h-10',
                                locked
                                  ? 'cursor-default opacity-55'
                                  : 'cursor-pointer hover:bg-(--ui-control-active-background)'
                              )}
                              key={key}
                            >
                              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="flex min-w-0 items-baseline gap-1.5">
                                  <span className="min-w-0 truncate text-xs text-foreground">
                                    <HighlightMatches foldSeparators query={q} text={name} />
                                    {tag ? <span className="text-(--ui-text-tertiary)"> {tag}</span> : null}
                                  </span>
                                </span>
                                {dropsId ? (
                                  <span className="min-w-0 truncate font-mono text-[0.625rem] text-(--ui-text-tertiary)">
                                    {family.id}
                                  </span>
                                ) : null}
                              </span>
                              {/* The row carries the decision and nothing else: the model, its
                                  price (or Free), the switch. Context lives in the model's detail,
                                  not in a list whose only job is choosing what the composer offers. */}
                              <span className="flex shrink-0 items-center justify-end gap-2">
                                {note && hasPrice ? (
                                  <span className="text-[0.625rem] text-(--ui-text-tertiary)">{note}</span>
                                ) : null}
                                <PriceTag isCurrent={isCurrent} note={hasPrice ? null : note} price={priced} />
                              </span>
                              {custom && (
                                <Button
                                  aria-label={copy.removeCustomModel}
                                  className="-my-1 text-(--ui-text-tertiary)"
                                  onClick={event => {
                                    event.preventDefault()
                                    removeCustomModel(provider.slug, family.id)
                                  }}
                                  size="icon-xs"
                                  type="button"
                                  variant="ghost"
                                >
                                  <X className="size-3" />
                                </Button>
                              )}
                              <Switch
                                aria-label={name}
                                checked={visible.has(key)}
                                disabled={locked}
                                onCheckedChange={() => toggle(provider, family.id)}
                                size="xs"
                              />
                            </label>
                          )
                        })}
                    </div>
                  )
                })
              : null}

            <CustomModelAddList
              customSlug={customSlug}
              failed={failed}
              loading={loading}
              onAdd={provider => {
                if (customSlug) {
                  addCustomModel(provider.slug, customSlug, provider)
                  setSearch('')
                }
              }}
              providers={providers}
            />
          </FadeScroll>
        </div>

        <div className="flex items-center justify-between px-3 py-2">
          <Button
            className="-ml-2 text-(--ui-text-tertiary)"
            onClick={openProviders}
            size="xs"
            type="button"
            variant="text"
          >
            {copy.addProvider}
          </Button>
          {/* Only once there is something to undo, like the sidebar view reset. */}
          {stored !== null && modelOptions.isSuccess ? (
            <Button className="-mr-2" onClick={() => void resetToDefaults()} size="xs" type="button" variant="text">
              {copy.resetToDefaults}
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** One labelled price cell: a muted `in / out` caption over the two per-million
 *  figures, on one fixed width so the column does not jitter row to row. Free
 *  models wear the badge on the same right edge. */
function PriceTag({
  isCurrent,
  note,
  price
}: {
  isCurrent: boolean
  note?: null | string
  price?: ModelPricing
}) {
  const { t } = useI18n()
  const copy = t.modelVisibility

  // A row with nothing to price (a custom id, a model the plan locks) says its state
  // in the same column, so the name keeps the width instead of losing it twice.
  if (note) {
    return <span className="flex w-32 justify-end truncate text-[0.625rem] text-(--ui-text-tertiary)">{note}</span>
  }

  if (price?.free) {
    return (
      <span className="flex w-32 justify-end">
        <Badge size="xs" variant="success">
          {t.common.free}
        </Badge>
      </span>
    )
  }

  if (!price || (!price.input && !price.output)) {
    return <span className="w-32" />
  }

  return (
    <span
      className={cn(
        'flex w-32 items-baseline justify-end gap-2',
        isCurrent ? 'text-foreground/70' : 'text-(--ui-text-tertiary)'
      )}
      title={copy.priceTitle}
    >
      <span className="text-[0.5625rem] tracking-wide opacity-45">{copy.priceInOut}</span>
      <span className="text-[0.6875rem] tabular-nums">
        {price.input || '?'} / {price.output || '?'}
      </span>
    </span>
  )
}

/** The add-as-custom-model offer for a typed id no provider lists, one row per provider. */
function CustomModelAddList({
  customSlug,
  failed,
  loading,
  onAdd,
  providers
}: {
  customSlug: null | string
  failed: boolean
  loading: boolean
  onAdd: (provider: ModelOptionProvider) => void
  providers: readonly ModelOptionProvider[]
}) {
  const { t } = useI18n()
  const copy = t.modelVisibility

  if (loading || failed || !customSlug || providers.length === 0) {
    return null
  }

  return (
    <div className="pb-1 pt-1">
      <div className="px-4 pb-1 text-[0.625rem] font-semibold uppercase tracking-wider text-(--ui-text-tertiary)">
        {copy.addCustomModel}
      </div>
      {providers.map(provider => (
        <RowButton
          className="flex min-h-11 w-full items-center gap-2 px-3 py-1 text-left text-xs hover:bg-(--ui-control-active-background) sm:min-h-0"
          key={`custom:${provider.slug}`}
          onClick={() => onAdd(provider)}
        >
          <span className="min-w-0 flex-1 truncate">
            {customSlug}
            <span className="text-(--ui-text-tertiary)"> {provider.name}</span>
          </span>
          <Plus className="size-3 shrink-0 text-(--ui-text-tertiary)" />
        </RowButton>
      ))}
    </div>
  )
}

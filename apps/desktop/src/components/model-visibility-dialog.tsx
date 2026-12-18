import type { ModelOptionProvider, ModelOptionsResult, ModelPricing } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import {
  catalogIdIndex,
  catalogPending,
  catalogProviders,
  catalogStale,
  catalogUpdatedLabel,
  currentSelection,
  customCandidateFor,
  parseModelSearch,
  providerCheckState,
  providerSetupKind,
  providerWarning,
  queryFlags,
  rankFamilies,
  rowFacts
} from '@/components/model-visibility-dialog/search'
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
import { type Translations, useI18n } from '@/i18n'
import { Plus, X } from '@/lib/icons'
import { catalogProviderMatches, modelOptionsQueryKey, requestModelOptions } from '@/lib/model-options'
import { modelDisplayParts } from '@/lib/model-status-label'
import { cn } from '@/lib/utils'
import { confirm } from '@/store/confirm'
import {
  $customModels,
  addCustomModel,
  type CustomModel,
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
  type ModelFamily,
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

  const updatedLabel = catalogUpdatedLabel(refreshedAt, modelOptions.dataUpdatedAt, copy.lastUpdated)

  useEffect(() => {
    if (open) {
      setOpenedAt(Date.now())
    }
  }, [open])

  // The dropdown's own "Refresh models" row owns the refresh call (same query key,
  // same cache). This dialog only surfaces the age: a small text affordance appears
  // when the rows it paints may be behind the gateway — older than 15 minutes, or
  // still on the cached-only path (`pricing_pending` / `free_tier_pending`).
  const catalogIsPending = useMemo(() => catalogPending(modelOptions.data), [modelOptions.data])
  const stale = catalogStale(refreshedAt ?? (modelOptions.dataUpdatedAt ? new Date(modelOptions.dataUpdatedAt) : null), openedAt, catalogIsPending)

  // The catalog as the gateway sent it, before custom ids are folded in: a custom
  // model the provider no longer lists is kept and labelled, never dropped.
  const catalogIds = useMemo(() => catalogIdIndex(modelOptions.data), [modelOptions.data])
  const catalogSettled = Boolean(modelOptions.data) && !catalogIsPending

  const providers = useMemo(
    () =>
      withCustomModels(catalogProviders(modelOptions.data), customModels),
    [modelOptions.data, customModels]
  )

  useEffect(() => seedKnownModels(providers), [providers])

  // `knownModels` is an input, not a detail: adoption (seedKnownModels) can
  // flip which defaults resolve visible without stored/providers changing.
  const visible = useMemo(() => effectiveVisibleKeys(stored, providers, knownModels), [stored, providers, knownModels])

  // `isPending` is the first load only; a cached catalog paints at once and refreshes
  // behind the list. A refresh that fails over a cached catalog keeps that catalog and
  // says so above it instead of turning the dialog into a dead end.
  const { failed, loading, refreshFailed } = queryFlags(modelOptions)

  const { currentModel, currentProvider } = currentSelection(modelOptions.data, composerModel, composerProvider)

  const { filters, text: q } = useMemo(() => parseModelSearch(search), [search])
  const searching = Boolean(q) || filters.size > 0

  const groups = useMemo<ModelGroup[]>(
    () =>
      providers
        .map(provider => {
          const allFamilies = collapseModelFamilies(provider)

          return {
            allFamilies,
            families: rankFamilies(provider, allFamilies, { filters, text: q }),
            provider
          }
        })
        .filter(group => group.families.length > 0),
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

  const customSlug = customCandidateFor(search, providers, hasMatches || filters.size > 0)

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
          <DialogTitleBar copy={copy} isFetching={modelOptions.isFetching} onRefresh={refreshCatalog} stale={stale} updatedLabel={updatedLabel} />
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

          <RefreshFailedBanner copy={copy} onRetry={() => void modelOptions.refetch()} retry={t.common.retry} show={refreshFailed} />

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
              ? groups.map(({ allFamilies, families, provider }) => (
                  <ProviderGroup
                    allFamilies={allFamilies}
                    catalogIds={catalogIds.get(provider.slug)}
                    catalogSettled={catalogSettled}
                    collapsed={collapsedProviders.includes(provider.slug) && !searching}
                    copy={copy}
                    currentModel={currentModel}
                    currentProvider={currentProvider}
                    customModels={customModels}
                    families={families}
                    key={provider.slug}
                    onRemove={removeCustomModel}
                    onToggle={toggle}
                    onToggleCollapse={toggleCollapsedProvider}
                    onToggleProvider={setProviderVisible}
                    provider={provider}
                    q={q}
                    toolsets={t.settings.toolsets}
                    visible={visible}
                  />
                ))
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

/** The dialog's own bar: what it is, how old its rows are, and the one control that
 *  appears when those rows may be behind the gateway. */
function DialogTitleBar({
  copy,
  isFetching,
  onRefresh,
  stale,
  updatedLabel
}: {
  copy: Translations['modelVisibility']
  isFetching: boolean
  onRefresh: () => Promise<void>
  stale: boolean
  updatedLabel: null | string
}) {
  return (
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
          disabled={isFetching}
          onClick={() => void onRefresh()}
          size="xs"
          type="button"
          variant="text"
        >
          {copy.refresh}
        </Button>
      ) : null}
    </DialogHeader>
  )
}

/** A background refresh that failed over a cached catalog: keep the list, say so. */
function RefreshFailedBanner({
  copy,
  onRetry,
  retry,
  show
}: {
  copy: Translations['modelVisibility']
  onRetry: () => void
  retry: string
  show: boolean
}) {
  if (!show) {
    return null
  }

  return (
    <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2" role="alert">
      <span className="min-w-0 truncate text-xs text-destructive">{copy.refreshFailed}</span>
      <Button onClick={onRetry} size="xs" type="button" variant="text">
        {retry}
      </Button>
    </div>
  )
}

interface ProviderGroupProps {
  allFamilies: ReturnType<typeof collapseModelFamilies>
  catalogIds?: Set<string>
  catalogSettled: boolean
  collapsed: boolean
  copy: Translations['modelVisibility']
  currentModel: string
  currentProvider: string
  customModels: readonly CustomModel[]
  families: ReturnType<typeof collapseModelFamilies>
  onRemove: (providerSlug: string, model: string) => void
  onToggle: (provider: ModelOptionProvider, model: string) => void
  onToggleCollapse: (slug: string) => void
  onToggleProvider: (provider: ModelOptionProvider, next: boolean) => void
  provider: ModelOptionProvider
  q: string
  toolsets: Translations['settings']['toolsets']
  visible: Set<string>
}

/** One provider: a header that says at most two words about its setup state, then its
 *  rows. Split out of the dialog so each piece keeps its own complexity budget. */
function ProviderGroup({
  allFamilies,
  catalogIds,
  catalogSettled,
  collapsed,
  copy,
  currentModel,
  currentProvider,
  customModels,
  families,
  onRemove,
  onToggle,
  onToggleCollapse,
  onToggleProvider,
  provider,
  q,
  toolsets,
  visible
}: ProviderGroupProps) {
  const checkState = providerCheckState(allFamilies, family =>
    visible.has(modelVisibilityKey(provider.slug, family.id))
  )
  // The gateway's method decides the words: an OAuth provider is signed in, not keyed.
  // The full warning sentence (often naming an env var) lives in the status tooltip.
  const setupKind = providerSetupKind(provider)
  const warning = providerWarning(provider)

  return (
    <div className="pt-(--portal-space-compact) first:pt-1">
      <div className="flex items-center gap-2 px-3 pb-1">
        <Checkbox
          aria-label={copy.toggleProvider(provider.name)}
          checked={checkState}
          onCheckedChange={next => onToggleProvider(provider, next !== false)}
        />
        <RowButton
          aria-expanded={!collapsed}
          className="group/label flex min-h-8 min-w-0 flex-1 items-center gap-1 text-left"
          onClick={() => onToggleCollapse(provider.slug)}
        >
          <span className="min-w-0 truncate text-[0.625rem] font-semibold uppercase tracking-wider text-(--ui-text-secondary)">
            <HighlightMatches foldSeparators query={q} text={provider.name} />
          </span>
          {setupKind ? (
            <span
              className="ml-auto shrink-0 pl-2 text-[0.625rem] font-normal normal-case tracking-normal text-(--ui-text-tertiary)"
              title={warning ?? undefined}
            >
              {toolsets[setupKind]}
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
        families.map(family => (
          <ModelRow
            catalogSettled={catalogSettled}
            copy={copy}
            currentModel={currentModel}
            currentProvider={currentProvider}
            customModels={customModels}
            family={family}
            inCatalog={catalogIds ? catalogIds.has(family.id) : true}
            key={modelVisibilityKey(provider.slug, family.id)}
            locked={setupKind !== null}
            onRemove={onRemove}
            onToggle={onToggle}
            provider={provider}
            q={q}
            visible={visible}
          />
        ))}
    </div>
  )
}

interface ModelRowProps {
  catalogSettled: boolean
  copy: Translations['modelVisibility']
  currentModel: string
  currentProvider: string
  customModels: readonly CustomModel[]
  family: ModelFamily
  inCatalog: boolean
  locked: boolean
  onRemove: (providerSlug: string, model: string) => void
  onToggle: (provider: ModelOptionProvider, model: string) => void
  provider: ModelOptionProvider
  q: string
  visible: Set<string>
}

/** One model: the name (plus its variant tag), the id whenever the pretty name drops
 *  part of it, its state in the price column, and the switch. */
function ModelRow({
  catalogSettled,
  copy,
  currentModel,
  currentProvider,
  customModels,
  family,
  inCatalog,
  locked,
  onRemove,
  onToggle,
  provider,
  q,
  visible
}: ModelRowProps) {
  const display = modelDisplayParts(family.id)
  const facts = rowFacts({
    catalogSettled,
    copy,
    currentModel,
    currentProvider,
    custom: isCustomModel(customModels, provider.slug, family.id),
    display,
    family,
    inCatalog,
    locked,
    matchesCurrentProvider: catalogProviderMatches(provider, currentProvider),
    provider
  })
  const { dropsId, hasPrice, inert, isCurrent, key, name, note, price, tag } = facts

  return (
    <label
      className={cn(
        'group flex min-h-11 items-center gap-3 px-3 py-2 text-xs sm:min-h-10',
        inert ? 'cursor-default opacity-55' : 'cursor-pointer hover:bg-(--ui-control-active-background)'
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="min-w-0 truncate text-xs text-foreground">
            <HighlightMatches foldSeparators query={q} text={name} />
            {tag ? <span className="text-(--ui-text-tertiary)"> {tag}</span> : null}
          </span>
        </span>
        {dropsId ? (
          <span className="min-w-0 truncate font-mono text-[0.625rem] text-(--ui-text-tertiary)">{family.id}</span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center justify-end gap-2">
        {note && hasPrice ? <span className="text-[0.625rem] text-(--ui-text-tertiary)">{note}</span> : null}
        <PriceTag isCurrent={isCurrent} note={hasPrice ? null : note} price={price} />
      </span>
      {facts.custom && (
        <Button
          aria-label={copy.removeCustomModel}
          className="-my-1 text-(--ui-text-tertiary)"
          onClick={event => {
            event.preventDefault()
            onRemove(provider.slug, family.id)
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
        disabled={inert}
        onCheckedChange={() => onToggle(provider, family.id)}
        size="xs"
      />
    </label>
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

import type { ModelOptionProvider, ModelOptionsResult, ModelPricing } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DisclosureCaret } from '@/components/ui/disclosure-caret'
import { EmptyState } from '@/components/ui/empty-state'
import { ErrorState } from '@/components/ui/error-state'
import { GlyphSpinner } from '@/components/ui/glyph-spinner'
import { HighlightMatches } from '@/components/ui/highlight-matches'
import { RowButton } from '@/components/ui/row-button'
import { Switch } from '@/components/ui/switch'
import type { HermesGateway } from '@/hermes'
import { useI18n } from '@/i18n'
import { contextBudgetLabel } from '@/lib/context-variant'
import { Plus, Search, X } from '@/lib/icons'
import { catalogProviderMatches, modelOptionsQueryKey, requestModelOptions } from '@/lib/model-options'
import { displayModelName, modelDisplayParts } from '@/lib/model-status-label'
import { foldIncludes, normalize } from '@/lib/text'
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

/** One switchable row, flattened out of the provider groups so the keyboard
 *  cursor can step across provider boundaries. */
interface ModelRow {
  key: string
  model: string
  provider: ModelOptionProvider
}

interface ModelGroup {
  allFamilies: ReturnType<typeof collapseModelFamilies>
  families: ReturnType<typeof collapseModelFamilies>
  provider: ModelOptionProvider
}

/** Rows are highlighted rather than DOM-focused (focus stays in the search
 *  field so typing keeps working), matching the status-bar model menu. */
const ACTIVE_ROW = 'data-kb-active'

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
  const [activeKey, setActiveKey] = useState<null | string>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const stored = useStore($visibleModels)
  const knownModels = useStore($knownModels)
  const collapsedProviders = useStore($collapsedProviders)
  const customModels = useStore($customModels)
  const composerModel = useStore($currentModel)
  const composerProvider = useStore($currentProvider)

  const modelOptions = useQuery({
    queryKey: modelOptionsQueryKey(profile, sessionId, ownerConnectionId),
    queryFn: (): Promise<ModelOptionsResult> =>
      requestModelOptions({ gateway: gw, profile, request: ownerModelOptionsRequest(gw, sessionId), sessionId }),
    enabled: open
  })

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

  const q = normalize(search)

  const matches = (provider: ModelOptionProvider, model: string) =>
    !q || foldIncludes(`${model} ${provider.name} ${provider.slug} ${displayModelName(model)}`, q)

  const groups = useMemo<ModelGroup[]>(
    () =>
      providers
        .map(provider => {
          const allFamilies = collapseModelFamilies(provider)

          return {
            allFamilies,
            families: allFamilies.filter(family => matches(provider, family.id)),
            provider
          }
        })
        .filter(group => group.families.length > 0),
    // `matches` closes over the query; `providers` is the other input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providers, q]
  )

  const rows = useMemo<ModelRow[]>(
    () =>
      groups.flatMap(({ families, provider }) =>
        collapsedProviders.includes(provider.slug) && !q
          ? []
          : families.map(family => ({ key: modelVisibilityKey(provider.slug, family.id), model: family.id, provider }))
      ),
    [collapsedProviders, groups, q]
  )

  // Typing starts a new list, so the old cursor must not survive into it.
  useEffect(() => {
    setActiveKey(null)
  }, [q])

  useEffect(() => {
    if (activeKey === null) {
      return
    }

    // jsdom has no scrollIntoView; the highlight still moves there.
    listRef.current?.querySelector(`[${ACTIVE_ROW}]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [activeKey])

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

  const activeRowIndex = rows.findIndex(row => row.key === activeKey)
  const activeRow = activeRowIndex === -1 ? undefined : rows[activeRowIndex]
  const activeLabel = activeRow
    ? `${displayModelName(activeRow.model)}, ${activeRow.provider.name}, ${activeRowIndex + 1}/${rows.length}`
    : ''

  const step = (direction: 1 | -1) => {
    if (rows.length === 0) {
      return
    }

    const index = rows.findIndex(row => row.key === activeKey)
    const next = index === -1 ? (direction === 1 ? 0 : rows.length - 1) : index + direction

    setActiveKey(rows[(next + rows.length) % rows.length].key)
  }

  const handleNavKeyDown = (event: KeyboardEvent<HTMLDivElement>): boolean => {
    const inSearch = event.target instanceof HTMLInputElement
    // Arrows/Home/End steer the list only from the search field or inside the
    // list itself; from the footer or close button the focused control keeps
    // its keys. (Escape stays dialog-wide below.)
    const inList = event.target instanceof Element && Boolean(listRef.current?.contains(event.target))

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!inSearch && !inList) {
        return true
      }

      event.preventDefault()
      step(event.key === 'ArrowDown' ? 1 : -1)

      return true
    }

    if (event.key === 'Home' || event.key === 'End') {
      // Home/End reach the list from the search field. A typed query keeps the caret's own
      // Home/End, so editing a long search still works.
      if ((!inSearch && !inList) || (inSearch && search)) {
        return true
      }

      if (rows.length > 0) {
        event.preventDefault()
        setActiveKey((event.key === 'Home' ? rows[0] : rows[rows.length - 1]).key)
      }

      return true
    }

    return false
  }

  const handleActivateKeyDown = (event: KeyboardEvent<HTMLDivElement>): boolean => {
    const inSearch = event.target instanceof HTMLInputElement

    if (!(event.key === 'Enter' || (event.key === ' ' && !inSearch))) {
      return false
    }

    // Enter acts on the highlighted row from the search field; Space only does so where a
    // space cannot be text (a focused row), so a multi-word query keeps its spaces. A focused
    // control (provider header button, switch, checkbox, …) keeps its own native keys — the
    // row toggle must never steal Enter/Space from the surface that has focus.
    const onControl =
      event.target instanceof Element &&
      event.target.closest('button, a, select, textarea, [role="switch"], [role="checkbox"]')

    if (onControl || (event.key === 'Enter' && !inSearch)) {
      return true
    }

    const row = rows.find(candidate => candidate.key === activeKey)

    if (row) {
      event.preventDefault()
      toggle(row.provider, row.model)
    }

    return true
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (handleNavKeyDown(event) || handleActivateKeyDown(event)) {
      return
    }

    if (event.key === 'Escape' && search) {
      // First Escape clears the query, wherever focus sits in the dialog; the next one closes it.
      event.preventDefault()
      event.stopPropagation()
      setSearch('')
    }
  }

  // Typing an id no provider lists offers to add it — same gesture as the
  // pickers, minus the switch — and the new row lands visible. Only once the
  // query matches nothing, so a partial search isn't shadowed by the offer.
  const hasMatches = groups.length > 0

  const customSlug = hasMatches ? null : customModelCandidate(search, providers)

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
        onKeyDown={handleKeyDown}
      >
        <div>
          <DialogHeader className="px-3 pb-1 pt-3">
            <DialogTitle className="text-[0.8125rem]">{copy.title}</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-1.5 px-3 py-1.5">
            <Search className="pointer-events-none size-3.5 shrink-0 text-muted-foreground/70" />
            <input
              aria-label={copy.search}
              autoFocus
              className="h-5 w-full bg-transparent text-xs text-foreground placeholder:text-(--ui-text-tertiary)"
              onChange={event => setSearch(event.target.value)}
              placeholder={copy.search}
              type="text"
              value={search}
            />
            <span aria-live="polite" className="sr-only">
              {activeLabel}
            </span>
          </div>

          {refreshFailed ? (
            <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2" role="alert">
              <span className="min-w-0 truncate text-xs text-destructive">{copy.refreshFailed}</span>
              <Button onClick={() => void modelOptions.refetch()} size="xs" type="button" variant="text">
                {t.common.retry}
              </Button>
            </div>
          ) : null}

          <div className="max-h-[55vh] overflow-y-auto pb-1" ref={listRef}>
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
                  const collapsed = collapsedProviders.includes(provider.slug) && !q

                  return (
                    <div key={provider.slug}>
                      <div className="flex items-center gap-2 px-3 pb-0.5 pt-1">
                        <RowButton
                          aria-expanded={!collapsed}
                          className="group/label flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left sm:min-h-0"
                          onClick={() => toggleCollapsedProvider(provider.slug)}
                        >
                          <span className="min-w-0 truncate text-[0.625rem] font-semibold uppercase tracking-wider text-(--ui-text-secondary)">
                            <HighlightMatches foldSeparators query={search} text={provider.name} />
                          </span>
                          <DisclosureCaret
                            className="shrink-0 opacity-0 transition group-hover/label:opacity-100"
                            open={!collapsed}
                            size="0.625rem"
                          />
                        </RowButton>
                        <Checkbox
                          aria-label={copy.toggleProvider(provider.name)}
                          checked={checkState}
                          onCheckedChange={next => setProviderVisible(provider, next !== false)}
                        />
                      </div>

                      {!collapsed &&
                        families.map(family => {
                          const { name, tag } = modelDisplayParts(family.id)
                          const key = modelVisibilityKey(provider.slug, family.id)
                          const active = activeKey === key
                          const isCurrent =
                            Boolean(currentModel) &&
                            familyModelIds(family).includes(currentModel) &&
                            (!currentProvider || catalogProviderMatches(provider, currentProvider))
                          const context = provider.capabilities?.[family.id]?.context_window

                          return (
                            <label
                              className={cn(
                                'group flex min-h-11 cursor-pointer items-center gap-2 px-3 py-1 text-xs hover:bg-(--ui-control-active-background) sm:min-h-0',
                                active && 'bg-(--ui-control-active-background)'
                              )}
                              key={key}
                              onClick={() => setActiveKey(key)}
                              {...(active ? { [ACTIVE_ROW]: '' } : {})}
                            >
                              <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                                <HighlightMatches foldSeparators query={search} text={name} />
                                {tag ? <span className="text-(--ui-text-tertiary)"> {tag}</span> : null}
                              </span>
                              {/* Fixed-width meta columns keep context and price aligned
                                  down the list instead of ragging with each value. */}
                              <span className="flex shrink-0 items-center justify-end gap-2.5 sm:w-28">
                                {typeof context === 'number' && context > 0 ? (
                                  <span
                                    className="w-8 text-right text-[0.6875rem] tabular-nums text-(--ui-text-tertiary)"
                                    title={copy.contextTitle}
                                  >
                                    {contextBudgetLabel(context)}
                                  </span>
                                ) : (
                                  <span className="w-8" />
                                )}
                                <PriceTag isCurrent={isCurrent} price={provider.pricing?.[family.id]} />
                              </span>
                              {isCustomModel(customModels, provider.slug, family.id) && (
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
          </div>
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

/** `$3 / $15` per million tokens, or a Free tag. The current row's price sits on
 *  the highlighted surface, so it inherits that contrast. */
function PriceTag({ isCurrent, price }: { isCurrent: boolean; price?: ModelPricing }) {
  const { t } = useI18n()
  const copy = t.modelVisibility

  if (!price) {
    return null
  }

  if (price.free) {
    return (
      <span className="hidden w-20 justify-end sm:flex">
        <Badge className="shrink-0" size="xs" variant="success">
          {t.common.free}
        </Badge>
      </span>
    )
  }

  if (!price.input && !price.output) {
    return null
  }

  return (
    <span
      className={cn(
        'hidden w-20 whitespace-nowrap text-right text-[0.6875rem] tabular-nums sm:block',
        isCurrent ? 'text-foreground/70' : 'text-(--ui-text-tertiary)'
      )}
      title={copy.priceTitle}
    >
      {price.input || '?'} / {price.output || '?'}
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

import { useMemo, useState, type ReactNode, type Ref } from 'react'
import type { ClaraHarnessConnection, ClaraModel } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@clara/ui/components/command'
import { cn } from '@clara/ui/lib/utils'
import { HarnessIdentity, HarnessTabs } from '@/components/chat/harness-selector'
import { HarnessIcon } from '@/components/harness/harness-icon'
import {
  adapterLabel,
  defaultHarnessKind,
  harnessKindOptions,
  harnessModelSearchDocument,
  harnessModelSearchValue,
  harnessOptionSummary,
  isHarnessReady,
} from '@/features/models/harness-models'
import {
  modelFavoriteFor,
  modelFavoriteKey,
  modelOptionsForKind,
  resolveModelFavorites,
} from '@/features/models/model-favorites'
import { searchModelGroups } from '@/features/models/model-search-groups'
import { useHarnessModelOptions } from '@/features/models/use-harness-models'
import { useModelFavorites } from '@/features/models/use-model-favorites'
import { orderModelGroups, type PinnedModel } from '@/features/models/picker-order'
import { CheckIcon, StarIcon, WarningCircleIcon } from '@phosphor-icons/react'

export type HarnessModelSelection = {
  harnessID: string
  harnessKind: string
  harnessLabel: string
  providerID: string
  modelID: string
}

function ModelRow({
  harness,
  model,
  selected,
  favorited,
  onToggleFavorite,
  onSelect,
}: {
  harness: ClaraHarnessConnection
  model: ClaraModel
  selected: boolean
  favorited: boolean
  onToggleFavorite?: () => void
  onSelect: () => void
}) {
  const favoriteLabel = favorited
    ? `Remove ${model.name} from favorites`
    : `Add ${model.name} to favorites`

  return (
    <CommandItem
      value={harnessModelSearchValue({ harness, model })}
      onSelect={onSelect}
      title={adapterLabel(harness)}
      className="gap-2"
    >
      <HarnessIcon kind={harness.kind} />
      <span className="min-w-0 flex-1 truncate">{model.name}</span>
      <Text as="span" size="micro" font="mono" tone="muted" className="truncate">
        {model.providerID}/{model.modelID}
      </Text>
      {selected && <CheckIcon className="size-3.5" />}
      {onToggleFavorite && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={favoriteLabel}
          aria-pressed={favorited}
          title={favoriteLabel}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            onToggleFavorite()
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
          }}
          className={cn(
            'shrink-0 transition-opacity',
            favorited
              ? 'text-primary opacity-100 hover:text-primary'
              : 'text-muted-foreground opacity-0 group-hover/command-item:opacity-100 group-focus-within/command-item:opacity-100 group-data-[selected=true]/command-item:opacity-100 focus-visible:opacity-100'
          )}
        >
          <StarIcon
            aria-hidden="true"
            weight={favorited ? 'fill' : 'regular'}
            className="size-3.5"
          />
        </Button>
      )}
    </CommandItem>
  )
}

/**
 * The harness filter and the searchable model list. Mount it with its dialog:
 * the filter and the pinned model are fixed from the first render.
 */
export function ModelBrowser({
  harnesses,
  locked = false,
  started = false,
  currentKind,
  current,
  emptyMessage,
  searchRef,
  className,
  children,
  onSelect,
}: {
  /** The harnesses set up for this target, online or not. */
  harnesses: readonly ClaraHarnessConnection[]
  /** Only one harness applies, so there is nothing to filter. */
  locked?: boolean
  /** The thread has started and keeps its harness; shown beside its name. */
  started?: boolean
  /** The kind the target uses now, selected first when it is ready. */
  currentKind?: string
  current?: { harnessID?: string; providerID?: string; modelID?: string }
  emptyMessage?: ReactNode
  searchRef?: Ref<HTMLInputElement>
  /** Lays out the list and the children, below the harness row. */
  className?: string
  /** Shown beside or below the list. */
  children?: ReactNode
  onSelect: (selection: HarnessModelSelection) => void
}) {
  // `undefined` keeps the default filter; `null` is an explicit "All".
  const [choice, setChoice] = useState<string | null | undefined>(undefined)
  const [view, setView] = useState<'favorites' | 'harness'>('harness')
  const [query, setQuery] = useState('')
  const [pinned] = useState<PinnedModel | null>(() =>
    current?.harnessID && current.providerID && current.modelID
      ? {
          harnessID: current.harnessID,
          providerID: current.providerID,
          modelID: current.modelID,
        }
      : null
  )
  const favoritesView = view === 'favorites'
  const kinds = useMemo(() => harnessKindOptions(harnesses), [harnesses])
  const single = locked || kinds.length <= 1
  const kind = single
    ? undefined
    : choice === undefined
      ? defaultHarnessKind(kinds, currentKind)
      : (choice ?? undefined)
  // A locked thread keeps its own catalog, so a cached list still shows offline.
  const modelHarnesses = useMemo(
    () => (locked ? harnesses : harnesses.filter(isHarnessReady)),
    [harnesses, locked]
  )
  const options = useHarnessModelOptions(modelHarnesses)
  const regularOptions = useMemo(
    () => modelOptionsForKind(options.options, kind),
    [kind, options.options]
  )
  const favorites = useModelFavorites()
  const currentHarnessID = current?.harnessID
  const resolvedFavorites = useMemo(
    () =>
      resolveModelFavorites({
        favorites: favorites.favorites,
        options: options.options,
        ...(currentHarnessID ? { currentHarnessID } : {}),
      }),
    [currentHarnessID, favorites.favorites, options.options]
  )
  const shownKind = single ? kinds[0] : kinds.find((option) => option.kind === kind)
  const unavailable = shownKind && shownKind.status !== 'ready' ? shownKind : undefined
  const groups = useMemo(
    () =>
      orderModelGroups(
        regularOptions.map(({ harness, model }) => ({
          ...model,
          harnessID: harness.harnessID,
          harness,
        })),
        pinned
      ),
    [pinned, regularOptions]
  )
  const favoriteGroups = useMemo(
    () =>
      orderModelGroups(
        resolvedFavorites.map(({ option }) => ({
          ...option.model,
          harnessID: option.harness.harnessID,
          harness: option.harness,
        })),
        pinned
      ),
    [pinned, resolvedFavorites]
  )
  const shownGroups = favoritesView ? favoriteGroups : groups
  const visibleGroups = useMemo(
    () =>
      searchModelGroups(shownGroups, query, (model) =>
        harnessModelSearchDocument({ harness: model.harness, model })
      ),
    [query, shownGroups]
  )
  const favoriteTab = {
    selected: favoritesView,
    onSelect: () => setView('favorites'),
  }

  const toggleFavorite = favorites.toggleFavorite
  const catalogError = (
    <span className="inline-flex flex-col items-center gap-2">
      <span className="inline-flex items-center gap-1.5">
        <WarningCircleIcon className="size-3.5" />
        Could not load models from every adapter.
      </span>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0 text-xs"
        onClick={options.refetch}
      >
        Try again
      </Button>
    </span>
  )

  return (
    <>
      <div className="shrink-0">
        {single ? (
          <HarnessIdentity
            harnesses={harnesses}
            locked={started}
            favorites={{ ...favoriteTab, onSelectHarness: () => setView('harness') }}
          />
        ) : (
          <HarnessTabs
            options={kinds}
            selected={kind}
            onSelect={(next) => {
              setView('harness')
              setChoice(next ?? null)
            }}
            favorites={favoriteTab}
          />
        )}
      </div>
      <div className={cn('flex min-h-0 flex-1 flex-col', className)}>
        <Command
          shouldFilter={false}
          className="h-auto min-h-40 min-w-0 flex-1 rounded-none! bg-transparent max-md:shrink-0"
        >
          <CommandInput
            ref={searchRef}
            value={query}
            onValueChange={setQuery}
            placeholder="Search models…"
          />
          <CommandList className="max-h-none min-h-0 flex-1 max-md:max-h-[38dvh]">
            <CommandEmpty>
              {favoritesView ? (
                favorites.pending ? (
                  'Loading favorite models…'
                ) : favorites.failed && !favorites.hasData ? (
                  <span className="inline-flex flex-col items-center gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <WarningCircleIcon className="size-3.5" />
                      Could not load favorite models.
                    </span>
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs"
                      onClick={favorites.refetch}
                    >
                      Try again
                    </Button>
                  </span>
                ) : favorites.favorites.length === 0 ? (
                  'No favorite models yet. Star a model to keep it here.'
                ) : options.pending && favoriteGroups.length === 0 ? (
                  'Loading models…'
                ) : options.failed && favoriteGroups.length === 0 ? (
                  catalogError
                ) : favoriteGroups.length === 0 ? (
                  'None of your favorite models are available right now.'
                ) : (
                  (emptyMessage ?? 'No models found.')
                )
              ) : unavailable ? (
                `${harnessOptionSummary(unavailable)}. Models load when it reconnects.`
              ) : options.pending ? (
                'Loading models…'
              ) : options.failed ? (
                catalogError
              ) : modelHarnesses.length === 0 ? (
                (emptyMessage ?? 'No active adapter is available.')
              ) : (
                (emptyMessage ?? 'No models found.')
              )}
            </CommandEmpty>
            {visibleGroups.map((group) => (
              <CommandGroup key={group.provider} heading={group.provider}>
                {group.models.map((model) => {
                  const favorite = modelFavoriteFor(model.harness, model)
                  const favorited = favorites.favoriteKeys.has(modelFavoriteKey(favorite))
                  const selected =
                    model.harnessID === current?.harnessID &&
                    model.providerID === current?.providerID &&
                    model.modelID === current?.modelID
                  return (
                    <ModelRow
                      key={`${model.harnessID}/${model.providerID}/${model.modelID}`}
                      harness={model.harness}
                      model={model}
                      selected={selected}
                      favorited={favorited}
                      onToggleFavorite={toggleFavorite ? () => toggleFavorite(favorite) : undefined}
                      onSelect={() =>
                        onSelect({
                          harnessID: model.harnessID,
                          harnessKind: model.harness.kind,
                          harnessLabel: model.harness.label,
                          providerID: model.providerID,
                          modelID: model.modelID,
                        })
                      }
                    />
                  )
                })}
              </CommandGroup>
            ))}
          </CommandList>
          {options.failed && shownGroups.length > 0 && (
            <Text
              as="div"
              size="xs"
              tone="muted"
              className="flex shrink-0 items-center gap-2 px-2 py-1"
            >
              <WarningCircleIcon className="size-3.5 shrink-0" />
              Some models could not load.
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs"
                onClick={options.refetch}
              >
                Try again
              </Button>
            </Text>
          )}
          {favoritesView && favorites.failed && favorites.hasData && (
            <Text
              as="div"
              size="xs"
              tone="muted"
              className="flex shrink-0 items-center gap-2 px-2 py-1"
            >
              <WarningCircleIcon className="size-3.5 shrink-0" />
              Could not refresh favorite models.
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs"
                onClick={favorites.refetch}
              >
                Try again
              </Button>
            </Text>
          )}
        </Command>
        {children}
      </div>
    </>
  )
}

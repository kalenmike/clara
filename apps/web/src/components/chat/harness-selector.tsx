import { useState } from 'react'
import type { ClaraHarnessConnection } from '@clara/api-contract'
import { harnessKindLabel } from '@clara/shared-types'
import { Tabs, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { HarnessIcon } from '@/components/harness/harness-icon'
import {
  adapterLabel,
  harnessOptionSummary,
  isHarnessReady,
  type HarnessKindOption,
} from '@/features/models/harness-models'
import { LockKeyIcon, StarIcon, WifiSlashIcon } from '@phosphor-icons/react'

const ALL_LABEL = 'All harnesses'
const ALL_VALUE = 'all'
const FAVORITES_VALUE = 'favorites'
const HARNESS_VALUE = 'harness'
const LIST_CLASS = 'h-10! min-w-0 shrink-0 max-md:h-11! max-md:p-0!'
const TRIGGER_CLASS = 'w-10 flex-none max-md:w-11'

function FavoriteIcon({ selected }: { selected: boolean }) {
  return (
    <StarIcon
      aria-hidden="true"
      weight={selected ? 'fill' : 'regular'}
      className="size-4 max-md:size-5"
    />
  )
}

const CLUSTER_SPOTS: Record<number, readonly string[]> = {
  2: ['top-0 left-0', 'right-0 bottom-0'],
  3: ['top-0 left-1/2 -translate-x-1/2', 'bottom-0 left-0', 'right-0 bottom-0'],
}

/** The ready harnesses' own marks, grouped into one icon for "All". */
function HarnessCluster({ kinds }: { kinds: readonly string[] }) {
  const shown = kinds.slice(0, 3)
  return (
    <span aria-hidden="true" className="relative block size-[1.375rem]">
      {shown.map((kind, index) => (
        <span
          key={kind}
          className={cn('absolute rounded-full bg-popover', CLUSTER_SPOTS[shown.length]?.[index])}
        >
          <HarnessIcon
            kind={kind}
            className={shown.length > 2 ? 'size-[0.6875rem]' : 'size-[0.8125rem]'}
          />
        </span>
      ))}
    </span>
  )
}

/**
 * Icon tabs that filter the model list by harness. The caption names the
 * selected tab, or the one being pointed at, so an offline harness can explain
 * itself on touch screens too. Offline tabs stay focusable for that reason.
 */
export type FavoritesTab = {
  selected: boolean
  onSelect: () => void
}

export function HarnessTabs({
  options,
  selected,
  onSelect,
  favorites,
}: {
  options: readonly HarnessKindOption[]
  /** The kind the list is filtered to; undefined shows every ready harness. */
  selected: string | undefined
  onSelect: (kind: string | undefined) => void
  /** When supplied, a Favorites tab sits before the harness tabs. */
  favorites?: FavoritesTab
}) {
  const [previewed, setPreviewed] = useState<string | null>(null)
  const ready = options.filter((option) => option.status === 'ready')
  const showAll = ready.length > 1
  const activeValue = favorites?.selected
    ? FAVORITES_VALUE
    : (selected ?? (showAll ? ALL_VALUE : ''))
  const captionFor = (kind: string | undefined) => {
    const option = options.find((item) => item.kind === kind)
    if (option) return harnessOptionSummary(option)
    return showAll ? ALL_LABEL : 'No harness is available'
  }
  const caption =
    previewed === FAVORITES_VALUE || (previewed === null && favorites?.selected)
      ? 'Favorites'
      : captionFor(previewed === null ? selected : previewed === ALL_VALUE ? undefined : previewed)

  const change = (value: string) => {
    if (value === FAVORITES_VALUE) {
      favorites?.onSelect()
      return
    }
    if (value === ALL_VALUE) {
      onSelect(undefined)
      return
    }
    const option = options.find((item) => item.kind === value)
    if (!option) return
    setPreviewed(value)
    if (option.status === 'ready') onSelect(value)
  }

  const preview = (key: string) => ({
    onPointerEnter: () => setPreviewed(key),
    onPointerLeave: (event: React.PointerEvent) => {
      // A finger lifts right after a tap; keep the reason on screen.
      if (event.pointerType === 'mouse') setPreviewed(null)
    },
    onFocus: () => setPreviewed(key),
    onBlur: () => setPreviewed(null),
  })

  return (
    <div className="flex min-w-0 items-center gap-3 border-b px-3 pt-1.5">
      <Tabs value={activeValue} onValueChange={change} activationMode="manual" className="contents">
        <TabsList aria-label="Harness" className={LIST_CLASS}>
          {favorites ? (
            <TabsTrigger
              value={FAVORITES_VALUE}
              aria-controls={undefined}
              aria-label="Favorites"
              icon={<FavoriteIcon selected={favorites.selected} />}
              className={TRIGGER_CLASS}
              {...preview(FAVORITES_VALUE)}
            />
          ) : null}
          {showAll ? (
            <TabsTrigger
              value={ALL_VALUE}
              aria-controls={undefined}
              aria-label={ALL_LABEL}
              icon={<HarnessCluster kinds={ready.map((option) => option.kind)} />}
              className={TRIGGER_CLASS}
              {...preview(ALL_VALUE)}
            />
          ) : null}
          {options.map((option) => {
            const available = option.status === 'ready'
            return (
              <TabsTrigger
                key={option.kind}
                value={option.kind}
                aria-controls={undefined}
                aria-label={harnessOptionSummary(option)}
                aria-disabled={!available}
                icon={
                  <span className="relative block size-4 max-md:size-5">
                    <HarnessIcon
                      kind={option.kind}
                      className={cn('size-4 max-md:size-5', !available && 'opacity-40 grayscale')}
                    />
                    {!available && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-1 -bottom-1 rounded-full bg-popover p-px"
                      >
                        <WifiSlashIcon className="size-3" />
                      </span>
                    )}
                  </span>
                }
                className={cn(TRIGGER_CLASS, !available && 'cursor-not-allowed')}
                {...preview(option.kind)}
              />
            )
          })}
        </TabsList>
      </Tabs>
      <Text as="span" variant="caption" tone="muted" className="min-w-0 truncate">
        {caption}
      </Text>
    </div>
  )
}

/** One harness and nothing to switch to: a line instead of harness tabs. */
export function HarnessIdentity({
  harnesses,
  locked,
  favorites,
}: {
  /** The adapters of one harness kind. */
  harnesses: readonly ClaraHarnessConnection[]
  /** The thread has started, so its harness can no longer change. */
  locked: boolean
  /** Adds the Favorites tab and a way back to the fixed harness. */
  favorites?: FavoritesTab & { onSelectHarness: () => void }
}) {
  const harness = harnesses[0]
  // A connection without a kind is a placeholder while the list loads.
  if (!harness?.kind) {
    if (!favorites) return null
    return (
      <div className="flex min-w-0 items-center gap-3 border-b px-3 pt-1.5">
        <Tabs
          value={favorites.selected ? FAVORITES_VALUE : ''}
          onValueChange={favorites.onSelect}
          activationMode="manual"
          className="contents"
        >
          <TabsList aria-label="Harness" className={LIST_CLASS}>
            <TabsTrigger
              value={FAVORITES_VALUE}
              aria-controls={undefined}
              aria-label="Favorites"
              icon={<FavoriteIcon selected={favorites.selected} />}
              className={TRIGGER_CLASS}
            />
          </TabsList>
        </Tabs>
      </div>
    )
  }
  const ready = harnesses.some(isHarnessReady)
  const label =
    harnesses.length === 1
      ? adapterLabel(harness)
      : `${harnessKindLabel(harness.kind)} · ${harnesses.filter(isHarnessReady).length} of ${harnesses.length} online`

  if (favorites) {
    const change = (value: string) => {
      if (value === FAVORITES_VALUE) favorites.onSelect()
      else if (value === HARNESS_VALUE) favorites.onSelectHarness()
    }
    return (
      <div className="flex min-w-0 items-center gap-3 border-b px-3 pt-1.5">
        <Tabs
          value={favorites.selected ? FAVORITES_VALUE : HARNESS_VALUE}
          onValueChange={change}
          activationMode="manual"
          className="contents"
        >
          <TabsList aria-label="Harness" className={LIST_CLASS}>
            <TabsTrigger
              value={FAVORITES_VALUE}
              aria-controls={undefined}
              aria-label="Favorites"
              icon={<FavoriteIcon selected={favorites.selected} />}
              className={TRIGGER_CLASS}
            />
            <TabsTrigger
              value={HARNESS_VALUE}
              aria-controls={undefined}
              aria-label={label}
              icon={
                <HarnessIcon
                  kind={harness.kind}
                  className={cn('size-4 max-md:size-5', !ready && 'opacity-40 grayscale')}
                />
              }
              className={TRIGGER_CLASS}
            />
          </TabsList>
        </Tabs>
        <Text
          as="span"
          variant="caption"
          tone="muted"
          className="flex min-w-0 flex-1 items-center gap-2"
        >
          <span className="min-w-0 truncate">{label}</span>
          {!ready ? (
            <span className="flex shrink-0 items-center gap-1">
              <WifiSlashIcon aria-hidden="true" className="size-3.5" />
              {harnesses.some((item) => item.online) ? 'Not responding' : 'Offline'}
            </span>
          ) : locked ? (
            <span className="flex shrink-0 items-center gap-1">
              <LockKeyIcon aria-hidden="true" className="size-3.5" />
              Set for this thread
            </span>
          ) : null}
        </Text>
      </div>
    )
  }

  return (
    <Text as="div" variant="caption" className="flex min-w-0 items-center gap-2 border-b px-4 py-3">
      <HarnessIcon kind={harness.kind} className={cn('size-4', !ready && 'opacity-40 grayscale')} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!ready ? (
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
          <WifiSlashIcon aria-hidden="true" className="size-3.5" />
          {harnesses.some((item) => item.online) ? 'Not responding' : 'Offline'}
        </span>
      ) : locked ? (
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
          <LockKeyIcon aria-hidden="true" className="size-3.5" />
          Set for this thread
        </span>
      ) : null}
    </Text>
  )
}

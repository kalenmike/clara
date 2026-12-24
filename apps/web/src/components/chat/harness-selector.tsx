import { useState } from 'react'
import type { ClaraHarnessConnection } from '@clara/api-contract'
import { harnessKindLabel } from '@clara/shared-types'
import { cn } from '@clara/ui/lib/utils'
import { HarnessIcon } from '@/components/harness/harness-icon'
import {
  adapterLabel,
  harnessOptionSummary,
  isHarnessReady,
  type HarnessKindOption,
} from '@/features/models/harness-models'
import { LockKeyIcon, WifiSlashIcon } from '@phosphor-icons/react'

const ALL_LABEL = 'All harnesses'

const TAB_CLASS =
  'group/harness relative flex h-9 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset aria-pressed:text-foreground max-md:size-11'

function Underline() {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-x-1 -bottom-px h-0.5 bg-primary opacity-0 transition-opacity group-aria-pressed/harness:opacity-100"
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
    <span aria-hidden="true" className="relative block size-[22px]">
      {shown.map((kind, index) => (
        <span
          key={kind}
          className={cn('absolute rounded-full bg-popover', CLUSTER_SPOTS[shown.length]?.[index])}
        >
          <HarnessIcon kind={kind} className={shown.length > 2 ? 'size-[11px]' : 'size-[13px]'} />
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
export function HarnessTabs({
  options,
  selected,
  onSelect,
}: {
  options: readonly HarnessKindOption[]
  /** The kind the list is filtered to; undefined shows every ready harness. */
  selected: string | undefined
  onSelect: (kind: string | undefined) => void
}) {
  const [previewed, setPreviewed] = useState<string | null>(null)
  const ready = options.filter((option) => option.status === 'ready')
  const showAll = ready.length > 1
  const captionFor = (kind: string | undefined) => {
    const option = options.find((item) => item.kind === kind)
    if (option) return harnessOptionSummary(option)
    return showAll ? ALL_LABEL : 'No harness is available'
  }
  const caption =
    previewed === null
      ? captionFor(selected)
      : captionFor(previewed === 'all' ? undefined : previewed)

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
      <div role="group" aria-label="Harness" className="flex min-w-0 shrink-0 items-center gap-0.5">
        {showAll && (
          <button
            type="button"
            aria-label={ALL_LABEL}
            aria-pressed={selected === undefined}
            className={TAB_CLASS}
            onClick={() => onSelect(undefined)}
            {...preview('all')}
          >
            <HarnessCluster kinds={ready.map((option) => option.kind)} />
            <Underline />
          </button>
        )}
        {options.map((option) => {
          const available = option.status === 'ready'
          return (
            <button
              key={option.kind}
              type="button"
              aria-label={harnessOptionSummary(option)}
              aria-pressed={selected === option.kind}
              aria-disabled={!available}
              className={cn(TAB_CLASS, !available && 'cursor-not-allowed')}
              onClick={() => {
                setPreviewed(option.kind)
                if (available) onSelect(option.kind)
              }}
              {...preview(option.kind)}
            >
              <HarnessIcon
                kind={option.kind}
                className={cn('size-4 max-md:size-5', !available && 'opacity-40 grayscale')}
              />
              {!available && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 bottom-1 rounded-full bg-popover p-px"
                >
                  <WifiSlashIcon className="size-3" />
                </span>
              )}
              <Underline />
            </button>
          )
        })}
      </div>
      <span className="min-w-0 truncate text-xs text-muted-foreground">{caption}</span>
    </div>
  )
}

/** One harness and nothing to switch to: a line instead of a single tab. */
export function HarnessIdentity({
  harnesses,
  locked,
}: {
  /** The adapters of one harness kind. */
  harnesses: readonly ClaraHarnessConnection[]
  /** The thread has started, so its harness can no longer change. */
  locked: boolean
}) {
  const harness = harnesses[0]
  // A connection without a kind is a placeholder while the list loads.
  if (!harness?.kind) return null
  const ready = harnesses.some(isHarnessReady)
  const label =
    harnesses.length === 1
      ? adapterLabel(harness)
      : `${harnessKindLabel(harness.kind)} · ${harnesses.filter(isHarnessReady).length} of ${harnesses.length} online`

  return (
    <div className="flex min-w-0 items-center gap-2 border-b px-4 py-3 text-xs">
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
    </div>
  )
}

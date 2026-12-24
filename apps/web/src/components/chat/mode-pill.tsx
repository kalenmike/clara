import type { ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import type { StagedMode } from '@/features/chat/composer-staging'
import {
  modeIsStaged,
  modeKind,
  modePillLabel,
  modePillTooltip,
  threadModeOf,
} from '@/features/chat/thread-mode'
import { cn } from '@clara/ui/lib/utils'
import { ThreadModeIcon } from '@/components/threads/thread-mode-icon'
import { LockKeyIcon } from '@phosphor-icons/react'

/**
 * The composer's staged Plan/Act pill. Clicking it, or pressing Tab inside the
 * message box, queues the next mode for the next send. Sending an empty message
 * applies it on its own.
 */
export function ModePill({
  thread,
  stagedMode,
  compact = false,
  onCycleMode,
}: {
  thread: ClaraThread | undefined
  stagedMode?: StagedMode
  /** Show only the icon on phones, where the row has no room for the label. */
  compact?: boolean
  onCycleMode: () => void
}) {
  const mode = threadModeOf(thread)
  const staged = modeIsStaged(mode, stagedMode)
  const kind = modeKind(mode, stagedMode)
  const label = modePillLabel(mode, stagedMode)

  const cycle = () => {
    if (!mode.planAvailable) return
    onCycleMode()
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={cycle}
      aria-disabled={!mode.planAvailable}
      title={modePillTooltip(mode, staged)}
      aria-label={`Thread mode: ${label}${mode.planAvailable ? '' : ', Plan unavailable'}`}
      className={cn(
        'relative h-full min-w-0 shrink gap-1.5 rounded-none rounded-r-[inherit] px-2 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:z-10 md:max-w-40 md:px-2.5',
        staged && 'text-foreground',
        !mode.planAvailable && 'cursor-not-allowed opacity-50'
      )}
    >
      <ThreadModeIcon kind={kind} className="size-4 md:size-3.5" />
      <span className={cn('min-w-0 truncate', compact && 'max-sm:sr-only')}>{label}</span>
      {!mode.planAvailable ? (
        <LockKeyIcon className="size-3 shrink-0 opacity-70" aria-hidden="true" />
      ) : staged ? (
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
      ) : null}
    </Button>
  )
}

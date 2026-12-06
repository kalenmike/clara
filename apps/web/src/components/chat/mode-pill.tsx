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
import {
  LockKeyIcon,
  ClipboardTextIcon,
  PencilIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react'

/**
 * The composer's staged Plan/Act pill. Clicking it, or pressing Tab inside the
 * message box, queues the next mode for the next send. The status line above
 * remains the immediate switch.
 */
export function ModePill({
  thread,
  stagedMode,
  onCycleMode,
}: {
  thread: ClaraThread | undefined
  stagedMode?: StagedMode
  onCycleMode: () => void
}) {
  const mode = threadModeOf(thread)
  const staged = modeIsStaged(mode, stagedMode)
  const kind = modeKind(mode, stagedMode)
  const Icon =
    kind === 'plan' ? ClipboardTextIcon : kind === 'act' ? PencilIcon : SlidersHorizontalIcon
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
        'relative h-10 shrink-0 gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground max-md:h-10 sm:h-8',
        staged && 'text-foreground',
        !mode.planAvailable && 'cursor-not-allowed opacity-50'
      )}
    >
      <Icon className="size-4 sm:size-3.5" aria-hidden="true" />
      <span>{label}</span>
      {!mode.planAvailable ? (
        <LockKeyIcon className="size-3 opacity-70" aria-hidden="true" />
      ) : staged ? (
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
      ) : null}
    </Button>
  )
}

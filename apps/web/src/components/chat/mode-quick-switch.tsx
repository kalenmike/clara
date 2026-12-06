import type { ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { useSwitchMode } from '@/features/chat/use-chat'
import { modeQuickTooltip, nextMode, threadModeOf } from '@/features/chat/thread-mode'
import { cn } from '@clara/ui/lib/utils'
import {
  SpinnerIcon,
  LockKeyIcon,
  ClipboardTextIcon,
  PencilIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react'

/** The status line's immediate Plan/Act switch. */
export function ModeQuickSwitch({
  thread,
  onChanged,
}: {
  thread: ClaraThread
  /** Lets the composer drop a staged mode after an immediate switch. */
  onChanged?: () => void
}) {
  const mode = threadModeOf(thread)
  const switchMode = useSwitchMode(thread.id)
  const Icon =
    mode.kind === 'plan'
      ? ClipboardTextIcon
      : mode.kind === 'act'
        ? PencilIcon
        : SlidersHorizontalIcon

  const change = () => {
    if (!mode.planAvailable || switchMode.isPending) return
    switchMode.mutate(
      { mode: nextMode(mode) },
      {
        onSuccess: () => onChanged?.(),
      }
    )
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={change}
      aria-disabled={!mode.planAvailable || switchMode.isPending}
      title={modeQuickTooltip(mode)}
      aria-label={`Thread mode: ${mode.label}${mode.planAvailable ? '' : ', Plan unavailable'}`}
      className={cn(
        'h-5 shrink-0 gap-1 rounded px-1 text-[10px] font-medium text-foreground/80 max-md:h-9 max-md:gap-1.5 max-md:px-2 max-md:text-xs md:h-6 md:text-xs',
        !mode.planAvailable && 'cursor-not-allowed opacity-50'
      )}
    >
      {switchMode.isPending ? (
        <SpinnerIcon className="size-3 animate-spin max-md:size-4" aria-hidden="true" />
      ) : (
        <Icon className="size-3 max-md:size-4" aria-hidden="true" />
      )}
      <span>{mode.label}</span>
      {!mode.planAvailable && <LockKeyIcon className="size-2.5 opacity-70" aria-hidden="true" />}
    </Button>
  )
}

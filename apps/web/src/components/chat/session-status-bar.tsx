import { Bot, Square } from 'lucide-react'
import type { ClaraSession } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { useComposerTabStatus } from '@/features/chat/use-composer-tab-status'
import { useInterruptSession } from '@/features/chat/use-chat'
import { formatThinkingSummary, type UsageSummary } from '@/features/chat/usage-summary'
import { cn } from '@clara/ui/lib/utils'

/**
 * The thin state line below the chat header. A live run shows what the agent
 * is doing and can be stopped here; an idle session names the state instead of
 * repeating whole-session usage, which stays in the side panel.
 */
export function SessionStatusBar({
  session,
  active,
  summary,
  onStopped,
}: {
  session: ClaraSession
  active: boolean
  summary?: UsageSummary
  /** Called after the stop request is accepted, to offer the last prompt for editing. */
  onStopped?: () => void
}) {
  const status = useComposerTabStatus(session)
  const interrupt = useInterruptSession(session.id)
  const agent = session.agent?.trim() || 'build'
  const waiting = status === 'question'
  const state = waiting
    ? 'Waiting on User'
    : active
      ? summary
        ? formatThinkingSummary(summary)
        : 'Thinking'
      : 'Idle'

  return (
    <footer
      aria-label={`Agent ${agent}: ${state}`}
      className={cn(
        'flex shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-background px-3 pt-1.5 pb-1.5 text-[10px] whitespace-nowrap text-muted-foreground [scrollbar-width:none] md:text-xs [&::-webkit-scrollbar]:hidden',
        waiting && 'text-amber-600 dark:text-amber-400'
      )}
    >
      <span className="flex shrink-0 items-center gap-1" title={`Active agent: ${agent}`}>
        <Bot className="size-3" aria-hidden="true" />
        <span className="font-medium text-foreground/80">{agent}</span>
      </span>
      <span aria-hidden="true" className="text-muted-foreground/60">
        ·
      </span>
      <span className="font-mono">{state}</span>
      {active && !waiting ? (
        <span className="ml-1 flex shrink-0 max-md:sticky max-md:right-0 max-md:z-10 max-md:bg-background max-md:pl-1.5">
          <Button
            type="button"
            variant="destructive"
            size="icon-sm"
            onClick={() => interrupt.mutate(undefined, { onSuccess: () => onStopped?.() })}
            disabled={interrupt.isPending}
            title="Stop run"
            className="size-5 shrink-0 max-md:size-11"
          >
            <Square className="size-3 max-md:size-5" />
            <span className="sr-only">Stop run</span>
          </Button>
        </span>
      ) : null}
    </footer>
  )
}

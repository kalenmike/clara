import { useState } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { ModeQuickSwitch } from '@/components/chat/mode-quick-switch'
import { RunningSubagentsDialog } from '@/components/chat/running-subagents-dialog'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { threadModeOf } from '@/features/chat/thread-mode'
import { useComposerTabStatus } from '@/features/chat/use-composer-tab-status'
import { formatThinkingSummary, type UsageSummary } from '@/features/chat/usage-summary'
import { ATTENTION_TONE } from '@/features/notifications/attention-tone'
import { useRunningSubagentThreads } from '@/features/threads/use-subagent-threads'
import { cn } from '@clara/ui/lib/utils'

/**
 * The thin state line below the chat header. A live run shows what the agent
 * is doing; an idle thread names the state instead of
 * repeating whole-thread usage, which stays in the side panel. The mode control
 * applies immediately; the composer pill is the staged one.
 */
export function ThreadStatusBar({
  thread,
  active,
  summary,
  onModeChanged,
}: {
  thread: ClaraThread
  active: boolean
  summary?: UsageSummary
  /** Called after an immediate mode switch so the composer can drop its staged choice. */
  onModeChanged?: () => void
}) {
  const status = useComposerTabStatus(thread)
  const runningSubagents = useRunningSubagentThreads(thread)
  const [subagentsOpen, setSubagentsOpen] = useState(false)
  const mode = threadModeOf(thread)
  const waiting = status === 'question'
  const subagentsRunning = runningSubagents.length > 0
  const subagentsWaiting = !waiting && !active && subagentsRunning
  const state = waiting
    ? 'Waiting on you'
    : active
      ? summary
        ? formatThinkingSummary(summary)
        : 'Thinking'
      : subagentsRunning
        ? `Waiting on ${runningSubagents.length} ${
            runningSubagents.length === 1 ? 'subagent' : 'subagents'
          }`
        : 'Idle'

  return (
    <>
      <footer
        aria-label={`Mode ${mode.label}: ${state}`}
        className={cn(
          'shrink-0 border-b bg-background text-[10px] whitespace-nowrap text-muted-foreground md:text-xs',
          waiting && ATTENTION_TONE.question.label
        )}
      >
        <div
          className={cn(
            THREAD_COLUMN,
            'flex items-center gap-1.5 overflow-x-auto px-3 py-1.5 [scrollbar-width:none] md:px-4 [&::-webkit-scrollbar]:hidden'
          )}
        >
          <ModeQuickSwitch thread={thread} onChanged={onModeChanged} />
          <span aria-hidden="true" className="text-muted-foreground/60">
            ·
          </span>
          {subagentsWaiting ? (
            <button
              type="button"
              onClick={() => setSubagentsOpen(true)}
              aria-haspopup="dialog"
              title="Show running sub-agents"
              className="font-mono underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {state}
            </button>
          ) : (
            <span className="font-mono">{state}</span>
          )}
        </div>
      </footer>
      {subagentsOpen ? (
        <RunningSubagentsDialog
          subagents={runningSubagents}
          spaceID={thread.spaceID}
          onClose={() => setSubagentsOpen(false)}
        />
      ) : null}
    </>
  )
}

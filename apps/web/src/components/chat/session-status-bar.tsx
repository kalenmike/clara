import { useState } from 'react'
import { Square } from 'lucide-react'
import type { ClaraSession } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { AgentQuickSwitch } from '@/components/chat/agent-quick-switch'
import { RunningSubagentsDialog } from '@/components/chat/running-subagents-dialog'
import { useComposerTabStatus } from '@/features/chat/use-composer-tab-status'
import { useInterruptSession } from '@/features/chat/use-chat'
import { formatThinkingSummary, type UsageSummary } from '@/features/chat/usage-summary'
import { ATTENTION_TONE } from '@/features/notifications/attention-tone'
import {
  useInterruptSessionTree,
  useRunningSubagentSessions,
} from '@/features/sessions/use-subagent-sessions'
import { cn } from '@clara/ui/lib/utils'

/**
 * The thin state line below the chat header. A live run shows what the agent
 * is doing and can be stopped here; an idle session names the state instead of
 * repeating whole-session usage, which stays in the side panel. The agent name
 * also opens a quick switch that applies immediately.
 */
export function SessionStatusBar({
  session,
  harnessID,
  active,
  summary,
  onStopped,
  onAgentSwitched,
}: {
  session: ClaraSession
  /** The session's harness, so the quick switch lists its agents. */
  harnessID?: string
  active: boolean
  summary?: UsageSummary
  /** Called after the stop request is accepted, to offer the last prompt for editing. */
  onStopped?: () => void
  /** Called after an immediate agent switch so the composer can drop its staged choice. */
  onAgentSwitched?: (agentID: string) => void
}) {
  const status = useComposerTabStatus(session)
  const interrupt = useInterruptSession(session.id)
  const stopTree = useInterruptSessionTree(session.id)
  const runningSubagents = useRunningSubagentSessions(session)
  const [confirmStop, setConfirmStop] = useState(false)
  const [subagentsOpen, setSubagentsOpen] = useState(false)
  const agent = session.agent?.trim() || 'build'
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
        aria-label={`Agent ${agent}: ${state}`}
        className={cn(
          'flex shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-background px-3 pt-1.5 pb-1.5 text-[10px] whitespace-nowrap text-muted-foreground [scrollbar-width:none] md:text-xs [&::-webkit-scrollbar]:hidden',
          waiting && ATTENTION_TONE.question.label
        )}
      >
        <AgentQuickSwitch session={session} harnessID={harnessID} onSwitched={onAgentSwitched} />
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
        {!waiting && (active || subagentsRunning) ? (
          <span className="ml-1 flex shrink-0 max-md:sticky max-md:right-0 max-md:z-10 max-md:bg-background max-md:pl-1.5">
            <Button
              type="button"
              variant="destructive"
              size="icon-sm"
              onClick={() => {
                if (active) {
                  interrupt.mutate(undefined, { onSuccess: () => onStopped?.() })
                  return
                }
                setConfirmStop(true)
              }}
              disabled={active ? interrupt.isPending : stopTree.isPending}
              title={active ? 'Stop run' : 'Stop all sub-agents'}
              className="size-5 shrink-0 max-md:size-11"
            >
              <Square className="size-3 max-md:size-5" />
              <span className="sr-only">{active ? 'Stop run' : 'Stop all sub-agents'}</span>
            </Button>
          </span>
        ) : null}
      </footer>
      <Dialog open={confirmStop} onOpenChange={setConfirmStop}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Stop all sub-agents?</DialogTitle>
            <DialogDescription>
              This will stop every running sub-agent in this session, including nested sub-agents.
              This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmStop(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmStop(false)
                stopTree.mutate(runningSubagents.map((child) => child.id))
              }}
            >
              Stop all sub-agents
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {subagentsOpen ? (
        <RunningSubagentsDialog
          subagents={runningSubagents}
          spaceID={session.spaceID}
          onClose={() => setSubagentsOpen(false)}
        />
      ) : null}
    </>
  )
}

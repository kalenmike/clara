import { useMemo } from 'react'
import type { ClaraSession } from '@clara/api-contract'
import type { SessionMailboxSignals } from '@clara/shared-types'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { SubagentRow } from '@/components/sessions/subagent-row'
import { useSessionMailboxSignals } from '@/features/sessions/use-session-mailbox'
import { useActiveSessions } from '@/features/sessions/use-sessions'

/**
 * The running sub-agent list behind the status bar's "Waiting on N subagents"
 * control. It shows the same rows as the Sub-agents dock and opens one when
 * selected, without replacing or hiding the dock itself.
 */
export function RunningSubagentsDialog({
  subagents,
  spaceID,
  onClose,
}: {
  subagents: readonly ClaraSession[]
  spaceID: string | undefined
  onClose: () => void
}) {
  const activeQuery = useActiveSessions()
  const ordered = useMemo(
    () => [...subagents].sort((a, b) => b.time.updated - a.time.updated),
    [subagents]
  )
  const { signals } = useSessionMailboxSignals(ordered)

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Running sub-agents</DialogTitle>
          <DialogDescription>{describeCount(ordered.length)}</DialogDescription>
        </DialogHeader>
        <RunningSubagentList
          subagents={ordered}
          spaceID={spaceID}
          active={activeQuery.data}
          signals={signals}
          onNavigate={onClose}
        />
      </DialogContent>
    </Dialog>
  )
}

function describeCount(count: number) {
  if (count === 0) return 'No sub-agents are still running in this thread.'
  if (count === 1) return '1 sub-agent is still working in this thread.'
  return `${count} sub-agents are still working in this thread.`
}

/** Rendered on its own by tests so the list does not need a dialog portal. */
export function RunningSubagentList({
  subagents,
  spaceID,
  active,
  signals,
  onNavigate,
}: {
  subagents: readonly ClaraSession[]
  spaceID: string | undefined
  active: Readonly<Record<string, unknown>> | undefined
  signals: ReadonlyMap<string, SessionMailboxSignals>
  onNavigate?: () => void
}) {
  if (subagents.length === 0) {
    return <p className="px-2 py-2 text-xs text-muted-foreground">No sub-agents are running.</p>
  }

  return (
    <div className="max-h-[min(60vh,20rem)] overflow-y-auto [scrollbar-gutter:stable] [scrollbar-width:thin]">
      {subagents.map((child) => (
        <SubagentRow
          key={child.id}
          session={child}
          spaceID={spaceID}
          active={Boolean(active?.[child.id])}
          signals={signals.get(child.id)}
          onNavigate={onNavigate}
        />
      ))}
    </div>
  )
}

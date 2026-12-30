import { useState } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { InfoTip } from '@clara/ui/patterns/info-tip'
import { useInterruptThread } from '@/features/chat/use-chat'
import {
  useInterruptThreadTree,
  useRunningSubagentThreads,
} from '@/features/threads/use-subagent-threads'
import { useWaitingThreads } from '@/features/threads/use-waiting-threads'
import { CircleNotchIcon, MoonIcon, StopCircleIcon } from '@phosphor-icons/react'

/**
 * The run control beside the thread title. It interrupts the live run, or,
 * once that settles, stops every sub-agent still working below the thread
 * after a confirmation. Background work the thread still waits on keeps the
 * active mark without offering an interrupt, because there is no per-task
 * cancellation. While nothing belongs to the thread it shows an idle mark.
 */
export function ThreadRunControl({
  thread,
  active,
  onStopped,
}: {
  thread: ClaraThread
  active: boolean
  /** Called after the stop request is accepted, to offer the last prompt for editing. */
  onStopped?: () => void
}) {
  const interrupt = useInterruptThread(thread.id)
  const stopTree = useInterruptThreadTree(thread.id)
  const runningSubagents = useRunningSubagentThreads(thread)
  const waitingQuery = useWaitingThreads()
  const [confirmStop, setConfirmStop] = useState(false)
  const waiting = waitingQuery.data?.[thread.id]?.count ?? 0
  const interruptible = active || runningSubagents.length > 0
  const label = active ? 'Stop run' : 'Stop all sub-agents'
  const waitingLabel = `Waiting for ${waiting} background ${waiting === 1 ? 'task' : 'tasks'}`

  return (
    <>
      {interruptible ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => {
                if (active) {
                  interrupt.mutate(undefined, { onSuccess: () => onStopped?.() })
                  return
                }
                setConfirmStop(true)
              }}
              disabled={active ? interrupt.isPending : stopTree.isPending}
              className="group/run size-6 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:hover:bg-destructive/20 max-md:size-11"
            >
              <CircleNotchIcon className="size-3.5 animate-spin [animation-duration:2.5s] group-hover/run:hidden group-focus-visible/run:hidden group-active/run:hidden motion-reduce:animate-none max-md:size-5" />
              <StopCircleIcon className="hidden size-3.5 group-hover/run:block group-focus-visible/run:block group-active/run:block max-md:size-5" />
              <span className="sr-only">{label}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      ) : waiting > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              role="img"
              aria-label={waitingLabel}
              className="flex size-6 shrink-0 items-center justify-center text-muted-foreground max-md:size-11"
            >
              <CircleNotchIcon className="size-3.5 animate-spin [animation-duration:2.5s] motion-reduce:animate-none max-md:size-5" />
            </span>
          </TooltipTrigger>
          <TooltipContent>{waitingLabel}</TooltipContent>
        </Tooltip>
      ) : (
        <InfoTip
          label="Thread idle"
          content="No run, sub-agents, or background tasks are active."
          className="flex size-6 shrink-0 items-center justify-center max-md:size-11"
        >
          <MoonIcon className="size-3.5 text-muted-foreground max-md:size-5" />
        </InfoTip>
      )}
      <StopSubagentsDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        onConfirm={() => {
          setConfirmStop(false)
          stopTree.mutate(runningSubagents.map((child) => child.id))
        }}
      />
    </>
  )
}

/** Confirms the recursive stop before the thread tree is interrupted. */
function StopSubagentsDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Stop all sub-agents?</DialogTitle>
          <DialogDescription>
            This will stop every running sub-agent in this thread, including nested sub-agents. This
            cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm}>
            Stop all sub-agents
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

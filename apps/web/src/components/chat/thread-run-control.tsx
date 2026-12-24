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
import { MoonIcon, StopCircleIcon } from '@phosphor-icons/react'

/**
 * The run control beside the thread title. It interrupts the live run, or,
 * once that settles, stops every sub-agent still working below the thread
 * after a confirmation. While nothing is running it shows an idle mark that
 * only explains the state through a custom tooltip.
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
  const [confirmStop, setConfirmStop] = useState(false)
  const running = active || runningSubagents.length > 0
  const label = active ? 'Stop run' : 'Stop all sub-agents'

  return (
    <>
      {running ? (
        <Tooltip>
          <TooltipTrigger asChild>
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
              className="size-6 shrink-0 max-md:size-11"
            >
              <StopCircleIcon className="size-3.5 max-md:size-5" />
              <span className="sr-only">{label}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      ) : (
        <InfoTip
          label="Thread idle"
          content="No run or sub-agents are active."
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

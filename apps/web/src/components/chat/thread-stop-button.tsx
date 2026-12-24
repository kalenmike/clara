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
import { useInterruptThread } from '@/features/chat/use-chat'
import { useComposerTabStatus } from '@/features/chat/use-composer-tab-status'
import {
  useInterruptThreadTree,
  useRunningSubagentThreads,
} from '@/features/threads/use-subagent-threads'
import { StopCircleIcon } from '@phosphor-icons/react'

/**
 * The stop control beside the thread title. It interrupts the live run, or,
 * once that settles, stops every sub-agent still working below the thread
 * after a confirmation. It hides while the thread waits on the person.
 */
export function ThreadStopButton({
  thread,
  active,
  onStopped,
}: {
  thread: ClaraThread
  active: boolean
  /** Called after the stop request is accepted, to offer the last prompt for editing. */
  onStopped?: () => void
}) {
  const status = useComposerTabStatus(thread)
  const interrupt = useInterruptThread(thread.id)
  const stopTree = useInterruptThreadTree(thread.id)
  const runningSubagents = useRunningSubagentThreads(thread)
  const [confirmStop, setConfirmStop] = useState(false)
  const label = active ? 'Stop run' : 'Stop all sub-agents'
  const visible = status !== 'question' && (active || runningSubagents.length > 0)

  return (
    <>
      {visible ? (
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
          title={label}
          className="size-6 shrink-0 max-md:size-11"
        >
          <StopCircleIcon className="size-3.5 max-md:size-5" />
          <span className="sr-only">{label}</span>
        </Button>
      ) : null}
      <Dialog open={confirmStop} onOpenChange={setConfirmStop}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Stop all sub-agents?</DialogTitle>
            <DialogDescription>
              This will stop every running sub-agent in this thread, including nested sub-agents.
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
    </>
  )
}

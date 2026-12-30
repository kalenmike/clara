import { useRef } from 'react'
import { toast } from '@clara/ui/components/sonner'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { List, ListItem } from '@clara/ui/components/typography'
import { useSendPrompt } from '@/features/chat/use-chat'
import {
  clearArchiveCheck,
  useArchiveCheckRequest,
  type ArchiveCheckRequest,
} from '@/features/threads/archive-check-store'

/** The prompt **Ask the agent to finish** sends in place of archiving. */
export const FINISH_WORK_PROMPT =
  'Before this thread is archived, finish the work: commit any uncommitted changes, merge the branch into its base branch, and remove the worktree and branch once they are merged. Tell me if anything stops you.'

/**
 * Asks before archiving a thread whose work has not landed. Mounted once in the
 * app shell; rows and the thread panel raise it through the archive check store.
 */
export function ArchiveCheckDialog() {
  const request = useArchiveCheckRequest()
  return (
    <Dialog
      open={request != null}
      onOpenChange={(open) => {
        if (!open) clearArchiveCheck()
      }}
    >
      {request && <ArchiveCheckContent key={request.thread.id} request={request} />}
    </Dialog>
  )
}

function ArchiveCheckContent({ request }: { request: ArchiveCheckRequest }) {
  const { thread, findings, proceed } = request
  const cancelRef = useRef<HTMLButtonElement>(null)
  const send = useSendPrompt(thread.id)

  const archiveAnyway = () => {
    clearArchiveCheck()
    proceed()
  }

  const askAgent = () => {
    clearArchiveCheck()
    send.mutate(
      { text: FINISH_WORK_PROMPT },
      { onError: () => toast.error('Could not send the request to the agent') }
    )
  }

  return (
    <DialogContent
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        cancelRef.current?.focus()
      }}
    >
      <DialogHeader>
        <DialogTitle>Archive with unfinished work?</DialogTitle>
        <DialogDescription>
          {thread.title || 'This thread'} still has work that has not landed.
        </DialogDescription>
      </DialogHeader>
      <List>
        {findings.map((finding) => (
          <ListItem key={finding}>{finding}</ListItem>
        ))}
      </List>
      <DialogFooter>
        <Button ref={cancelRef} variant="outline" onClick={clearArchiveCheck}>
          Cancel
        </Button>
        {!thread.readOnly && (
          <Button variant="outline" onClick={askAgent}>
            Ask the agent to finish
          </Button>
        )}
        <Button onClick={archiveAnyway}>Archive anyway</Button>
      </DialogFooter>
    </DialogContent>
  )
}

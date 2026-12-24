import type { ReactNode } from 'react'
import { NotepadIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Textarea } from '@clara/ui/components/textarea'
import { useThreadNotes, type ThreadNotesSaveStatus } from '@/features/notes/use-thread-notes'

function statusLabel(status: ThreadNotesSaveStatus, revision: number): string {
  switch (status) {
    case 'saving':
      return 'Saving…'
    case 'saved':
      return 'Saved'
    case 'error':
      return "Couldn't save"
    case 'conflict':
      return 'Unsaved changes'
    case 'idle':
      return revision > 0 ? 'Saved' : ''
  }
}

function NotesMessage({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-8 text-center">
      <NotepadIcon className="size-5 text-muted-foreground" />
      <div className="space-y-1">
        <p className="text-[11px] font-medium">{title}</p>
        <p className="break-words text-[10px] text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  )
}

/**
 * Plain-text scratch pad linked to one thread. Edits autosave to the hub and
 * survive across devices through a revision check instead of last-write-wins.
 */
export function NotesPanel({ threadID }: { threadID: string | undefined }) {
  const notes = useThreadNotes(threadID)

  if (!threadID) {
    return (
      <NotesMessage
        title="No thread yet"
        description="Notes are available once this thread exists."
      />
    )
  }

  if (notes.query.isPending && !notes.query.data) {
    return <NotesMessage title="Loading notes" description="Reading this thread's scratch pad." />
  }

  if (notes.query.isError && !notes.query.data) {
    return (
      <NotesMessage
        title="Couldn't load notes"
        description="The hub did not return this thread's note."
        action={
          <Button size="xs" variant="secondary" onClick={() => void notes.query.refetch()}>
            Retry
          </Button>
        }
      />
    )
  }

  const { conflict, status } = notes
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-2">
      {conflict && (
        <div
          role="alert"
          className="shrink-0 space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5"
        >
          <div className="space-y-0.5">
            <p className="text-[11px] font-medium">This note changed on another device.</p>
            <p className="text-[10px] text-muted-foreground">
              Reload the latest note, or keep your edits and replace it.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" variant="secondary" onClick={notes.reloadLatest}>
              Reload latest
            </Button>
            <Button size="xs" variant="ghost" onClick={notes.keepMine}>
              Keep mine
            </Button>
          </div>
        </div>
      )}
      <Textarea
        aria-label="Thread notes"
        placeholder="Jot down notes for this thread…"
        value={notes.body}
        onChange={(event) => notes.change(event.target.value)}
        onBlur={notes.flush}
        className="min-h-0 flex-1 resize-none border-0 bg-transparent px-0 py-0 text-base leading-relaxed shadow-none [field-sizing:fixed] focus-visible:ring-0 md:text-xs dark:bg-transparent"
      />
      <div className="flex shrink-0 items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span aria-live="polite">{statusLabel(status, notes.revision)}</span>
        {status === 'error' && (
          <Button size="xs" variant="ghost" onClick={notes.retry}>
            Retry
          </Button>
        )}
      </div>
    </div>
  )
}

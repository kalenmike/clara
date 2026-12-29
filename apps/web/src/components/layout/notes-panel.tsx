import { useId, useRef, useState, type RefObject } from 'react'
import { CaretRightIcon, ChatTextIcon, NotepadIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Textarea } from '@clara/ui/components/textarea'
import { cn } from '@clara/ui/lib/utils'
import {
  NOTES_ACTION,
  NotesConflict,
  NotesCopyButton,
  NotesMessage,
  NotesStatus,
} from '@/components/layout/notes-panel-parts'
import { useNotesEditorSize } from '@/features/notes/use-notes-editor-size'
import { useThreadNotes } from '@/features/notes/use-thread-notes'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'

/**
 * Plain-text scratch pad linked to one thread. Edits autosave to the hub and
 * survive across devices through a revision check instead of last-write-wins.
 */
export function NotesPanel({
  threadID,
  onAddToMessage,
  viewportRef,
}: {
  threadID: string | undefined
  /** Puts text at the end of the thread's unsent message. */
  onAddToMessage: (text: string) => void
  /** The scrolling Cases pane that bounds how tall the open editor may grow. */
  viewportRef?: RefObject<HTMLElement | null>
}) {
  const notes = useThreadNotes(threadID)
  const [open, setOpen] = usePersistentAccordion('notes')
  const [hasSelection, setHasSelection] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const editorRef = useRef<HTMLTextAreaElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const hintID = useId()
  const loaded = Boolean(threadID && notes.query.data)
  const empty = notes.body === ''

  useNotesEditorSize({
    enabled: open && loaded,
    value: notes.body,
    editorRef,
    sectionRef,
    viewportRef,
  })

  const addToMessage = () => {
    const editor = editorRef.current
    const selected =
      hasSelection && editor
        ? editor.value.slice(editor.selectionStart, editor.selectionEnd).trim()
        : ''
    onAddToMessage(selected || notes.body)
  }
  const addLabel = hasSelection ? 'Add selection to message' : 'Add note to message'

  return (
    <section
      ref={sectionRef}
      aria-label="Notes"
      className="flex min-h-0 shrink-0 flex-col border-t"
    >
      <Collapsible open={open} onOpenChange={setOpen} className="flex min-h-0 flex-col">
        <div className="flex shrink-0 items-center transition-colors hover:state-hover">
          <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 px-3 py-2 text-xs font-medium">
            <CaretRightIcon
              className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
            />
            <NotepadIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">Notes</span>
          </CollapsibleTrigger>
          {loaded && (
            <NotesStatus
              status={notes.status}
              updatedAt={notes.query.data?.updatedAt}
              onRetry={notes.retry}
              onReview={() => setOpen(true)}
            />
          )}
          {open && loaded && notes.body.trim() && (
            <div ref={actionsRef} className="mr-1.5 flex shrink-0 items-center">
              <NotesCopyButton value={notes.body} />
              <Button
                variant="ghost"
                size="icon"
                className={NOTES_ACTION}
                // Keep the editor focused, so its selection stays visible.
                onMouseDown={(event) => event.preventDefault()}
                onClick={addToMessage}
                title={addLabel}
              >
                <ChatTextIcon className="size-3.5 max-md:size-5" />
                <span className="sr-only">{addLabel}</span>
              </Button>
            </div>
          )}
        </div>
        <CollapsibleContent className="flex min-h-0 flex-col">
          {!threadID ? (
            <NotesMessage
              title="No thread yet"
              description="Notes are available once this thread exists."
            />
          ) : !loaded && notes.query.isError ? (
            <NotesMessage
              title="Couldn't load notes"
              description="The hub did not return this thread's note."
              action={
                <Button size="xs" variant="secondary" onClick={() => void notes.query.refetch()}>
                  Retry
                </Button>
              }
            />
          ) : !loaded ? (
            <div role="status" className="space-y-2 px-3 pt-1.5 pb-3">
              <span className="sr-only">Loading notes</span>
              <Skeleton className="h-3 w-5/6" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          ) : (
            <>
              {notes.conflict && (
                <NotesConflict
                  latest={notes.conflict}
                  onUseLatest={notes.reloadLatest}
                  onKeepMine={notes.keepMine}
                />
              )}
              <Textarea
                ref={editorRef}
                rows={5}
                aria-label="Thread notes"
                aria-describedby={empty ? hintID : undefined}
                placeholder="Add a note…"
                value={notes.body}
                onChange={(event) => notes.change(event.target.value)}
                onSelect={(event) => {
                  const { selectionStart, selectionEnd } = event.currentTarget
                  setHasSelection(selectionStart !== selectionEnd)
                }}
                onBlur={(event) => {
                  notes.flush()
                  // Tabbing to the header actions keeps the selection in play.
                  if (!actionsRef.current?.contains(event.relatedTarget)) setHasSelection(false)
                }}
                className="min-h-0 shrink resize-none overflow-y-auto [scrollbar-width:thin] rounded-none border-0 bg-transparent px-3 pt-1 pb-3 text-base leading-relaxed shadow-none [field-sizing:fixed] placeholder:italic focus-visible:ring-0 md:text-xs md:leading-relaxed dark:bg-transparent"
              />
              {empty && (
                <p id={hintID} className="shrink-0 px-3 pb-3 text-[11px] text-muted-foreground">
                  Only for you. Notes aren&apos;t sent to the agent.
                </p>
              )}
            </>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

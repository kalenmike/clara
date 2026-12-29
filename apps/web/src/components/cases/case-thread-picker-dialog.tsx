import { useEffect, useMemo, useState } from 'react'
import { SpinnerIcon } from '@phosphor-icons/react'
import type { ClaraCaseThread, ClaraCaseThreadRef, ClaraSpace } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Input } from '@clara/ui/components/input'
import { ScrollArea } from '@clara/ui/components/scroll-area'
import { threadRefKey } from '@/features/cases/case-presentation'
import { threadProjectLabel } from '@/features/projects/project-locations'
import { useThreads } from '@/features/threads/use-threads'

/** Searchable multi-select picker for threads in the Case's Space. */
export function CaseThreadPickerDialog({
  open,
  onOpenChange,
  spaceID,
  space,
  existingThreads,
  pending = false,
  error,
  onAdd,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  spaceID: string
  space?: ClaraSpace | null
  existingThreads: readonly ClaraCaseThread[]
  pending?: boolean
  error?: string
  onAdd: (threads: ClaraCaseThreadRef[]) => void
}) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<ClaraCaseThreadRef[]>([])
  const query = useThreads(spaceID || null, search, open && Boolean(spaceID))

  useEffect(() => {
    if (open) {
      setSearch('')
      setSelected([])
    }
  }, [open])

  const existingKeys = useMemo(
    () =>
      new Set(
        existingThreads.filter((thread) => thread.explicit).map((thread) => threadRefKey(thread))
      ),
    [existingThreads]
  )
  const selectedKeys = useMemo(
    () => new Set(selected.map((thread) => threadRefKey(thread))),
    [selected]
  )
  const threads = query.data?.data ?? []
  const projects = space?.projects ?? []

  const toggle = (thread: { id: string; harnessID?: string }) => {
    if (!thread.harnessID) return
    const ref = { harnessID: thread.harnessID, threadID: thread.id }
    const key = threadRefKey(ref)
    if (existingKeys.has(key)) return
    setSelected((current) =>
      current.some((item) => threadRefKey(item) === key)
        ? current.filter((item) => threadRefKey(item) !== key)
        : [...current, ref]
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && pending) return
        onOpenChange(next)
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add threads</DialogTitle>
          <DialogDescription>
            Search threads in this Space across projects and harnesses. Subthreads of the threads
            you select are included automatically.
          </DialogDescription>
        </DialogHeader>

        <Input
          aria-label="Search threads"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search threads by title or agent"
          autoFocus
        />

        <ScrollArea className="max-h-72 rounded-md border">
          {query.isLoading ? (
            <p className="flex items-center gap-1.5 p-4 text-xs text-muted-foreground">
              <SpinnerIcon className="size-3.5 animate-spin" />
              Loading threads…
            </p>
          ) : query.isError ? (
            <p className="p-4 text-xs text-destructive">Could not load threads.</p>
          ) : threads.length === 0 ? (
            <p className="p-4 text-xs text-muted-foreground">No threads match this search.</p>
          ) : (
            <ul className="divide-y">
              {threads.map((thread) => {
                const ref = thread.harnessID
                  ? { harnessID: thread.harnessID, threadID: thread.id }
                  : undefined
                const key = ref ? threadRefKey(ref) : thread.id
                const alreadyLinked = existingKeys.has(key)
                const checked = selectedKeys.has(key)
                const project = threadProjectLabel(thread, projects)
                return (
                  <li key={`${thread.harnessID ?? 'none'}:${thread.id}`}>
                    <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-xs hover:bg-accent/50">
                      <Checkbox
                        className="mt-0.5"
                        checked={alreadyLinked || checked}
                        disabled={!ref || alreadyLinked || pending}
                        onCheckedChange={() => toggle(thread)}
                      />
                      <span className="min-w-0 flex-1 space-y-0.5">
                        <span className="block truncate font-medium">
                          {thread.title?.trim() || 'Untitled thread'}
                        </span>
                        <span className="block truncate text-[10px] text-muted-foreground">
                          {[project, thread.agent, alreadyLinked ? 'Already linked' : undefined]
                            .filter(Boolean)
                            .join(' · ') || 'Thread'}
                        </span>
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        </ScrollArea>

        {error && <p className="break-words text-xs text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={() => onAdd(selected)} disabled={pending || selected.length === 0}>
            {pending && <SpinnerIcon className="size-3.5 animate-spin" />}
            {selected.length === 1 ? 'Add 1 thread' : `Add ${selected.length} threads`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

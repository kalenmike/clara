import { useEffect, useMemo, useState } from 'react'
import { toast } from '@clara/ui/components/sonner'
import { PlusIcon, SpinnerIcon } from '@phosphor-icons/react'
import type { ClaraCaseSummary, ClaraCaseThreadRef, ClaraSpace } from '@clara/api-contract'
import { NewCaseDialog } from '@/components/cases/new-case-dialog'
import { Button } from '@clara/ui/components/button'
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
import { List, ListItem, Text } from '@clara/ui/components/typography'
import { linkedThreadCountLabel, sortCases } from '@/features/cases/case-presentation'
import { useAddCaseThreads, useCases } from '@/features/cases/use-cases'
import { errorMessage } from '@/lib/errors'

type FlowProps = {
  open: boolean
  onClose: () => void
  spaceID: string
  space?: ClaraSpace | null
  thread: ClaraCaseThreadRef
  membershipIDs: ReadonlySet<string>
}

/** Lazy-loaded Add to case flow so the chat route does not carry Case dialogs eagerly. */
export default function AddToCaseFlow({
  open,
  onClose,
  spaceID,
  space,
  thread,
  membershipIDs,
}: FlowProps) {
  const [creating, setCreating] = useState(false)

  if (creating) {
    return space ? (
      <NewCaseDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
        space={space}
        initialThreads={[thread]}
      />
    ) : null
  }

  return (
    <AddToCaseDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      spaceID={spaceID}
      space={space}
      thread={thread}
      membershipIDs={membershipIDs}
      onCreateNew={() => setCreating(true)}
    />
  )
}

function AddToCaseDialog({
  open,
  onOpenChange,
  spaceID,
  space,
  thread,
  membershipIDs,
  onCreateNew,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  spaceID: string
  space?: ClaraSpace | null
  thread: ClaraCaseThreadRef
  membershipIDs: ReadonlySet<string>
  onCreateNew: () => void
}) {
  const [search, setSearch] = useState('')
  const query = useCases(spaceID, 'open', open)
  const link = useAddCaseThreads()

  useEffect(() => {
    if (open) setSearch('')
  }, [open])

  const cases = useMemo(() => sortCases(query.data?.data ?? []), [query.data])
  const filtered = useMemo(() => {
    const text = search.trim().toLowerCase()
    if (!text) return cases
    return cases.filter(
      (item) =>
        item.name.toLowerCase().includes(text) || item.description.toLowerCase().includes(text)
    )
  }, [cases, search])
  const pending = link.isPending

  const linkCase = (item: ClaraCaseSummary) => {
    link.mutate(
      { caseID: item.id, threads: [thread] },
      {
        onSuccess: () => {
          toast.success(`Added thread to ${item.name.trim() || 'Case'}`)
          onOpenChange(false)
        },
      }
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
          <DialogTitle>Add to case</DialogTitle>
          <DialogDescription>
            Link this thread to an open Case in {space ? 'this Space' : 'the active Space'}, or
            create a new Case containing it.
          </DialogDescription>
        </DialogHeader>

        <Input
          aria-label="Search Cases"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search Cases by name or description"
        />

        <ScrollArea className="max-h-64 rounded-popover border">
          {query.isLoading ? (
            <Text as="p" variant="caption" tone="muted" className="flex items-center gap-1.5 p-4">
              <SpinnerIcon className="size-3.5 animate-spin" />
              Loading Cases…
            </Text>
          ) : query.isError ? (
            <Text as="p" variant="caption" tone="destructive" className="p-4">
              Could not load Cases.
            </Text>
          ) : filtered.length === 0 ? (
            <Text as="p" variant="caption" tone="muted" className="p-4">
              {cases.length === 0
                ? 'No open Cases in this Space yet.'
                : 'No Cases match this search.'}
            </Text>
          ) : (
            <List plain className="divide-y">
              {filtered.map((item) => {
                const alreadyIn = membershipIDs.has(item.id)
                const name = item.name.trim() || 'Untitled case'
                return (
                  <ListItem key={item.id}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="flex h-auto w-full flex-col items-start justify-start gap-0.5 rounded-none px-3 py-2.5 text-left font-normal transition-colors hover:state-hover disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={alreadyIn || pending}
                      onClick={() => linkCase(item)}
                    >
                      <Text as="span" variant="inherit" weight="medium">
                        {name}
                      </Text>
                      {item.description.trim() && (
                        <Text as="span" variant="micro" tone="muted" className="line-clamp-1">
                          {item.description}
                        </Text>
                      )}
                      <Text as="span" variant="micro" tone="muted">
                        {alreadyIn
                          ? 'Already contains this thread'
                          : linkedThreadCountLabel(item.threadCount)}
                      </Text>
                    </Button>
                  </ListItem>
                )
              })}
            </List>
          )}
        </ScrollArea>

        {link.error && (
          <Text as="p" variant="caption" tone="destructive" className="break-words">
            {errorMessage(link.error)}
          </Text>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={onCreateNew} disabled={pending}>
            <PlusIcon className="size-3.5" />
            Create new Case
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

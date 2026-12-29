import { lazy, Suspense, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRightIcon, BriefcaseIcon, PlusIcon, SpinnerIcon } from '@phosphor-icons/react'
import type { ClaraCaseThreadRef, ClaraThread } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  caseDetailPath,
  linkedThreadCountLabel,
  sortCases,
} from '@/features/cases/case-presentation'
import { useThreadCases } from '@/features/cases/use-cases'
import { useSpace } from '@/features/spaces/use-spaces'
import { formatRelativeTime } from '@/lib/format'

const AddToCaseFlow = lazy(() => import('@/components/cases/thread-case-add.tsx'))

/** Right-panel summary of the Cases that include this thread. */
export function CasesPanel({
  thread,
  spaceID,
}: {
  thread: ClaraThread | undefined
  spaceID: string | undefined
}) {
  const effectiveSpaceID = spaceID ?? thread?.spaceID ?? null
  const memberships = useThreadCases(
    effectiveSpaceID,
    thread ? { id: thread.id, harnessID: thread.harnessID } : undefined
  )
  const { space } = useSpace(effectiveSpaceID)
  const [addOpen, setAddOpen] = useState(false)
  const cases = useMemo(() => sortCases(memberships.data), [memberships.data])
  const threadRef = useMemo<ClaraCaseThreadRef | undefined>(
    () => (thread?.harnessID ? { harnessID: thread.harnessID, threadID: thread.id } : undefined),
    [thread]
  )
  const canAdd = Boolean(effectiveSpaceID && space && threadRef)
  const unavailable = !thread
    ? 'Cases are available once this thread exists.'
    : !space
      ? 'Choose a Space to manage its Cases.'
      : undefined

  return (
    <section aria-label="Cases for this thread" className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2.5">
        <div className="min-w-0">
          <h2 className="text-xs font-medium">Cases</h2>
          {!memberships.isLoading && cases.length > 0 && (
            <p className="text-[10px] text-muted-foreground">
              {cases.length === 1 ? 'In 1 Case' : `In ${cases.length} Cases`}
            </p>
          )}
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setAddOpen(true)}
          disabled={!canAdd}
          title={canAdd ? 'Add this thread to a Case' : unavailable}
        >
          <PlusIcon className="size-3.5" />
          Add to case
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-none px-3 py-3 [scrollbar-width:thin]">
        {memberships.isLoading ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <SpinnerIcon className="size-3.5 animate-spin" />
            Loading Cases…
          </p>
        ) : memberships.isError ? (
          <p className="text-xs text-destructive">
            Could not load Cases for this thread. Refresh the conversation to try again.
          </p>
        ) : cases.length === 0 ? (
          <div className="rounded-md border border-dashed px-3 py-5 text-center">
            <BriefcaseIcon className="mx-auto size-5 text-muted-foreground" />
            <p className="mt-2 text-xs font-medium">No Cases yet</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              {unavailable ?? 'Add this thread to a Case to group it with related work.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {cases.map((item) => {
              const name = item.name.trim() || 'Untitled case'
              const description = item.description.trim()
              const archived = item.archivedAt !== undefined
              return (
                <li key={item.id} className="rounded-md border bg-background/40 p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={caseDetailPath(item.id)}
                      className="inline-flex min-w-0 items-start gap-1 text-xs font-medium hover:underline"
                    >
                      <span className="line-clamp-2 break-words">{name}</span>
                      <ArrowUpRightIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                    </Link>
                    {archived && (
                      <Badge variant="secondary" className="shrink-0 text-[9px]">
                        Archived
                      </Badge>
                    )}
                  </div>

                  <p className="mt-1 line-clamp-3 break-words text-[11px] leading-relaxed text-muted-foreground">
                    {description || 'No description.'}
                  </p>

                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-2 text-[10px] text-muted-foreground">
                    <span>{linkedThreadCountLabel(item.threadCount)}</span>
                    <span aria-hidden>·</span>
                    <span>
                      {item.logCount === 1 ? '1 log entry' : `${item.logCount} log entries`}
                    </span>
                    <span aria-hidden>·</span>
                    <span>updated {formatRelativeTime(item.updatedAt)}</span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {addOpen && effectiveSpaceID && space && threadRef && (
        <Suspense fallback={null}>
          <AddToCaseFlow
            open={addOpen}
            onClose={() => setAddOpen(false)}
            spaceID={effectiveSpaceID}
            space={space}
            thread={threadRef}
            membershipIDs={new Set(cases.map((item) => item.id))}
          />
        </Suspense>
      )}
    </section>
  )
}

import { lazy, Suspense, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { BriefcaseIcon } from '@phosphor-icons/react'
import type { ClaraCaseSummary, ClaraCaseThreadRef, ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { caseDetailPath, sortCases } from '@/features/cases/case-presentation'
import { useThreadCases } from '@/features/cases/use-cases'
import { useSpace } from '@/features/spaces/use-spaces'

const AddToCaseFlow = lazy(() => import('./thread-case-add.tsx'))

/** Compact links to every Case that contains this thread. */
export function ThreadCaseLinks({ cases }: { cases: readonly ClaraCaseSummary[] }) {
  if (cases.length === 0) return null

  return (
    <span
      className="inline-flex min-w-0 flex-wrap items-center gap-1"
      aria-label="Cases containing this thread"
    >
      {cases.map((item) => {
        const name = item.name.trim() || 'Untitled case'
        const archived = item.archivedAt !== undefined
        return (
          <Link
            key={item.id}
            to={caseDetailPath(item.id)}
            title={archived ? `${name} (archived)` : name}
            className="inline-flex min-w-0 max-w-40 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <BriefcaseIcon className="size-3 shrink-0" />
            <span className="truncate">{name}</span>
            {archived && <span className="sr-only"> (archived)</span>}
          </Link>
        )
      })}
    </span>
  )
}

/** Thread-header integration: Case links plus the Add to case flow. */
export function ThreadCases({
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
  const canAdd = Boolean(effectiveSpaceID && space && thread && threadRef)

  if (!thread) return null

  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <ThreadCaseLinks cases={cases} />
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-6 max-md:size-11"
        onClick={() => setAddOpen(true)}
        disabled={!canAdd}
        aria-label="Add to case"
        title={canAdd ? 'Add to case' : 'Cases need a Space and harness'}
      >
        <BriefcaseIcon className="size-3.5" />
      </Button>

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
    </span>
  )
}

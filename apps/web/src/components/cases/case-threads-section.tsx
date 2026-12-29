import { useMemo } from 'react'
import { Link } from 'react-router'
import { ArrowSquareOutIcon, PlusIcon, XIcon } from '@phosphor-icons/react'
import type { ClaraCaseThread } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { caseThreadPath, groupCaseThreads, threadRefKey } from '@/features/cases/case-presentation'
import { formatRelativeTime } from '@/lib/format'

export function CaseThreadsSection({
  threads,
  spaceID,
  readOnly = false,
  onAdd,
  onRemove,
}: {
  threads: readonly ClaraCaseThread[]
  spaceID?: string
  readOnly?: boolean
  onAdd?: () => void
  onRemove?: (thread: ClaraCaseThread) => void
}) {
  const groups = useMemo(() => groupCaseThreads(threads), [threads])
  const byKey = useMemo(
    () => new Map(threads.map((thread) => [threadRefKey(thread), thread])),
    [threads]
  )

  return (
    <section className="space-y-3" aria-label="Threads">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold tracking-tight">Threads</h2>
        <Badge variant="secondary" className="text-[10px]">
          {threads.length}
        </Badge>
        {!readOnly && onAdd && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={onAdd}>
            <PlusIcon className="size-3.5" />
            Add threads
          </Button>
        )}
      </div>

      {groups.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
          {readOnly
            ? 'No threads are linked to this Case.'
            : 'No threads linked yet. Add threads to include their subthreads automatically.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {groups.map((group) => {
            const root = group.root
            const source = root.inheritedFrom
              ? byKey.get(threadRefKey(root.inheritedFrom))
              : undefined
            return (
              <li key={`${root.harnessID}:${root.threadID}`} className="space-y-2">
                <ThreadRow
                  thread={root}
                  spaceID={spaceID}
                  inherited={!root.explicit}
                  inheritedFromTitle={source?.title ?? root.inheritedFrom?.threadID}
                  readOnly={readOnly}
                  onRemove={onRemove}
                />
                {group.descendants.length > 0 && (
                  <ul className="ml-4 space-y-2 border-l pl-3">
                    {group.descendants.map((thread) => {
                      const parent = thread.inheritedFrom
                        ? byKey.get(threadRefKey(thread.inheritedFrom))
                        : undefined
                      return (
                        <li key={`${thread.harnessID}:${thread.threadID}`}>
                          <ThreadRow
                            thread={thread}
                            spaceID={spaceID}
                            inherited
                            inheritedFromTitle={parent?.title ?? thread.inheritedFrom?.threadID}
                            readOnly={readOnly}
                            onRemove={onRemove}
                          />
                        </li>
                      )
                    })}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function ThreadRow({
  thread,
  spaceID,
  inherited,
  inheritedFromTitle,
  readOnly,
  onRemove,
}: {
  thread: ClaraCaseThread
  spaceID?: string
  inherited: boolean
  inheritedFromTitle?: string
  readOnly: boolean
  onRemove?: (thread: ClaraCaseThread) => void
}) {
  const path = caseThreadPath(spaceID ?? thread.spaceID, thread.threadID)
  const title = thread.title.trim() || 'Untitled thread'
  const canRemove = !readOnly && thread.explicit && Boolean(onRemove)

  return (
    <Card className="gap-2 py-3">
      <CardHeader className="px-4">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <CardTitle className="min-w-0 text-sm leading-snug">
            {path ? (
              <Link to={path} className="inline-flex items-start gap-1 hover:underline">
                <span className="line-clamp-2">{title}</span>
                <ArrowSquareOutIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              </Link>
            ) : (
              <span className="line-clamp-2">{title}</span>
            )}
          </CardTitle>
          {canRemove && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 shrink-0 px-2 text-[11px]"
              aria-label={`Remove ${title} from Case`}
              onClick={() => onRemove?.(thread)}
            >
              <XIcon className="size-3.5" />
              Remove
            </Button>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
          {inherited && (
            <Badge variant="secondary" className="text-[10px]">
              Inherited
            </Badge>
          )}
          {inherited && inheritedFromTitle && (
            <span className="truncate">Inherited from {inheritedFromTitle}</span>
          )}
          {thread.agent && (
            <Badge variant="outline" className="text-[10px]">
              {thread.agent}
            </Badge>
          )}
          {thread.archived && (
            <Badge variant="outline" className="text-[10px]">
              Archived thread
            </Badge>
          )}
          {thread.updatedAt !== undefined && (
            <span>updated {formatRelativeTime(thread.updatedAt)}</span>
          )}
        </div>
      </CardHeader>
      {inherited && (
        <CardContent className="px-4">
          <p className="text-[11px] text-muted-foreground">
            Included automatically through its parent thread. Remove the explicit link to exclude
            it.
          </p>
        </CardContent>
      )}
    </Card>
  )
}

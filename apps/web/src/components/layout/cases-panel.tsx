import { lazy, Suspense, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRightIcon, BriefcaseIcon, PlusIcon, SpinnerIcon } from '@phosphor-icons/react'
import type { ClaraCaseThreadRef, ClaraThread } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { List, ListItem, Text, TextLink } from '@clara/ui/components/typography'
import { SidebarSection } from '@clara/ui/patterns/sidebar-section'
import {
  caseDetailPath,
  linkedThreadCountLabel,
  sortCases,
} from '@/features/cases/case-presentation'
import { useThreadCases } from '@/features/cases/use-cases'
import { useSpace } from '@/features/spaces/use-spaces'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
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
  const [open, setOpen] = usePersistentAccordion('cases')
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
    <SidebarSection
      aria-label="Cases for this thread"
      title="Cases"
      icon={<BriefcaseIcon />}
      open={open}
      onOpenChange={setOpen}
      meta={
        !memberships.isLoading && cases.length > 0 ? (
          <Text as="span" variant="caption" tone="muted" className="tabular-nums">
            {cases.length === 1 ? 'In 1 Case' : `In ${cases.length} Cases`}
          </Text>
        ) : undefined
      }
    >
      <Button
        size="sm"
        variant="outline"
        className="mb-2 w-full"
        onClick={() => setAddOpen(true)}
        disabled={!canAdd}
        title={canAdd ? 'Add this thread to a Case' : unavailable}
      >
        <PlusIcon className="size-3.5" />
        Add to case
      </Button>
      {memberships.isLoading ? (
        <Text variant="caption" tone="muted" className="flex items-center gap-1.5">
          <SpinnerIcon className="size-3.5 animate-spin" />
          Loading Cases…
        </Text>
      ) : memberships.isError ? (
        <Text variant="caption" tone="destructive">
          Could not load Cases for this thread. Refresh the conversation to try again.
        </Text>
      ) : cases.length === 0 ? (
        <div className="rounded-popover border border-dashed px-3 py-5 text-center">
          <BriefcaseIcon className="mx-auto size-5 text-muted-foreground" />
          <Text variant="caption" weight="medium" className="mt-2">
            No Cases yet
          </Text>
          <Text variant="caption" tone="muted" className="mt-1 leading-relaxed">
            {unavailable ?? 'Add this thread to a Case to group it with related work.'}
          </Text>
        </div>
      ) : (
        <List plain className="space-y-2">
          {cases.map((item) => {
            const name = item.name.trim() || 'Untitled case'
            const description = item.description.trim()
            const archived = item.archivedAt !== undefined
            return (
              <ListItem key={item.id} className="rounded-popover border bg-background/40 p-2.5">
                <div className="flex items-start justify-between gap-2">
                  <TextLink
                    asChild
                    variant="quiet"
                    className="inline-flex min-w-0 items-start gap-1 text-inherit"
                  >
                    <Link to={caseDetailPath(item.id)} data-navigation-item="">
                      <Text
                        as="span"
                        variant="caption"
                        weight="medium"
                        className="line-clamp-2 break-words"
                      >
                        {name}
                      </Text>
                      <ArrowUpRightIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                    </Link>
                  </TextLink>
                  {archived && (
                    <Badge variant="secondary" size="micro" className="shrink-0">
                      Archived
                    </Badge>
                  )}
                </div>

                <Text
                  variant="caption"
                  tone="muted"
                  className="mt-1 line-clamp-3 break-words leading-relaxed"
                >
                  {description || 'No description.'}
                </Text>

                <Text
                  as="div"
                  variant="micro"
                  tone="muted"
                  className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-2"
                >
                  <span>{linkedThreadCountLabel(item.threadCount)}</span>
                  <span aria-hidden>·</span>
                  <span>
                    {item.logCount === 1 ? '1 log entry' : `${item.logCount} log entries`}
                  </span>
                  <span aria-hidden>·</span>
                  <span>updated {formatRelativeTime(item.updatedAt)}</span>
                </Text>
              </ListItem>
            )
          })}
        </List>
      )}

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
    </SidebarSection>
  )
}

import { useCallback, useRef, useState, type ReactNode } from 'react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { queryKeys } from '@clara/sdk'
import { useQueryClient } from '@tanstack/react-query'
import { GitChangesPanel, GitCommitsPanel } from '@/components/layout/git-panel'
import { BranchStateLabel } from '@/components/layout/branch-state-label'
import { ThreadVcsSection } from '@/components/layout/thread-vcs-section'
import { useHarnessScope } from '@/features/harness/harness-scope'
import { changesBaseRef, useGitChanges, useVcsSummary } from '@/features/git/use-git'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { useSectionOpenRequest } from '@/hooks/use-section-open-request'
import { formatCount } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import {
  ArrowsClockwiseIcon,
  CaretRightIcon,
  GitBranchIcon,
  SpinnerIcon,
} from '@phosphor-icons/react'

/**
 * One collapsible Git dock for the thread directory; its closed header shows
 * whether the work is in its base branch. The summary stays above
 * the collapsed-by-default Changes and Commits sub-accordions, which render only
 * when the repository has something to list; a shortcut request expands Git and
 * Changes without mounting the inactive view.
 */
export function ThreadGitSection({
  directory,
  harnessID,
  openRequested,
  onOpenRequestHandled,
}: {
  directory: string | undefined
  harnessID?: string
  /** A shortcut asked for this section and it has not opened yet. */
  openRequested?: boolean
  onOpenRequestHandled?: () => void
}) {
  const [open, setOpen] = usePersistentAccordion('git')
  const [changesOpen, setChangesOpen] = usePersistentAccordion('gitChanges')
  const [commitsOpen, setCommitsOpen] = usePersistentAccordion('gitCommits')
  const [refreshing, setRefreshing] = useState(false)
  const queryClient = useQueryClient()
  const scope = useHarnessScope()
  const target = harnessID ?? scope
  const summaryQuery = useVcsSummary(directory, harnessID)
  const summary = directory && !summaryQuery.isError ? summaryQuery.data : undefined
  const showCommits = (summary?.ahead ?? 0) > 0
  // Changes diffs against the base, so commits ahead count. An unknown dirty
  // state keeps the view reachable for its own error and Retry.
  const showChanges = Boolean(summary) && (summary?.dirty !== false || showCommits)
  // The summary counts uncommitted files only, so once commits are ahead the
  // full count waits for the opened list.
  const changesQuery = useGitChanges(
    directory,
    summary ? changesBaseRef(summary) : undefined,
    harnessID,
    {
      enabled: open && changesOpen && showChanges,
    }
  )
  const changedCount =
    (changesOpen ? changesQuery.data?.length : undefined) ??
    (showCommits ? undefined : (summary?.changedFiles ?? undefined))
  const sectionRef = useRef<HTMLElement>(null)

  const openSection = useCallback(() => {
    setOpen(true)
    setChangesOpen(true)
  }, [setOpen, setChangesOpen])
  useSectionOpenRequest({
    requested: openRequested,
    open: openSection,
    sectionRef,
    onHandled: onOpenRequestHandled,
  })

  const refresh = () => {
    if (refreshing) return
    setRefreshing(true)
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.vcsSummary(directory, target) }),
      queryClient.invalidateQueries({ queryKey: ['vcs', 'changes'] }),
      queryClient.invalidateQueries({ queryKey: ['git', 'commits'] }),
    ])
      .catch(() => undefined)
      .finally(() => setRefreshing(false))
  }

  return (
    <section ref={sectionRef} aria-label="Git" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center transition-colors hover:state-hover">
          <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 px-3 py-2 text-xs font-medium">
            <CaretRightIcon
              className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
            />
            <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span>Git</span>
            {!open && summary && (
              <BranchStateLabel summary={summary} size="tiny" weight="normal" className="ml-auto" />
            )}
          </CollapsibleTrigger>
          {open && (
            <Button
              variant="ghost"
              size="icon"
              className="mr-1.5 size-6 shrink-0 text-muted-foreground max-md:size-11"
              onClick={refresh}
              disabled={refreshing}
              title="Refresh git"
            >
              {refreshing ? (
                <SpinnerIcon className="size-3.5 animate-spin max-md:size-5" />
              ) : (
                <ArrowsClockwiseIcon className="size-3.5 max-md:size-5" />
              )}
              <span className="sr-only">Refresh git</span>
            </Button>
          )}
        </div>
        <CollapsibleContent>
          <Text as="div" size="tiny" className="space-y-2.5 px-3 pt-1 pb-3">
            <ThreadVcsSection directory={directory} harnessID={harnessID} />
            {showChanges && (
              <div className="border-t border-border/60 pt-1.5">
                <GitList
                  label="Changes"
                  count={changedCount}
                  open={changesOpen}
                  onOpenChange={setChangesOpen}
                >
                  <GitChangesPanel directory={directory} harnessID={harnessID} />
                </GitList>
                {showCommits && (
                  <GitList
                    label="Commits"
                    count={summary?.ahead ?? undefined}
                    open={commitsOpen}
                    onOpenChange={setCommitsOpen}
                  >
                    <GitCommitsPanel directory={directory} harnessID={harnessID} />
                  </GitList>
                )}
              </div>
            )}
          </Text>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

/** A folded list with its count; only an open list mounts its view. */
function GitList({
  label,
  count,
  open,
  onOpenChange,
  children,
}: {
  label: string
  count: number | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger className="flex w-full items-center gap-1.5 rounded-sm py-1 font-medium outline-none focus-visible:ring-1 focus-visible:ring-ring max-md:min-h-11">
        <CaretRightIcon
          className={cn(
            'size-3 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-90'
          )}
        />
        <span>{label}</span>
        {count !== undefined && (
          <Text as="span" size="inherit" weight="normal" tone="muted" className="tabular-nums">
            {formatCount(count)}
          </Text>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent>
        {open && (
          <div className="max-h-40 overflow-y-auto pt-1 pr-1 pb-1 pl-4.5 [scrollbar-width:thin]">
            {children}
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

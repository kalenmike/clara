import { useEffect, useRef, useState } from 'react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Button } from '@clara/ui/components/button'
import { queryKeys } from '@clara/sdk'
import { useQueryClient } from '@tanstack/react-query'
import { GitChangesPanel, GitCommitsPanel } from '@/components/layout/git-panel'
import { ThreadVcsSection } from '@/components/layout/thread-vcs-section'
import { useHarnessScope } from '@/features/harness/harness-scope'
import { useVcsSummary } from '@/features/git/use-git'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { cn } from '@clara/ui/lib/utils'
import {
  ArrowsClockwiseIcon,
  CaretRightIcon,
  GitBranchIcon,
  SpinnerIcon,
} from '@phosphor-icons/react'

/**
 * One collapsible Git dock for the thread directory. The summary stays above
 * the collapsed-by-default Changes and Commits sub-accordions, which render only
 * when the repository has something to list; a shortcut request expands Git and
 * Changes without mounting the inactive view.
 */
export function ThreadGitSection({
  directory,
  harnessID,
  openRequest,
}: {
  directory: string | undefined
  harnessID?: string
  openRequest?: number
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
  const sectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!openRequest) return
    setOpen(true)
    setChangesOpen(true)
    const frame = window.requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ block: 'nearest' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [openRequest, setOpen, setChangesOpen])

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
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:bg-sidebar-accent/60">
          <CaretRightIcon
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Git</span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-3 pt-1 pb-3">
            <div className="flex items-start justify-between gap-2 pb-2">
              <div className="min-w-0 flex-1">
                <ThreadVcsSection directory={directory} harnessID={harnessID} />
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 shrink-0 max-md:size-11"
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
            </div>
            {showChanges && (
              <div className="space-y-1 border-t pt-2">
                <Collapsible open={changesOpen} onOpenChange={setChangesOpen}>
                  <CollapsibleTrigger className="flex w-full items-center gap-1.5 py-1 text-[11px] font-medium transition-colors hover:text-foreground">
                    <CaretRightIcon
                      className={cn(
                        'size-3 shrink-0 text-muted-foreground transition-transform',
                        changesOpen && 'rotate-90'
                      )}
                    />
                    <span>Changes</span>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    {changesOpen && (
                      <div className="h-40 overflow-y-auto pt-1 pr-1 [scrollbar-width:thin]">
                        <GitChangesPanel directory={directory} harnessID={harnessID} />
                      </div>
                    )}
                  </CollapsibleContent>
                </Collapsible>
                {showCommits && (
                  <Collapsible open={commitsOpen} onOpenChange={setCommitsOpen}>
                    <CollapsibleTrigger className="flex w-full items-center gap-1.5 py-1 text-[11px] font-medium transition-colors hover:text-foreground">
                      <CaretRightIcon
                        className={cn(
                          'size-3 shrink-0 text-muted-foreground transition-transform',
                          commitsOpen && 'rotate-90'
                        )}
                      />
                      <span>Commits</span>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      {commitsOpen && (
                        <div className="h-40 overflow-y-auto pt-1 pr-1 [scrollbar-width:thin]">
                          <GitCommitsPanel directory={directory} harnessID={harnessID} />
                        </div>
                      )}
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </div>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

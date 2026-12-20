import { useEffect, useRef, useState } from 'react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Button } from '@clara/ui/components/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { queryKeys } from '@clara/sdk'
import { useQueryClient } from '@tanstack/react-query'
import { GitChangesPanel, GitCommitsPanel } from '@/components/layout/git-panel'
import { ThreadVcsSection } from '@/components/layout/thread-vcs-section'
import { useHarnessScope } from '@/features/harness/harness-scope'
import { cn } from '@clara/ui/lib/utils'
import {
  ArrowsClockwiseIcon,
  CaretRightIcon,
  GitBranchIcon,
  SpinnerIcon,
} from '@phosphor-icons/react'

type GitTab = 'changes' | 'commits'

/**
 * One collapsible Git dock for the thread directory. The summary stays above
 * the Changes and Commits tabs; a shortcut request expands it on Changes
 * without mounting the inactive tab's queries.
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
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<GitTab>('changes')
  const [refreshing, setRefreshing] = useState(false)
  const queryClient = useQueryClient()
  const scope = useHarnessScope()
  const target = harnessID ?? scope
  const sectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!openRequest) return
    setOpen(true)
    setTab('changes')
    const frame = window.requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ block: 'nearest' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [openRequest])

  const refresh = () => {
    if (refreshing) return
    setRefreshing(true)
    const activeKey = tab === 'changes' ? ['vcs', 'changes'] : ['git', 'commits']
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.vcsSummary(directory, target) }),
      queryClient.invalidateQueries({ queryKey: activeKey }),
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
            <Tabs value={tab} onValueChange={(value) => setTab(value as GitTab)} className="gap-2">
              <TabsList className="h-7 w-full max-md:h-11">
                <TabsTrigger value="changes" className="text-[11px] max-md:text-sm">
                  Changes
                </TabsTrigger>
                <TabsTrigger value="commits" className="text-[11px] max-md:text-sm">
                  Commits
                </TabsTrigger>
              </TabsList>
              <TabsContent value="changes">
                {tab === 'changes' && (
                  <GitChangesPanel directory={directory} harnessID={harnessID} />
                )}
              </TabsContent>
              <TabsContent value="commits">
                {tab === 'commits' && (
                  <GitCommitsPanel directory={directory} harnessID={harnessID} />
                )}
              </TabsContent>
            </Tabs>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

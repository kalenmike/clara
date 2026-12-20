import { useEffect, useRef, useState } from 'react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { GitChangesPanel, GitCommitsPanel } from '@/components/layout/git-panel'
import { ThreadVcsSection } from '@/components/layout/thread-vcs-section'
import type { CommitWindow } from '@/features/git/use-git'
import { cn } from '@clara/ui/lib/utils'
import { CaretRightIcon, GitBranchIcon } from '@phosphor-icons/react'

type GitTab = 'info' | 'changes' | 'commits'

/**
 * One collapsible Git dock for the thread directory. The accordion starts open
 * on Info, matching the other pinned docks; a shortcut request expands it on
 * Changes without mounting the inactive tabs' queries.
 */
export function ThreadGitSection({
  directory,
  harnessID,
  commitWindow,
  openRequest,
}: {
  directory: string | undefined
  harnessID?: string
  commitWindow: CommitWindow | undefined
  openRequest?: number
}) {
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<GitTab>('info')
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
          <div className="max-h-64 overflow-y-auto px-3 pt-1 pb-3 [scrollbar-gutter:stable] [scrollbar-width:thin]">
            <Tabs value={tab} onValueChange={(value) => setTab(value as GitTab)} className="gap-2">
              <TabsList className="h-7 w-full max-md:h-11">
                <TabsTrigger value="info" className="text-[11px] max-md:text-sm">
                  Info
                </TabsTrigger>
                <TabsTrigger value="changes" className="text-[11px] max-md:text-sm">
                  Changes
                </TabsTrigger>
                <TabsTrigger value="commits" className="text-[11px] max-md:text-sm">
                  Commits
                </TabsTrigger>
              </TabsList>
              <TabsContent value="info">
                {tab === 'info' && (
                  <ThreadVcsSection
                    directory={directory}
                    harnessID={harnessID}
                    showHeading={false}
                  />
                )}
              </TabsContent>
              <TabsContent value="changes">
                {tab === 'changes' && <GitChangesPanel directory={directory} />}
              </TabsContent>
              <TabsContent value="commits">
                {tab === 'commits' && (
                  <GitCommitsPanel directory={directory} commitWindow={commitWindow} />
                )}
              </TabsContent>
            </Tabs>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

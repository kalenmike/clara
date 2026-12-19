import { useMemo } from 'react'

import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { PairTerminal } from '@/components/chat/pair-terminal'
import { FilesPanel, type FilesView } from '@/components/layout/files-panel'
import { ThreadInfoPanel, type ThreadHarnessInfo } from '@/components/layout/thread-info-panel'
import { ThreadPlanDock } from '@/components/layout/thread-plan-dock'
import { SubagentDock } from '@/components/layout/subagent-dock'
import { Button } from '@clara/ui/components/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import type { ChatSnapshot } from '@clara/sdk'
import { lastThreadActivity, type CommitWindow } from '@/features/git/use-git'
import { useSidePanelWidthState } from '@/components/layout/side-panel-width'
import { SIDE_PANEL_WIDTH_MAX, SIDE_PANEL_WIDTH_MIN, type SidePanelTab } from '@/lib/storage'
import { cn } from '@clara/ui/lib/utils'
import { XIcon, ChartBarIcon, TreeStructureIcon, TerminalWindowIcon } from '@phosphor-icons/react'

export function SidePanel({
  thread,
  snapshot,
  messages,
  directory,
  spaceID,
  canonical,
  harness,
  draft,
  tab,
  onTabChange,
  filesView,
  onFilesViewChange,
  selectedFile,
  onOpenFile,
  onClose,
  resizable = true,
  className,
}: {
  thread: ClaraThread | undefined
  snapshot: ChatSnapshot
  messages: ClaraThreadMessage[]
  directory: string | undefined
  spaceID: string | undefined
  canonical: string | undefined
  harness?: ThreadHarnessInfo
  draft: boolean
  tab: SidePanelTab
  onTabChange: (tab: SidePanelTab) => void
  filesView: FilesView
  onFilesViewChange: (view: FilesView) => void
  selectedFile?: string
  onOpenFile: (path: string) => void
  /** Shown as an in-panel close control when the panel is a sheet. */
  onClose?: () => void
  resizable?: boolean
  className?: string
}) {
  const panel = useSidePanelWidthState()
  const commitWindow = useMemo<CommitWindow | undefined>(() => {
    const since = thread?.time.created
    if (since === undefined) return undefined
    return {
      since,
      // While a turn runs, leave the upper bound open so its commits count. The
      // latest message closes the window when the thread goes idle.
      until: snapshot.status.type === 'idle' ? lastThreadActivity(messages) : undefined,
    }
  }, [messages, thread?.time.created, snapshot.status.type])
  if (!panel) throw new Error('SidePanel must be used inside SidePanelWidthProvider')
  const { width, dragging, handleProps } = panel

  return (
    <aside
      style={resizable ? { width } : undefined}
      className={cn(
        'relative flex h-full min-h-0 w-72 shrink-0 flex-col overflow-hidden border-l bg-sidebar/40 text-xs',
        className
      )}
    >
      {resizable && (
        <div
          {...handleProps}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize side panel"
          aria-valuenow={width}
          aria-valuemin={SIDE_PANEL_WIDTH_MIN}
          aria-valuemax={SIDE_PANEL_WIDTH_MAX}
          tabIndex={0}
          className={cn(
            'group absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize touch-none outline-none',
            'focus-visible:bg-primary/10'
          )}
        >
          <div
            className={cn(
              'absolute inset-y-0 left-0 w-px transition-colors',
              dragging
                ? 'bg-primary'
                : 'bg-transparent group-hover:bg-primary/50 group-focus-visible:bg-primary'
            )}
          />
        </div>
      )}
      <Tabs
        value={tab}
        onValueChange={(value) => onTabChange(value as SidePanelTab)}
        className="min-h-0 flex-1 gap-0"
      >
        <div className="flex shrink-0 items-center gap-1 border-b p-2">
          <TabsList className="min-w-0 flex-1 max-md:h-[51px]!">
            <TabsTrigger value="info" className="text-[11px]">
              <ChartBarIcon className="size-3.5" />
              Info
            </TabsTrigger>
            <TabsTrigger value="files" className="text-[11px]">
              <TreeStructureIcon className="size-3.5" />
              Files
            </TabsTrigger>
            <TabsTrigger value="terminal" className="text-[11px]">
              <TerminalWindowIcon className="size-3.5" />
              Terminal
            </TabsTrigger>
          </TabsList>
          {onClose && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              title="Close panel"
              className="shrink-0 max-md:size-11"
            >
              <XIcon className="size-4 max-md:size-5" />
              <span className="sr-only">Close panel</span>
            </Button>
          )}
        </div>
        <TabsContent value="info" className="min-h-0 flex-1 overflow-y-auto p-3">
          <ThreadInfoPanel thread={thread} snapshot={snapshot} harness={harness} />
        </TabsContent>
        <TabsContent value="files" className="min-h-0 flex-1 overflow-y-auto p-3">
          <FilesPanel
            directory={directory}
            spaceID={spaceID}
            canonical={canonical}
            commitWindow={commitWindow}
            view={filesView}
            onViewChange={onFilesViewChange}
            selectedFile={selectedFile}
            onOpenFile={onOpenFile}
          />
        </TabsContent>
        <TabsContent value="terminal" className="min-h-0 flex-1 overflow-hidden p-0">
          <PairTerminal
            threadID={thread?.id ?? ''}
            title={thread?.title}
            directory={directory}
            messages={messages}
            status={snapshot.status}
          />
        </TabsContent>
      </Tabs>
      <SubagentDock thread={thread} spaceID={spaceID} />
      <ThreadPlanDock
        thread={thread}
        messages={messages}
        draft={draft}
        busy={snapshot.status.type !== 'idle'}
      />
    </aside>
  )
}

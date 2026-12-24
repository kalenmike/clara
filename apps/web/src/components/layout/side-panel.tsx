import { createPortal } from 'react-dom'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { useAppHeaderSlot } from '@/components/layout/app-header-slot'
import { FilesPanel } from '@/components/layout/files-panel'
import { NotesPanel } from '@/components/layout/notes-panel'
import type { ThreadHarnessInfo } from '@/components/layout/thread-info-panel'
import { PlanUsageDock } from '@/components/layout/plan-usage-dock'
import { ThreadActionsBar } from '@/components/layout/thread-actions-bar'
import { ThreadInfoDock } from '@/components/layout/thread-info-dock'
import { ThreadGitSection } from '@/components/layout/thread-git-section'
import { ThreadPlanDock } from '@/components/layout/thread-plan-dock'
import { SubagentDock } from '@/components/layout/subagent-dock'
import { ToolCallsDock } from '@/components/layout/tool-calls-dock'
import type { ToolCallTarget } from '@/features/chat/tool-calls'
import { threadGitDirectory } from '@/features/git/thread-git-directory'
import { Button } from '@clara/ui/components/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import type { ChatSnapshot } from '@clara/sdk'
import { useSidePanelWidthState } from '@/components/layout/side-panel-width'
import { SIDE_PANEL_WIDTH_MAX, SIDE_PANEL_WIDTH_MIN, type SidePanelTab } from '@/lib/storage'
import { cn } from '@clara/ui/lib/utils'
import { XIcon, ChartBarIcon, NotepadIcon, TreeStructureIcon } from '@phosphor-icons/react'

export function SidePanel({
  thread,
  snapshot,
  messages,
  directory,
  spaceID,
  harness,
  draft,
  tab,
  onTabChange,
  infoOpenRequest,
  gitOpenRequest,
  toolCallsOpenRequest,
  filesOpenRequest,
  onSelectToolCall,
  selectedFile,
  onOpenFile,
  onAddToMessage,
  onFork,
  forkPending,
  onDeleted,
  onOpenRecords,
  onClose,
  resizable = true,
  className,
}: {
  thread: ClaraThread | undefined
  snapshot: ChatSnapshot
  messages: ClaraThreadMessage[]
  directory: string | undefined
  spaceID: string | undefined
  harness?: ThreadHarnessInfo
  draft: boolean
  tab: SidePanelTab
  onTabChange: (tab: SidePanelTab) => void
  infoOpenRequest?: number
  gitOpenRequest?: number
  toolCallsOpenRequest?: number
  filesOpenRequest?: number
  onSelectToolCall: (target: ToolCallTarget) => void
  selectedFile?: string
  onOpenFile: (path: string) => void
  /** Puts text from Notes at the end of the thread's unsent message. */
  onAddToMessage: (text: string) => void
  onFork: () => void
  forkPending: boolean
  onDeleted: (thread: ClaraThread) => void
  /** Open the read-only retained log, including superseded records. */
  onOpenRecords?: () => void
  /** Shown as an in-panel close control when the panel is a sheet. */
  onClose?: () => void
  resizable?: boolean
  className?: string
}) {
  const panel = useSidePanelWidthState()
  const headerSlot = useAppHeaderSlot()
  if (!panel) throw new Error('SidePanel must be used inside SidePanelWidthProvider')
  const { width, dragging, handleProps } = panel
  // A docked panel shares the app header's row with its toggle; a sheet covers
  // the header, so it keeps the tabs beside its own close button. The portaled
  // list sets its height because the `group/tabs` ancestor is not in its DOM.
  const tabsNode = resizable ? (headerSlot?.panelTabsNode ?? null) : null
  const tabsList = (
    <TabsList className={cn('min-w-0 flex-1', tabsNode ? 'h-8' : 'max-md:h-[51px]!')}>
      <TabsTrigger value="info" className="text-[11px]">
        <ChartBarIcon className="size-3.5" />
        Info
      </TabsTrigger>
      <TabsTrigger value="files" className="text-[11px]">
        <TreeStructureIcon className="size-3.5" />
        Files
      </TabsTrigger>
      <TabsTrigger value="notes" className="text-[11px]">
        <NotepadIcon className="size-3.5" />
        Notes
      </TabsTrigger>
    </TabsList>
  )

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
        {tabsNode ? (
          createPortal(tabsList, tabsNode)
        ) : (
          <div className="flex shrink-0 items-center gap-1 border-b p-2">
            {tabsList}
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
        )}
        <TabsContent value="info" className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
          <div className="flex flex-col [&>section:first-child]:border-t-0">
            {thread && (
              <ThreadActionsBar
                key={thread.id}
                thread={thread}
                onFork={onFork}
                forkPending={forkPending}
                onDeleted={onDeleted}
              />
            )}
            <ThreadInfoDock
              thread={thread}
              snapshot={snapshot}
              harness={harness}
              openRequest={infoOpenRequest}
              onOpenRecords={onOpenRecords}
            />
            <PlanUsageDock thread={thread} />
            <ThreadGitSection
              directory={thread && threadGitDirectory(thread)}
              harnessID={thread?.harnessID}
              openRequest={gitOpenRequest}
            />
            <ToolCallsDock
              thread={thread}
              messages={messages}
              status={snapshot.status}
              openRequest={toolCallsOpenRequest}
              onSelectCall={onSelectToolCall}
            />
            <SubagentDock thread={thread} spaceID={spaceID} />
            <ThreadPlanDock
              thread={thread}
              messages={messages}
              draft={draft}
              busy={snapshot.status.type !== 'idle'}
            />
          </div>
        </TabsContent>
        <TabsContent
          value="files"
          className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]"
        >
          {/* Further Files sections stack here, as they do on Info. */}
          <div className="flex flex-col [&>section:first-child]:border-t-0">
            <FilesPanel
              directory={directory}
              selectedFile={selectedFile}
              openRequest={filesOpenRequest}
              onOpenFile={onOpenFile}
            />
          </div>
        </TabsContent>
        <TabsContent
          value="notes"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-width:thin]"
        >
          {/* Further Notes sections stack here; the open note takes the spare height. */}
          <div className="flex shrink-0 grow flex-col [&>section:first-child]:border-t-0">
            <NotesPanel
              key={thread?.id ?? 'none'}
              threadID={thread?.id}
              onAddToMessage={onAddToMessage}
            />
          </div>
        </TabsContent>
      </Tabs>
    </aside>
  )
}

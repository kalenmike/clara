import { lazy, Suspense, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { useAppHeaderSlot } from '@/components/layout/app-header-slot'
import { ArtifactsPanel } from '@/components/layout/artifacts-panel'
import { FilesPanel } from '@/components/layout/files-panel'
import { LinksPanel } from '@/components/layout/links-panel'
import { NotesPanel } from '@/components/layout/notes-panel'
import type { ThreadHarnessInfo } from '@/components/layout/thread-info-panel'
import { PlanUsageDock } from '@/components/layout/plan-usage-dock'
import { ThreadActionsBar } from '@/components/layout/thread-actions-bar'
import { ThreadInfoDock } from '@/components/layout/thread-info-dock'
import { ThreadGitSection } from '@/components/layout/thread-git-section'
import { ThreadPlanDock } from '@/components/layout/thread-plan-dock'
import { SidePanelTabs } from '@/components/layout/side-panel-tabs'
import { useNavigationRegion } from '@/features/navigation/use-navigation-region'
import { useThreadBackgroundWork } from '@/features/running/use-thread-background-work'
import { useRunningSubagentThreads } from '@/features/threads/use-subagent-threads'
import { SubagentDock } from '@/components/layout/subagent-dock'
import { ToolCallsDock } from '@/components/layout/tool-calls-dock'
import type { SidePanelSection } from '@/hooks/use-section-open-request'
import type { ToolCallTarget } from '@/features/chat/tool-calls'
import { threadGitDirectory } from '@/features/git/thread-git-directory'
import { Button } from '@clara/ui/components/button'
import { Tabs, TabsContent } from '@clara/ui/components/tabs'
import type { ChatSnapshot } from '@clara/sdk'
import { useSidePanelWidthState } from '@/components/layout/side-panel-width'
import { designPxToRem } from '@/lib/ui-scale'
import { SIDE_PANEL_WIDTH_MAX, SIDE_PANEL_WIDTH_MIN, type SidePanelTab } from '@/lib/storage'
import { cn } from '@clara/ui/lib/utils'
import { Text } from '@clara/ui/components/typography'
import { XIcon } from '@phosphor-icons/react'

const CasesPanel = lazy(() =>
  import('@/components/layout/cases-panel.tsx').then((module) => ({ default: module.CasesPanel }))
)

type SidePanelProps = {
  thread: ClaraThread
  snapshot: ChatSnapshot
  messages: ClaraThreadMessage[]
  directory: string | undefined
  spaceID: string | undefined
  harness?: ThreadHarnessInfo
  draft: boolean
  working: boolean
  tab: SidePanelTab
  onTabChange: (tab: SidePanelTab) => void
  /** The section a shortcut asked for, until that section has opened. */
  openRequest?: SidePanelSection
  onOpenRequestHandled?: () => void
  onSelectToolCall: (target: ToolCallTarget) => void
  selectedFile?: string
  onOpenFile: (path: string, options?: { diff?: boolean }) => void
  selectedArtifact?: string
  onOpenArtifact: (artifactID: string) => void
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
}

/**
 * A thread's right-hand column. The panel body is scoped to the thread ID, so
 * opening another thread replaces its sections, editors, and scroll state.
 */
export function SidePanel(props: SidePanelProps) {
  return <ThreadSidePanel key={props.thread.id} {...props} />
}

function ThreadSidePanel({
  thread,
  snapshot,
  messages,
  directory,
  spaceID,
  harness,
  draft,
  working,
  tab,
  onTabChange,
  openRequest,
  onOpenRequestHandled,
  onSelectToolCall,
  selectedFile,
  onOpenFile,
  selectedArtifact,
  onOpenArtifact,
  onAddToMessage,
  onFork,
  forkPending,
  onDeleted,
  onOpenRecords,
  onClose,
  resizable = true,
  className,
}: SidePanelProps) {
  const panel = useSidePanelWidthState()
  const headerSlot = useAppHeaderSlot()
  const regionRef = useNavigationRegion<HTMLElement>()
  const backgroundWork = useThreadBackgroundWork(thread)
  const runningSubagents = useRunningSubagentThreads(thread)
  const activityRunning = backgroundWork.length > 0 || runningSubagents.length > 0
  if (!panel) throw new Error('SidePanel must be used inside SidePanelWidthProvider')
  const { width, dragging, handleProps } = panel
  const relatedViewportRef = useRef<HTMLDivElement>(null)
  // A docked panel shares the app header's row with its toggle; a sheet covers
  // the header, so it keeps the tabs beside its own close button.
  const tabsNode = resizable ? (headerSlot?.panelTabsNode ?? null) : null

  return (
    <aside
      ref={regionRef}
      data-rain="none"
      data-side-panel=""
      data-navigation-region=""
      tabIndex={-1}
      style={resizable ? { width: designPxToRem(width) } : undefined}
      className={cn(
        'relative flex h-full min-h-0 w-72 shrink-0 flex-col overflow-hidden border-l outline-none',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        // Docked, it lies over the rain: the same tint, mixed opaque.
        resizable
          ? 'bg-[color-mix(in_srgb,var(--sidebar)_40%,var(--background))]'
          : 'bg-sidebar/40',
        className
      )}
    >
      {resizable && (
        <div
          {...handleProps}
          role="separator"
          data-navigation-native=""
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
          createPortal(<SidePanelTabs running={activityRunning} />, tabsNode)
        ) : (
          <div className="flex h-12 shrink-0 items-center gap-1 border-b px-2">
            <SidePanelTabs running={activityRunning} />
            {onClose && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onClose}
                title="Close panel"
                className="ml-auto shrink-0 max-md:size-11"
              >
                <XIcon className="size-4 max-md:size-5" />
                <span className="sr-only">Close panel</span>
              </Button>
            )}
          </div>
        )}
        <TabsContent
          value="info"
          data-navigation-scroll={tab === 'info' ? '' : undefined}
          className="min-h-0 flex-1 overflow-y-auto overscroll-none [scrollbar-width:thin]"
        >
          <div className="flex flex-col [&>section:first-child]:border-t-0">
            <ThreadInfoDock
              thread={thread}
              snapshot={snapshot}
              harness={harness}
              openRequested={openRequest === 'threadInfo'}
              onOpenRequestHandled={onOpenRequestHandled}
              onOpenRecords={onOpenRecords}
            />
            <PlanUsageDock thread={thread} />
          </div>
        </TabsContent>
        <TabsContent
          ref={relatedViewportRef}
          value="related"
          data-navigation-scroll={tab === 'related' ? '' : undefined}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-none [scrollbar-width:thin]"
        >
          {/* Artifacts, Links, Cases, and Notes stack here; an open note grows with its text up to this pane's height. */}
          <div className="flex shrink-0 flex-col [&>section:first-child]:border-t-0">
            <ArtifactsPanel thread={thread} selectedID={selectedArtifact} onOpen={onOpenArtifact} />
            <LinksPanel messages={messages} />
            {tab === 'related' && (
              <Suspense
                fallback={
                  <Text variant="caption" tone="muted" className="shrink-0 border-t px-3 py-2">
                    Loading Cases…
                  </Text>
                }
              >
                <CasesPanel thread={thread} spaceID={spaceID} />
              </Suspense>
            )}
            <NotesPanel
              threadID={thread.id}
              onAddToMessage={onAddToMessage}
              viewportRef={relatedViewportRef}
            />
          </div>
        </TabsContent>
        <TabsContent
          value="activity"
          data-navigation-scroll={tab === 'activity' ? '' : undefined}
          className="min-h-0 flex-1 overflow-y-auto overscroll-none [scrollbar-width:thin]"
        >
          {/* Tool Calls, Sub-agents, and Plan stack here. */}
          <div className="flex flex-col [&>section:first-child]:border-t-0">
            <ToolCallsDock
              thread={thread}
              messages={messages}
              status={snapshot.status}
              openRequested={openRequest === 'toolCalls'}
              onOpenRequestHandled={onOpenRequestHandled}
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
          data-navigation-scroll={tab === 'files' ? '' : undefined}
          className="min-h-0 flex-1 overflow-y-auto overscroll-none [scrollbar-width:thin]"
        >
          {/* Git and Files stack here; further Files sections follow the same pattern. */}
          <div className="flex flex-col [&>section:first-child]:border-t-0">
            <ThreadGitSection
              directory={threadGitDirectory(thread)}
              harnessID={thread?.harnessID}
              openRequested={openRequest === 'git'}
              onOpenRequestHandled={onOpenRequestHandled}
            />
            <FilesPanel
              directory={directory}
              selectedFile={selectedFile}
              openRequested={openRequest === 'files'}
              onOpenRequestHandled={onOpenRequestHandled}
              onOpenFile={onOpenFile}
            />
          </div>
        </TabsContent>
      </Tabs>
      <ThreadActionsBar
        thread={thread}
        draft={draft}
        working={working}
        onFork={onFork}
        forkPending={forkPending}
        onDeleted={onDeleted}
      />
    </aside>
  )
}

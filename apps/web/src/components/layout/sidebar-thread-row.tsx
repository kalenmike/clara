import type { KeyboardEvent, MouseEvent, ReactElement, Ref } from 'react'
import { Link } from 'react-router'
import type { ClaraThread } from '@clara/api-contract'
import { HoverCard, HoverCardTrigger } from '@clara/ui/components/hover-card'
import { SidebarThreadArchiveButton } from '@/components/layout/sidebar-thread-archive-button'
import {
  SidebarThreadCard,
  type SidebarThreadHarness,
} from '@/components/layout/sidebar-thread-card'
import { SidebarThreadContextMenu } from '@/components/layout/sidebar-thread-context-menu'
import { ThreadModeIcon } from '@/components/threads/thread-mode-icon'
import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { threadModeOf } from '@/features/chat/thread-mode'
import type { ThreadBatchAction } from '@/features/threads/thread-menu'
import type { ThreadStatusKind } from '@/features/threads/thread-status'
import { formatCompactAge } from '@/lib/format'
import { isDesktop } from '@/lib/runtime'
import { cn } from '@clara/ui/lib/utils'

export function SidebarThreadRow({
  thread,
  spaceID,
  selected,
  bulkSelected,
  status,
  subagentsRunning,
  unread,
  canMarkUnread,
  onSelect,
  onExtend,
  onContextTarget,
  contextThreads,
  onRequestAction,
  onRequestDelete,
  onNavigate,
  linkRef,
  harness,
  projectName,
  projectLabel,
  supportsHover,
}: {
  thread: ClaraThread
  spaceID: string
  selected: boolean
  bulkSelected: boolean
  status: ThreadStatusKind
  subagentsRunning?: boolean
  unread: boolean
  canMarkUnread: boolean
  onSelect: () => void
  onExtend: () => void
  onContextTarget: () => void
  contextThreads: readonly ClaraThread[]
  onRequestAction: (action: ThreadBatchAction, threads: readonly ClaraThread[]) => void
  onRequestDelete: (thread: ClaraThread) => void
  onNavigate?: () => void
  linkRef?: Ref<HTMLAnchorElement>
  harness?: SidebarThreadHarness
  /** The thread's project name, always named in the hover card. */
  projectName?: string
  /** The project name in the row, set only when the space has several projects. */
  projectLabel?: string
  supportsHover?: boolean
}) {
  const saved = thread.saved === true
  const mode = threadModeOf(thread)
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0) return

    if (event.shiftKey) {
      event.preventDefault()
      onExtend()
      return
    }

    if (!event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      onSelect()
      onNavigate?.()
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault()
      event.stopPropagation()
      onExtend()
    }
  }

  const link = (
    <Link
      ref={linkRef}
      to={`/s/${spaceID}/t/${thread.id}`}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      data-sidebar-thread-id={thread.id}
      aria-keyshortcuts="Shift+Enter"
      className={cn(
        'flex items-start gap-2.5 rounded-md px-2.5 py-2 transition-colors group-hover/thread:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:gap-2 md:px-2 md:py-1.5',
        selected && 'bg-sidebar-accent',
        bulkSelected &&
          'bg-primary/10 ring-1 ring-inset ring-primary/40 group-hover/thread:bg-primary/15'
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-sm font-medium md:text-xs',
              supportsHover && 'group-hover/thread:pr-6 group-has-focus-visible/thread:pr-6'
            )}
          >
            {thread.title || 'Untitled thread'}
          </span>
          <ThreadStatusIcon
            status={status}
            unread={unread}
            size="sm"
            subagentsRunning={subagentsRunning}
          />
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground md:text-[10px]">
          <span
            role="img"
            aria-label={`${mode.label} mode`}
            title={`${mode.label} mode`}
            className="inline-flex shrink-0"
          >
            <ThreadModeIcon kind={mode.kind} className="size-3 md:size-2.5" />
          </span>
          {projectLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span className="min-w-0 truncate">{projectLabel}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span className="shrink-0">{formatCompactAge(thread.time.updated)}</span>
          {saved && (
            <>
              <span aria-hidden="true">·</span>
              <span className="shrink-0" title="Saved on this hub">
                Saved
              </span>
            </>
          )}
        </span>
      </span>
      {bulkSelected && <span className="sr-only">Selected</span>}
    </Link>
  )

  // The archive button sits beside the link, not in it: a button inside an anchor
  // is invalid, and its clicks would open the thread.
  const row = (
    <div className="group/thread relative" onContextMenu={onContextTarget}>
      {link}
      {supportsHover && <SidebarThreadArchiveButton thread={thread} />}
    </div>
  )

  const contextMenu = (child: ReactElement) =>
    isDesktop ? (
      <SidebarThreadContextMenu
        thread={thread}
        targets={contextThreads}
        canMarkUnread={canMarkUnread && contextThreads.length === 1}
        onRequestAction={onRequestAction}
        onRequestDelete={onRequestDelete}
      >
        {child}
      </SidebarThreadContextMenu>
    ) : (
      child
    )

  if (!supportsHover) return contextMenu(row)

  return (
    <HoverCard openDelay={350} closeDelay={80}>
      {contextMenu(<HoverCardTrigger asChild>{row}</HoverCardTrigger>)}
      <SidebarThreadCard
        thread={thread}
        harness={harness}
        projectName={projectName}
        status={status}
        unread={unread}
        subagentsRunning={subagentsRunning}
      />
    </HoverCard>
  )
}

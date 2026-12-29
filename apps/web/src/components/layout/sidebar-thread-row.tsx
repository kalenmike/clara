import type { KeyboardEvent, MouseEvent, ReactElement, Ref } from 'react'
import { Link } from 'react-router'
import { ArchiveIcon } from '@phosphor-icons/react'
import type { ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { PopoverTrigger } from '@clara/ui/components/popover'
import { Text } from '@clara/ui/components/typography'
import { SidebarThreadArchiveButton } from '@/components/layout/sidebar-thread-archive-button'
import type { SidebarThreadHarness } from '@/components/layout/sidebar-thread-card'
import { SidebarThreadContextMenu } from '@/components/layout/sidebar-thread-context-menu'
import { SidebarThreadInfo } from '@/components/layout/sidebar-thread-info'
import { SidebarThreadSwipe } from '@/components/layout/sidebar-thread-swipe'
import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import type { ThreadBatchAction, ThreadMenuTarget } from '@/features/threads/thread-menu'
import type { ThreadStatusKind } from '@/features/threads/thread-status'
import { useToggleThreadArchive } from '@/features/threads/use-toggle-thread-archive'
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
  contextTargets,
  onRequestAction,
  onRequestDelete,
  onNavigate,
  linkRef,
  harness,
  projectName,
  projectLabel,
  supportsHover,
  dimmed = false,
  docked,
  swipeOpen,
  onSwipeOpenChange,
  infoOpen,
  onInfoOpenChange,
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
  contextTargets: readonly ThreadMenuTarget[]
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
  dimmed?: boolean
  /** True when the sidebar is docked at the desktop breakpoint. */
  docked: boolean
  swipeOpen: boolean
  onSwipeOpenChange: (open: boolean) => void
  infoOpen: boolean
  onInfoOpenChange: (open: boolean) => void
}) {
  const archive = useToggleThreadArchive(thread)
  const saved = thread.saved === true
  const dimClass = dimmed
    ? cn(
        'opacity-55 transition-opacity group-hover/thread:opacity-100 group-has-focus-visible/thread:opacity-100',
        (selected || bulkSelected) && 'opacity-100'
      )
    : undefined
  const title = thread.title || 'Untitled thread'
  const archiveLabel = archive.archived ? 'Reopen' : 'Archive'
  const archiveAriaLabel = `${archive.archived ? 'Reopen' : 'Archive'} thread: ${title}`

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

  const handleSwipeAction = () => {
    onSwipeOpenChange(false)
    onInfoOpenChange(false)
    archive.toggle()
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
        'flex items-start gap-2.5 rounded-md py-2 pr-11 pl-2.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:gap-2 md:py-1.5 md:pr-7 md:pl-2',
        !selected && !bulkSelected && 'group-hover/thread:state-hover',
        selected && 'state-selected',
        bulkSelected && 'state-selected bg-primary/10 ring-1 ring-inset ring-primary/40'
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <Text
            as="span"
            size="sm"
            weight="medium"
            className={cn(
              'min-w-0 flex-1 truncate md:text-xs',
              supportsHover && 'group-hover/thread:pr-6 group-has-focus-visible/thread:pr-6',
              dimClass
            )}
          >
            {title}
          </Text>
        </span>
        <Text
          as="span"
          size="xs"
          tone="muted"
          className={cn('mt-0.5 flex min-w-0 items-center gap-1.5 md:text-[10px]', dimClass)}
        >
          {projectLabel && (
            <>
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
        </Text>
      </span>
      {bulkSelected && <span className="sr-only">Selected</span>}
    </Link>
  )

  // The status mark and desktop archive control sit beside the link, never
  // inside it: buttons within an anchor are invalid and would open the thread.
  const row = (
    <div className="group/thread relative" onContextMenu={onContextTarget}>
      {link}
      {supportsHover && <SidebarThreadArchiveButton archive={archive} />}
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Thread details"
          className={cn(
            'absolute top-2 right-1 z-20 inline-flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:top-1 md:right-0.5',
            !supportsHover && "after:absolute after:-inset-3 after:content-['']",
            infoOpen && 'state-selected hover:state-selected text-foreground'
          )}
        >
          <ThreadStatusIcon
            status={status}
            unread={unread}
            size="sm"
            subagentsRunning={subagentsRunning}
          />
        </Button>
      </PopoverTrigger>
    </div>
  )

  const contextMenu = (child: ReactElement) =>
    isDesktop ? (
      <SidebarThreadContextMenu
        thread={thread}
        targets={contextTargets}
        canMarkUnread={canMarkUnread && contextTargets.length === 1}
        onRequestAction={onRequestAction}
        onRequestDelete={onRequestDelete}
      >
        {child}
      </SidebarThreadContextMenu>
    ) : (
      child
    )

  const swipeRow = (
    <SidebarThreadSwipe
      open={swipeOpen}
      onOpenChange={onSwipeOpenChange}
      actionLabel={archiveLabel}
      actionAriaLabel={archiveAriaLabel}
      actionIcon={<ArchiveIcon />}
      actionPending={archive.pending}
      actionDisabled={archive.archiving}
      onAction={handleSwipeAction}
    >
      {contextMenu(row)}
    </SidebarThreadSwipe>
  )

  return (
    <SidebarThreadInfo
      thread={thread}
      harness={harness}
      projectName={projectName}
      status={status}
      unread={unread}
      subagentsRunning={subagentsRunning}
      supportsHover={supportsHover ?? false}
      docked={docked}
      open={infoOpen}
      onOpenChange={onInfoOpenChange}
    >
      {swipeRow}
    </SidebarThreadInfo>
  )
}

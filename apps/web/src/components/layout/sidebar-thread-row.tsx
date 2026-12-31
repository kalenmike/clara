import type { ReactElement, Ref } from 'react'
import { Link } from 'react-router'
import { ArchiveIcon } from '@phosphor-icons/react'
import type { ClaraThread } from '@clara/api-contract'
import { ThreadSidebarRow } from '@clara/ui/blocks/thread-sidebar-row'
import { Button } from '@clara/ui/components/button'
import { HoverCardTrigger } from '@clara/ui/components/hover-card'
import { PopoverTrigger } from '@clara/ui/components/popover'
import type { SidebarThreadHarness } from '@/components/layout/sidebar-thread-card'
import { SidebarThreadContextMenu } from '@/components/layout/sidebar-thread-context-menu'
import { SidebarThreadInfo } from '@/components/layout/sidebar-thread-info'
import { SidebarThreadSwipe } from '@/components/layout/sidebar-thread-swipe'
import type { ThreadBatchAction, ThreadMenuTarget } from '@/features/threads/thread-menu'
import type { ThreadStatusKind } from '@/features/threads/thread-status'
import { isLocalDraftID } from '@/features/threads/local-drafts'
import { useToggleThreadArchive } from '@/features/threads/use-toggle-thread-archive'
import { formatCompactAge } from '@/lib/format'
import { isDesktop } from '@/lib/runtime'

export function SidebarThreadRow({
  thread,
  spaceID,
  selected,
  bulkSelected,
  status,
  waiting,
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
  waiting?: boolean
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
  const localDraft = isLocalDraftID(thread.id)
  const saved = thread.saved === true
  const title = thread.title || 'Untitled thread'
  const archiveLabel = archive.archived ? 'Reopen' : 'Archive'
  const archiveAriaLabel = `${archive.archived ? 'Reopen' : 'Archive'} thread: ${title}`

  const handleSwipeAction = () => {
    if (localDraft) return
    onSwipeOpenChange(false)
    onInfoOpenChange(false)
    archive.toggle()
  }

  const row = (
    <ThreadSidebarRow
      title={title}
      projectLabel={projectLabel}
      age={formatCompactAge(thread.time.updated)}
      saved={saved}
      status={status}
      unread={unread}
      waiting={waiting}
      selected={selected}
      bulkSelected={bulkSelected}
      dimmed={dimmed}
      supportsHover={supportsHover}
      archived={archive.archived}
      archivePending={archive.pending}
      archiveDisabled={localDraft || archive.archiving}
      onArchive={localDraft ? undefined : archive.toggle}
      detailsOpen={infoOpen}
      onSelect={onSelect}
      onExtend={onExtend}
      onNavigate={onNavigate}
      onContextMenu={onContextTarget}
      renderLink={(link) => (
        <Link
          ref={linkRef}
          to={`/s/${spaceID}/t/${thread.id}`}
          onClick={link.onClick}
          onKeyDown={link.onKeyDown}
          data-sidebar-thread-id={thread.id}
          data-navigation-focus=""
          aria-keyshortcuts={link['aria-keyshortcuts']}
          className={link.className}
        >
          {link.children}
        </Link>
      )}
      renderDetailsTrigger={(trigger) => {
        const button = (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={trigger.ariaLabel}
            className={trigger.className}
          >
            {trigger.children}
          </Button>
        )
        return (
          <PopoverTrigger asChild>
            {supportsHover ? <HoverCardTrigger asChild>{button}</HoverCardTrigger> : button}
          </PopoverTrigger>
        )
      }}
    />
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
      actionDisabled={localDraft || archive.archiving}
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
      waiting={waiting}
      supportsHover={supportsHover ?? false}
      docked={docked}
      open={infoOpen}
      onOpenChange={onInfoOpenChange}
    >
      {swipeRow}
    </SidebarThreadInfo>
  )
}

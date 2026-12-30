import type { KeyboardEvent, MouseEvent, ReactElement, ReactNode } from 'react'
import { ArchiveIcon, SpinnerIcon } from '@phosphor-icons/react'
import { Button } from '../components/button'
import { Text } from '../components/typography'
import { cn } from '../lib/utils'
import { ThreadStatusIcon, type ThreadStatusKind } from '../lib/thread-status'

export type ThreadSidebarRowLinkProps = {
  className: string
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void
  onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => void
  'aria-keyshortcuts': 'Shift+Enter'
  children: ReactNode
}

export type ThreadSidebarRowDetailsTriggerProps = {
  className: string
  ariaLabel: string
  expanded: boolean
  children: ReactNode
}

export type ThreadSidebarRowProps = {
  title: string
  /** The project name in the row, set only when the space has several projects. */
  projectLabel?: string
  /** Compact age such as `2m` or `3h`. */
  age: string
  saved?: boolean
  status: ThreadStatusKind
  unread?: boolean
  subagentsRunning?: boolean
  selected?: boolean
  bulkSelected?: boolean
  dimmed?: boolean
  /** True on hover-capable pointers: reveals the quick archive control. */
  supportsHover?: boolean
  /** Archived rows offer Reopen instead of Archive. */
  archived?: boolean
  archivePending?: boolean
  archiveDisabled?: boolean
  onArchive?: () => void
  /** Open state of the details surface, for the trigger's selected styling. */
  detailsOpen?: boolean
  onSelect?: () => void
  onExtend?: () => void
  onNavigate?: () => void
  /** The row's right-click target, if the surface offers a context menu. */
  onContextMenu?: () => void
  /** Render the navigable link; surfaces supply their own router anchor. */
  renderLink: (props: ThreadSidebarRowLinkProps) => ReactElement
  /** Render the details trigger so a surface can attach its own popover. */
  renderDetailsTrigger?: (props: ThreadSidebarRowDetailsTriggerProps) => ReactElement
}

function SidebarRowLinkContent({
  title,
  projectLabel,
  age,
  saved,
  supportsHover,
  bulkSelected,
  dimClass,
}: {
  title: string
  projectLabel?: string
  age: string
  saved: boolean
  supportsHover: boolean
  bulkSelected: boolean
  dimClass?: string
}) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <Text
            as="span"
            variant="caption"
            weight="medium"
            className={cn(
              'min-w-0 flex-1 truncate',
              supportsHover && 'group-hover/thread:pr-6 group-has-focus-visible/thread:pr-6',
              dimClass
            )}
          >
            {title}
          </Text>
        </span>
        <Text
          as="span"
          variant="caption"
          tone="muted"
          className={cn('mt-0.5 flex min-w-0 items-center gap-1.5', dimClass)}
        >
          {projectLabel && (
            <>
              <span className="min-w-0 truncate">{projectLabel}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span className="shrink-0">{age}</span>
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
    </>
  )
}

function QuickArchiveButton({
  archived,
  pending,
  disabled,
  onArchive,
}: {
  archived: boolean
  pending: boolean
  disabled: boolean
  onArchive: () => void
}) {
  const label = archived ? 'Reopen thread' : 'Archive thread'

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn(
        'absolute top-2 right-6.5 size-5 rounded-control text-muted-foreground opacity-0 group-hover/thread:opacity-100 group-has-focus-visible/thread:opacity-100 hover:text-foreground md:top-1 md:right-6 [&_svg]:size-3.5',
        pending && 'opacity-100'
      )}
      aria-label={label}
      title={label}
      disabled={pending || disabled}
      onClick={onArchive}
    >
      {pending ? <SpinnerIcon className="animate-spin" /> : <ArchiveIcon />}
    </Button>
  )
}

function ThreadDetailsTrigger({
  detailsOpen,
  supportsHover,
  status,
  unread,
  subagentsRunning,
  renderDetailsTrigger,
}: {
  detailsOpen: boolean
  supportsHover: boolean
  status: ThreadStatusKind
  unread: boolean
  subagentsRunning: boolean
  renderDetailsTrigger?: (props: ThreadSidebarRowDetailsTriggerProps) => ReactElement
}) {
  const statusIcon = (
    <ThreadStatusIcon
      status={status}
      unread={unread}
      size="sm"
      subagentsRunning={subagentsRunning}
    />
  )
  const className = cn(
    'absolute top-2 right-1 z-20 inline-flex size-5 items-center justify-center rounded-control text-muted-foreground transition-colors hover:state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:top-1 md:right-0.5',
    !supportsHover && "after:absolute after:-inset-3 after:content-['']",
    detailsOpen && 'state-selected hover:state-selected text-foreground'
  )

  if (renderDetailsTrigger) {
    return renderDetailsTrigger({
      className,
      ariaLabel: 'Thread details',
      expanded: detailsOpen,
      children: statusIcon,
    })
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label="Thread details"
      aria-expanded={detailsOpen}
      className={className}
    >
      {statusIcon}
    </Button>
  )
}

function createLinkHandlers({
  onSelect,
  onExtend,
  onNavigate,
}: {
  onSelect?: () => void
  onExtend?: () => void
  onNavigate?: () => void
}) {
  return {
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0) return

      if (event.shiftKey) {
        event.preventDefault()
        onExtend?.()
        return
      }

      if (!event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        onSelect?.()
        onNavigate?.()
      }
    },
    onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => {
      if (event.key === 'Enter' && event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        onExtend?.()
      }
    },
  }
}

/**
 * A sidebar thread row with its compact metadata, status mark, and quick
 * archive control. Navigation, the details popover, context menus, and swipe
 * gestures stay in the host surface through props.
 */
export function ThreadSidebarRow({
  title,
  projectLabel,
  age,
  saved = false,
  status,
  unread = false,
  subagentsRunning = false,
  selected = false,
  bulkSelected = false,
  dimmed = false,
  supportsHover = false,
  archived = false,
  archivePending = false,
  archiveDisabled = false,
  onArchive,
  detailsOpen = false,
  onSelect,
  onExtend,
  onNavigate,
  onContextMenu,
  renderLink,
  renderDetailsTrigger,
}: ThreadSidebarRowProps) {
  const dimClass = dimmed
    ? cn(
        'opacity-55 transition-opacity group-hover/thread:opacity-100 group-has-focus-visible/thread:opacity-100',
        (selected || bulkSelected) && 'opacity-100'
      )
    : undefined

  const handlers = createLinkHandlers({ onSelect, onExtend, onNavigate })
  const link = renderLink({
    className: cn(
      'flex items-start gap-2.5 rounded-control py-2 pr-11 pl-2.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:gap-2 md:py-1.5 md:pr-7 md:pl-2',
      !selected && !bulkSelected && 'group-hover/thread:state-hover',
      selected && 'state-selected',
      bulkSelected && 'state-selected bg-primary/10 ring-1 ring-inset ring-primary/40'
    ),
    onClick: handlers.onClick,
    onKeyDown: handlers.onKeyDown,
    'aria-keyshortcuts': 'Shift+Enter',
    children: (
      <SidebarRowLinkContent
        title={title}
        projectLabel={projectLabel}
        age={age}
        saved={saved}
        supportsHover={supportsHover}
        bulkSelected={bulkSelected}
        dimClass={dimClass}
      />
    ),
  })

  // The status mark and desktop archive control sit beside the link, never
  // inside it: buttons within an anchor are invalid and would open the thread.
  return (
    <div className="group/thread relative" onContextMenu={onContextMenu}>
      {link}
      {supportsHover && onArchive && (
        <QuickArchiveButton
          archived={archived}
          pending={archivePending}
          disabled={archiveDisabled}
          onArchive={onArchive}
        />
      )}
      <ThreadDetailsTrigger
        detailsOpen={detailsOpen}
        supportsHover={supportsHover}
        status={status}
        unread={unread}
        subagentsRunning={subagentsRunning}
        renderDetailsTrigger={renderDetailsTrigger}
      />
    </div>
  )
}

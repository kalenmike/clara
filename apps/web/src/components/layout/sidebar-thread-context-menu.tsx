import { Fragment, type ReactNode } from 'react'
import type { ClaraThread } from '@clara/api-contract'

import { toast } from '@clara/ui/components/sonner'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@clara/ui/components/context-menu'
import {
  threadBatchMenuEntries,
  threadMenuEntries,
  type ThreadBatchAction,
  type ThreadMenuAction,
  type ThreadMenuTarget,
} from '@/features/threads/thread-menu'
import { useMarkThreadUnread } from '@/features/threads/use-threads'
import { useToggleThreadArchive } from '@/features/threads/use-toggle-thread-archive'
import { useToggleThreadSnooze } from '@/features/threads/use-toggle-thread-snooze'
import {
  ArchiveIcon,
  EnvelopeIcon,
  TrashIcon,
  AlarmIcon,
  BellSlashIcon,
} from '@phosphor-icons/react'

function menuIcon(action: ThreadMenuAction) {
  switch (action) {
    case 'mark-unread':
      return <EnvelopeIcon />
    case 'snooze':
      return <AlarmIcon />
    case 'unsnooze':
      return <BellSlashIcon />
    case 'archive':
      return <ArchiveIcon />
    case 'reopen':
      return <ArchiveIcon />
    case 'delete':
      return <TrashIcon />
  }
}

/**
 * Clara's own right-click menu for a sidebar thread. The desktop webview would
 * otherwise show its link menu (Open Link, Download Linked File, …).
 */
export function SidebarThreadContextMenu({
  thread,
  targets,
  canMarkUnread = false,
  onRequestAction,
  onRequestDelete,
  children,
}: {
  thread: ClaraThread
  targets: readonly ThreadMenuTarget[]
  canMarkUnread?: boolean
  onRequestAction: (action: ThreadBatchAction, threads: readonly ClaraThread[]) => void
  onRequestDelete: (thread: ClaraThread) => void
  children: ReactNode
}) {
  const markUnread = useMarkThreadUnread()
  const { toggle: toggleSnooze } = useToggleThreadSnooze(thread)
  const { archiving, toggle: toggleArchive } = useToggleThreadArchive(thread)
  const batch = targets.length > 1

  const run = (action: ThreadMenuAction) => {
    if (batch) {
      if (action === 'snooze' || action === 'archive' || action === 'delete') {
        onRequestAction(
          action,
          targets.map((target) => target.thread)
        )
      }
      return
    }

    switch (action) {
      case 'mark-unread':
        markUnread.mutate(thread, {
          onSuccess: () => toast.success('Thread marked unread'),
          onError: () => toast.error('Could not mark the thread unread'),
        })
        return
      case 'snooze':
      case 'unsnooze':
        toggleSnooze()
        return
      case 'archive':
      case 'reopen':
        toggleArchive()
        return
      case 'delete':
        onRequestDelete(thread)
    }
  }

  const entries = batch
    ? threadBatchMenuEntries(targets.map((target) => target.state ?? {}))
    : threadMenuEntries(thread, {
        canMarkUnread,
        ...targets.find((target) => target.thread.id === thread.id)?.state,
      })

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        {entries.map((entry, index) => (
          <Fragment key={entry.action}>
            {entry.destructive && index > 0 && <ContextMenuSeparator />}
            <ContextMenuItem
              variant={entry.destructive ? 'destructive' : 'default'}
              disabled={entry.action === 'reopen' && archiving}
              onSelect={() => run(entry.action)}
            >
              {menuIcon(entry.action)}
              {entry.label}
            </ContextMenuItem>
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  )
}

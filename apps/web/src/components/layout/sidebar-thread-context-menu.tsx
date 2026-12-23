import { Fragment, type ReactNode } from 'react'
import type { ClaraThread } from '@clara/api-contract'

import { toast } from 'sonner'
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
} from '@/features/threads/thread-menu'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { usePendingArchives } from '@/features/threads/pending-archive'
import {
  useArchiveThread,
  useMarkThreadUnread,
  useReopenThread,
  useSnoozeThread,
} from '@/features/threads/use-threads'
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
  targets: readonly ClaraThread[]
  canMarkUnread?: boolean
  onRequestAction: (action: ThreadBatchAction, threads: readonly ClaraThread[]) => void
  onRequestDelete: (thread: ClaraThread) => void
  children: ReactNode
}) {
  const markUnread = useMarkThreadUnread()
  const snooze = useSnoozeThread()
  const archive = useArchiveThread(thread.id)
  const reopen = useReopenThread()
  const archiving = usePendingArchives().has(thread.id)
  const snoozed = isSnoozedThread(thread)
  const batch = targets.length > 1

  const run = (action: ThreadMenuAction) => {
    if (batch) {
      if (action === 'snooze' || action === 'archive' || action === 'delete') {
        onRequestAction(action, targets)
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
        snooze.mutate(
          { thread, snoozed: action === 'snooze' },
          {
            onSuccess: () => toast.success(snoozed ? 'Thread unsnoozed' : 'Thread snoozed'),
            onError: () =>
              toast.error(
                snoozed ? 'Could not unsnooze the thread' : 'Could not snooze the thread'
              ),
          }
        )
        return
      case 'archive':
        archive.mutate(true, {
          onSuccess: () => toast.success('Thread archived'),
          onError: () => toast.error('Could not archive the thread'),
        })
        return
      case 'reopen':
        reopen.mutate(
          { thread },
          {
            onSuccess: () => toast.success('Thread reopened'),
            onError: () => toast.error('Could not reopen the thread'),
          }
        )
        return
      case 'delete':
        onRequestDelete(thread)
    }
  }

  const entries = batch
    ? threadBatchMenuEntries(targets.length)
    : threadMenuEntries(thread, { canMarkUnread })

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        {entries.map((entry) => (
          <Fragment key={entry.action}>
            {entry.destructive && <ContextMenuSeparator />}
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

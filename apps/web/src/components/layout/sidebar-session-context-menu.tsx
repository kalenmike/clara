import { Fragment, type ReactNode } from 'react'
import type { ClaraSession } from '@clara/api-contract'
import { AlarmClock, AlarmClockOff, Archive, ArchiveRestore, Mail, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@clara/ui/components/context-menu'
import {
  sessionBatchMenuEntries,
  sessionMenuEntries,
  type SessionBatchAction,
  type SessionMenuAction,
} from '@/features/sessions/session-menu'
import { isSnoozedSession } from '@/features/sessions/session-snooze'
import {
  useArchiveSession,
  useMarkSessionUnread,
  useReopenSession,
  useSnoozeSession,
} from '@/features/sessions/use-sessions'
import { useSessionWording } from '@/features/sessions/use-wording'

function menuIcon(action: SessionMenuAction) {
  switch (action) {
    case 'mark-unread':
      return <Mail />
    case 'snooze':
      return <AlarmClock />
    case 'unsnooze':
      return <AlarmClockOff />
    case 'archive':
      return <Archive />
    case 'reopen':
      return <ArchiveRestore />
    case 'delete':
      return <Trash2 />
  }
}

/**
 * Clara's own right-click menu for a sidebar session. The desktop webview would
 * otherwise show its link menu (Open Link, Download Linked File, …).
 */
export function SidebarSessionContextMenu({
  session,
  targets,
  canMarkUnread = false,
  onRequestAction,
  onRequestDelete,
  children,
}: {
  session: ClaraSession
  targets: readonly ClaraSession[]
  canMarkUnread?: boolean
  onRequestAction: (action: SessionBatchAction, sessions: readonly ClaraSession[]) => void
  onRequestDelete: (session: ClaraSession) => void
  children: ReactNode
}) {
  const { singular, lowerSingular, lowerPlural } = useSessionWording()
  const markUnread = useMarkSessionUnread()
  const snooze = useSnoozeSession()
  const archive = useArchiveSession(session.id)
  const reopen = useReopenSession()
  const snoozed = isSnoozedSession(session)
  const batch = targets.length > 1

  const run = (action: SessionMenuAction) => {
    if (batch) {
      if (action === 'snooze' || action === 'archive' || action === 'delete') {
        onRequestAction(action, targets)
      }
      return
    }

    switch (action) {
      case 'mark-unread':
        markUnread.mutate(session, {
          onSuccess: () => toast.success(`${singular} marked unread`),
          onError: () => toast.error(`Could not mark the ${lowerSingular} unread`),
        })
        return
      case 'snooze':
      case 'unsnooze':
        snooze.mutate(
          { session, snoozed: action === 'snooze' },
          {
            onSuccess: () =>
              toast.success(snoozed ? `${singular} unsnoozed` : `${singular} snoozed`),
            onError: () =>
              toast.error(
                snoozed
                  ? `Could not unsnooze the ${lowerSingular}`
                  : `Could not snooze the ${lowerSingular}`
              ),
          }
        )
        return
      case 'archive':
        archive.mutate(true, {
          onSuccess: () => toast.success(`${singular} archived`),
          onError: () => toast.error(`Could not archive the ${lowerSingular}`),
        })
        return
      case 'reopen':
        reopen.mutate(
          { session },
          {
            onSuccess: () => toast.success(`${singular} reopened`),
            onError: () => toast.error(`Could not reopen the ${lowerSingular}`),
          }
        )
        return
      case 'delete':
        onRequestDelete(session)
    }
  }

  const entries = batch
    ? sessionBatchMenuEntries(targets.length, { lowerSingular, lowerPlural })
    : sessionMenuEntries(session, { lowerSingular }, { canMarkUnread })

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        {entries.map((entry) => (
          <Fragment key={entry.action}>
            {entry.destructive && <ContextMenuSeparator />}
            <ContextMenuItem
              variant={entry.destructive ? 'destructive' : 'default'}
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

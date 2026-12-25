import { threadActionPendingLabel, type ThreadAction } from './thread-action'

export type ThreadActionDialogCopy = {
  title: string
  description: string
  confirmLabel: string
  pendingLabel: string
  destructive: boolean
}

/** Title, explanation, and button labels for a batch action confirmation. */
export function threadActionDialogCopy(
  action: ThreadAction,
  count: number
): ThreadActionDialogCopy {
  const noun = count === 1 ? 'thread' : 'threads'
  const pendingLabel = threadActionPendingLabel(action)

  switch (action) {
    case 'snooze':
      return {
        title: count === 1 ? `Snooze this thread?` : `Snooze ${count} ${noun}?`,
        description:
          count === 1
            ? `This moves the thread to Snoozed until the snooze time ends, or you reply or reopen it.`
            : `This moves ${count} ${noun} to Snoozed until the snooze time ends, or you reply or reopen them.`,
        confirmLabel: count === 1 ? `Snooze ${noun}` : `Snooze ${count} ${noun}`,
        pendingLabel,
        destructive: false,
      }
    case 'archive':
      return {
        title: count === 1 ? `Archive this thread?` : `Archive ${count} ${noun}?`,
        description:
          count === 1
            ? `This moves the thread out of the active list and into Archived. You can reopen it later.`
            : `This moves ${count} ${noun} out of the active list and into Archived. You can reopen them later.`,
        confirmLabel: count === 1 ? `Archive ${noun}` : `Archive ${count} ${noun}`,
        pendingLabel,
        destructive: false,
      }
    case 'delete':
      return {
        title: count === 1 ? `Delete this thread?` : `Delete ${count} ${noun}?`,
        description:
          count === 1
            ? `This permanently removes this thread and all of its messages from the server. This action cannot be undone.`
            : `This permanently removes ${count} ${noun} and all of their messages from the server. This action cannot be undone.`,
        confirmLabel: count === 1 ? `Delete ${noun}` : `Delete ${count} ${noun}`,
        pendingLabel,
        destructive: true,
      }
  }
}

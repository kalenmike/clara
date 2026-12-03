import type { QueryClient } from '@tanstack/react-query'
import { chatStore, queryKeys, type ClaraEvent } from '@clara/sdk'

const MESSAGE_EVENTS = new Set([
  'session.synthetic',
  'session.skill.activated',
  'session.shell.started',
  'session.shell.ended',
  'session.compaction.started',
  'session.compaction.ended',
  'session.compaction.failed',
  'session.retry.scheduled',
  'session.revert.staged',
  'session.revert.cleared',
  'session.revert.committed',
])

/**
 * Apply the durable part of one live event to the query cache. Message deltas
 * are already in `chatStore`; this map only refreshes state that the server
 * persists, and batches bursts behind one debounced invalidation.
 */
export function invalidateForEvent(
  event: ClaraEvent,
  queryClient: QueryClient,
  invalidateSoon: (key: string, queryKey: readonly unknown[]) => void
): void {
  const data = 'data' in event ? (event.data as { sessionID?: string }) : undefined
  const sessionID = data?.sessionID

  switch (event.type) {
    case 'project.updated':
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedProjects })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedSessionsRoot })
      return

    case 'session.created':
    case 'session.deleted':
    case 'session.renamed':
    case 'session.archived':
    case 'session.unarchived':
    case 'session.forked':
    case 'session.moved':
      if (event.type === 'session.deleted' && sessionID) chatStore.forget(sessionID)
      void queryClient.invalidateQueries({ queryKey: ['sessions'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedSessionsRoot })
      if (event.type === 'session.created' || event.type === 'session.deleted') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects })
        void queryClient.invalidateQueries({ queryKey: ['project-presence'] })
        void queryClient.invalidateQueries({ queryKey: ['project-stats'] })
      } else if (
        event.type === 'session.archived' ||
        event.type === 'session.unarchived' ||
        event.type === 'session.forked'
      ) {
        void queryClient.invalidateQueries({ queryKey: ['project-stats'] })
      }
      if (sessionID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
        if (event.type === 'session.forked') {
          invalidateSoon(`messages:${sessionID}`, queryKeys.messages(sessionID))
        }
      }
      invalidateSoon('activity', queryKeys.activitySessions)
      return

    case 'session.metadata.updated':
      void queryClient.invalidateQueries({ queryKey: ['sessions'] })
      if (sessionID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
      }
      invalidateSoon('activity', queryKeys.activitySessions)
      return

    case 'session.viewed':
      void queryClient.invalidateQueries({ queryKey: ['sessions'] })
      if (sessionID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
      }
      return

    case 'session.idle':
    case 'session.execution.succeeded':
    case 'session.execution.failed':
    case 'session.execution.interrupted':
      // Invalidating `sessions` also refreshes the active-session map.
      void queryClient.invalidateQueries({ queryKey: ['sessions'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.permissions })
      invalidateSoon('vcs', ['vcs'])
      // One `git log` per finished turn, when commits are most likely.
      invalidateSoon('git-commits', ['git', 'commits'])
      if (sessionID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
        invalidateSoon(`messages:${sessionID}`, queryKeys.messages(sessionID))
        invalidateSoon(`inbox:${sessionID}`, queryKeys.sessionInbox(sessionID))
        invalidateSoon(`mailbox:${sessionID}`, queryKeys.sessionMailbox(sessionID))
      }
      invalidateSoon('activity', queryKeys.activitySessions)
      return

    case 'session.compaction.started':
    case 'session.compaction.ended':
    case 'session.compaction.failed':
      // These can replace or remove messages, so cached older pages are stale.
      if (sessionID) {
        chatStore.resetHistory(sessionID)
        void queryClient.resetQueries({ queryKey: queryKeys.messages(sessionID) })
      }
      return

    case 'session.revert.staged':
    case 'session.revert.committed':
      // A rollback hides the boundary message and everything after it. Trim the
      // live transcript now, then refetch the head so the server agrees.
      if (sessionID) {
        chatStore.applyRevert(
          sessionID,
          event.type === 'session.revert.staged' ? event.data.revert.messageID : event.data.to
        )
        chatStore.resetHistory(sessionID)
        void queryClient.resetQueries({ queryKey: queryKeys.messages(sessionID) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
        void queryClient.invalidateQueries({ queryKey: ['sessions'] })
        invalidateSoon('vcs', ['vcs'])
        invalidateSoon('git-commits', ['git', 'commits'])
      }
      return

    case 'session.revert.cleared':
      // The transcript comes back, so drop the trimmed rows and refetch it.
      if (sessionID) {
        chatStore.resetHistory(sessionID)
        void queryClient.resetQueries({ queryKey: queryKeys.messages(sessionID) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
        void queryClient.invalidateQueries({ queryKey: ['sessions'] })
      }
      return

    case 'session.status':
      // Reconcile the run state before another poll can apply a stale map.
      void queryClient.invalidateQueries({ queryKey: queryKeys.activeSessions })
      return

    case 'session.execution.started':
      void queryClient.invalidateQueries({ queryKey: queryKeys.activeSessions })
      invalidateSoon('activity', queryKeys.activitySessions)
      if (sessionID) {
        invalidateSoon(`mailbox:${sessionID}`, queryKeys.sessionMailbox(sessionID))
      }
      return

    case 'session.inbox.delivered':
      if (sessionID) {
        invalidateSoon(`inbox:${sessionID}`, queryKeys.sessionInbox(sessionID))
        invalidateSoon(`messages:${sessionID}`, queryKeys.messages(sessionID))
        invalidateSoon(`mailbox:${sessionID}`, queryKeys.sessionMailbox(sessionID))
      }
      return

    case 'session.inbox.enqueued':
    case 'session.inbox.cancelled':
    case 'session.inbox.delivery.changed':
      if (sessionID) {
        invalidateSoon(`inbox:${sessionID}`, queryKeys.sessionInbox(sessionID))
        invalidateSoon(`mailbox:${sessionID}`, queryKeys.sessionMailbox(sessionID))
      }
      return

    case 'session.step.started':
      if (sessionID) {
        invalidateSoon(`mailbox:${sessionID}`, queryKeys.sessionMailbox(sessionID))
      }
      return

    case 'session.agent.selected':
    case 'session.model.selected':
      if (sessionID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
        void queryClient.invalidateQueries({ queryKey: ['sessions'] })
      }
      return

    case 'permission.asked':
    case 'permission.replied':
      void queryClient.invalidateQueries({ queryKey: queryKeys.permissions })
      return

    case 'vcs.branch.updated':
      void queryClient.invalidateQueries({ queryKey: ['vcs'] })
      // A commit moves HEAD; refresh the log once, not on every file write.
      invalidateSoon('git-commits', ['git', 'commits'])
      return

    case 'worktree.updated':
    case 'worktree.resolved':
      void queryClient.invalidateQueries({ queryKey: ['git', 'worktrees'] })
      return

    case 'filesystem.changed':
      invalidateSoon('vcs', ['vcs'])
      return

    case 'form.created': {
      const { sessionID } = event.data.form
      void queryClient.invalidateQueries({ queryKey: queryKeys.forms(sessionID) })
      invalidateSoon(`mailbox:${sessionID}`, queryKeys.sessionMailbox(sessionID))
      return
    }

    case 'form.replied':
    case 'form.cancelled': {
      const { sessionID } = event.data
      void queryClient.invalidateQueries({ queryKey: queryKeys.forms(sessionID) })
      invalidateSoon(`mailbox:${sessionID}`, queryKeys.sessionMailbox(sessionID))
      return
    }

    default:
      if (sessionID && MESSAGE_EVENTS.has(event.type)) {
        invalidateSoon(`messages:${sessionID}`, queryKeys.messages(sessionID))
      }
  }
}

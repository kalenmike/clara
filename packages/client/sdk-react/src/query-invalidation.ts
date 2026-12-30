import type { QueryClient } from '@tanstack/react-query'
import { chatStore, queryKeys, type ClaraEvent } from '@clara/sdk'

const MESSAGE_EVENTS = new Set([
  'thread.synthetic',
  'thread.skill.activated',
  'thread.shell.started',
  'thread.shell.ended',
  'thread.compaction.started',
  'thread.compaction.ended',
  'thread.compaction.failed',
  'thread.retry.scheduled',
  'thread.revert.staged',
  'thread.revert.cleared',
  'thread.revert.committed',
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
  const data = 'data' in event ? (event.data as { threadID?: string }) : undefined
  const threadID = data?.threadID

  switch (event.type) {
    case 'space.updated':
      void queryClient.invalidateQueries({ queryKey: queryKeys.spaces })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedSpaces })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
      return

    case 'thread.created':
    case 'thread.deleted':
    case 'thread.renamed':
    case 'thread.archived':
    case 'thread.unarchived':
    case 'thread.forked':
    case 'thread.moved':
      if (event.type === 'thread.deleted' && threadID) chatStore.forget(threadID)
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
      if (event.type === 'thread.created' || event.type === 'thread.deleted') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.spaces })
        void queryClient.invalidateQueries({ queryKey: ['space-presence'] })
        void queryClient.invalidateQueries({ queryKey: ['space-stats'] })
      } else if (
        event.type === 'thread.archived' ||
        event.type === 'thread.unarchived' ||
        event.type === 'thread.forked'
      ) {
        void queryClient.invalidateQueries({ queryKey: ['space-stats'] })
      }
      if (threadID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
        if (event.type === 'thread.forked') {
          invalidateSoon(`messages:${threadID}`, queryKeys.messages(threadID))
          invalidateSoon(`context:${threadID}`, ['context', threadID])
        }
      }
      invalidateSoon('activity', queryKeys.activityThreads)
      if (event.type === 'thread.deleted') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.waitingThreads })
      }
      return

    case 'thread.metadata.updated':
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      if (threadID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
      }
      invalidateSoon('activity', queryKeys.activityThreads)
      return

    case 'thread.stars.updated':
      if (threadID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.threadStars(threadID) })
      }
      return

    case 'thread.worktree.changed':
      // The thread names a new Git directory, and a removed worktree leaves
      // the old one's reads stale.
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      if (threadID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
      }
      invalidateSoon('vcs', ['vcs'])
      invalidateSoon('git-commits', ['git', 'commits'])
      return

    case 'thread.viewed':
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      if (threadID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
      }
      return

    case 'thread.idle':
    case 'thread.execution.succeeded':
    case 'thread.execution.failed':
    case 'thread.execution.interrupted':
      // Invalidating `threads` also refreshes the active-thread map.
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.permissions })
      invalidateSoon('vcs', ['vcs'])
      // One `git log` per finished turn, when commits are most likely.
      invalidateSoon('git-commits', ['git', 'commits'])
      invalidateSoon('plan-usage', queryKeys.planUsageRoot)
      if (threadID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
        invalidateSoon(`messages:${threadID}`, queryKeys.messages(threadID))
        invalidateSoon(`context:${threadID}`, ['context', threadID])
        invalidateSoon(`artifacts:${threadID}`, queryKeys.artifacts(threadID))
        invalidateSoon(`inbox:${threadID}`, queryKeys.threadInbox(threadID))
        invalidateSoon(`mailbox:${threadID}`, queryKeys.threadMailbox(threadID))
      }
      invalidateSoon('activity', queryKeys.activityThreads)
      invalidateSoon('running-tools', queryKeys.runningToolsRoot)
      return

    case 'thread.compaction.started':
    case 'thread.compaction.ended':
    case 'thread.compaction.failed':
      // These can replace or remove messages, so cached older pages are stale.
      if (threadID) {
        chatStore.resetHistory(threadID)
        void queryClient.resetQueries({ queryKey: queryKeys.messages(threadID) })
      }
      return

    case 'thread.revert.staged':
    case 'thread.revert.committed':
      // A rollback hides the boundary message and everything after it. Trim the
      // live transcript now, then refetch the head so the server agrees.
      if (threadID) {
        chatStore.applyRevert(
          threadID,
          event.type === 'thread.revert.staged' ? event.data.revert.messageID : event.data.to
        )
        chatStore.resetHistory(threadID)
        void queryClient.resetQueries({ queryKey: queryKeys.messages(threadID) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
        void queryClient.invalidateQueries({ queryKey: ['threads'] })
        invalidateSoon('vcs', ['vcs'])
        invalidateSoon('git-commits', ['git', 'commits'])
      }
      return

    case 'thread.revert.cleared':
      // The transcript comes back, so drop the trimmed rows and refetch it.
      if (threadID) {
        chatStore.resetHistory(threadID)
        void queryClient.resetQueries({ queryKey: queryKeys.messages(threadID) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
        void queryClient.invalidateQueries({ queryKey: ['threads'] })
      }
      return

    case 'thread.status':
      // Reconcile the run state before another poll can apply a stale map.
      void queryClient.invalidateQueries({ queryKey: queryKeys.activeThreads })
      return

    case 'thread.tool.input.started':
    case 'thread.tool.input.ended':
    case 'thread.tool.called':
    case 'thread.tool.progress':
    case 'thread.tool.success':
    case 'thread.tool.failed':
    case 'thread.shell.started':
    case 'thread.shell.ended':
    case 'thread.background.started':
    case 'thread.background.updated':
    case 'thread.background.ended':
      invalidateSoon('running-tools', queryKeys.runningToolsRoot)
      if (event.type.startsWith('thread.background.')) {
        invalidateSoon('waiting-threads', queryKeys.waitingThreads)
      }
      if (
        threadID &&
        (event.type === 'thread.tool.success' || event.type === 'thread.shell.ended')
      ) {
        invalidateSoon(`artifacts:${threadID}`, queryKeys.artifacts(threadID))
      }
      return

    case 'thread.execution.started':
      // The inline mailbox summary changes when a run starts.
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.activeThreads })
      invalidateSoon('activity', queryKeys.activityThreads)
      invalidateSoon('running-tools', queryKeys.runningToolsRoot)
      if (threadID) {
        invalidateSoon(`mailbox:${threadID}`, queryKeys.threadMailbox(threadID))
      }
      return

    case 'thread.inbox.delivered':
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      if (threadID) {
        // The harness has the prompt, so stop showing it as pending right away.
        const { inboxID } = event.data
        queryClient.setQueryData<Array<{ id: string }>>(queryKeys.threadInbox(threadID), (inbox) =>
          inbox?.filter((item) => item.id !== inboxID)
        )
        invalidateSoon(`inbox:${threadID}`, queryKeys.threadInbox(threadID))
        invalidateSoon(`messages:${threadID}`, queryKeys.messages(threadID))
        invalidateSoon(`mailbox:${threadID}`, queryKeys.threadMailbox(threadID))
      }
      return

    case 'thread.inbox.enqueued':
    case 'thread.inbox.cancelled':
    case 'thread.inbox.delivery.changed':
      if (threadID) {
        invalidateSoon(`inbox:${threadID}`, queryKeys.threadInbox(threadID))
        invalidateSoon(`mailbox:${threadID}`, queryKeys.threadMailbox(threadID))
      }
      return

    case 'thread.step.started':
      if (threadID) {
        invalidateSoon(`mailbox:${threadID}`, queryKeys.threadMailbox(threadID))
      }
      return

    case 'thread.agent.selected':
    case 'thread.mode.selected':
    case 'thread.model.selected':
      if (threadID) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
        void queryClient.invalidateQueries({ queryKey: ['threads'] })
        void queryClient.invalidateQueries({ queryKey: ['thread-modes', threadID] })
      }
      return

    case 'permission.asked':
    case 'permission.replied':
      void queryClient.invalidateQueries({ queryKey: queryKeys.permissions })
      invalidateSoon('running-tools', queryKeys.runningToolsRoot)
      return

    case 'vcs.branch.updated':
      void queryClient.invalidateQueries({ queryKey: ['vcs'] })
      // A commit moves HEAD; refresh the log once, not on every file write.
      invalidateSoon('git-commits', ['git', 'commits'])
      return

    case 'filesystem.changed':
      invalidateSoon('vcs', ['vcs'])
      return

    case 'form.created': {
      const { threadID } = event.data.form
      void queryClient.invalidateQueries({ queryKey: queryKeys.forms(threadID) })
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      invalidateSoon(`mailbox:${threadID}`, queryKeys.threadMailbox(threadID))
      return
    }

    case 'form.replied':
    case 'form.cancelled': {
      const { threadID } = event.data
      void queryClient.invalidateQueries({ queryKey: queryKeys.forms(threadID) })
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      invalidateSoon(`mailbox:${threadID}`, queryKeys.threadMailbox(threadID))
      return
    }

    default:
      if (threadID && MESSAGE_EVENTS.has(event.type)) {
        invalidateSoon(`messages:${threadID}`, queryKeys.messages(threadID))
      }
  }
}

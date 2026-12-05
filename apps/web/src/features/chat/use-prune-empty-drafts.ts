import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { discardEmptyDraft } from '@/features/threads/empty-draft'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { queryKeys } from '@clara/sdk'
import { readDraft } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'

/** Let a brief settle before the list sweep removes it. */
export const EMPTY_DRAFT_GRACE_MS = 60_000
const PRUNE_DELAY_MS = 1_000
const PRUNE_BATCH_SIZE = 8

/** One attempt per brief per page load, shared by every sidebar instance. */
const inspected = new Set<string>()

export type PruneEmptyDraftStatus = {
  thread: ClaraThread
  signals: ThreadMailboxSignals | undefined
  running: boolean
  hasLocalDraft: boolean
  now: number
}

/**
 * A listed brief is safe to remove when it is untitled, idle, and has no user
 * or assistant message, no pending request, and nothing saved for it locally.
 */
export function shouldPruneEmptyDraft(status: PruneEmptyDraftStatus): boolean {
  const { thread, signals } = status
  if (thread.title?.trim()) return false
  if (isArchivedThread(thread) || isSnoozedThread(thread)) return false
  if (status.running || status.hasLocalDraft) return false
  if (!signals || signals.last !== 'none' || signals.awaitingInput) return false
  return status.now - thread.time.updated >= EMPTY_DRAFT_GRACE_MS
}

/**
 * Sweep old untitled empty briefs from the thread list. It runs only outside
 * the chat view, where the composer window is not mounted, and re-confirms each
 * brief with the harness before deleting it.
 */
export function usePruneEmptyDrafts({
  threads,
  signals,
  running,
  enabled,
}: {
  threads: ClaraThread[]
  signals: ReadonlyMap<string, ThreadMailboxSignals>
  running: Readonly<Record<string, unknown>> | undefined
  enabled: boolean
}) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!enabled || !client) return
    const now = Date.now()
    const candidates = threads
      .filter((thread) =>
        shouldPruneEmptyDraft({
          thread,
          signals: signals.get(thread.id),
          running: Boolean(running?.[thread.id]),
          hasLocalDraft: readDraft(thread.id).trim().length > 0,
          now,
        })
      )
      .filter((thread) => !inspected.has(thread.id))
      .slice(0, PRUNE_BATCH_SIZE)

    if (candidates.length === 0) return

    let cancelled = false
    const timer = window.setTimeout(() => {
      void (async () => {
        let removed = false
        for (const thread of candidates) {
          if (cancelled) return
          if (inspected.has(thread.id)) continue
          inspected.add(thread.id)
          const result = await discardEmptyDraft(client, thread.id, () => {
            return !cancelled && readDraft(thread.id).trim().length === 0
          })
          if (cancelled) return
          if (result === 'failed') {
            // A transport failure is not proof the brief has content. Retry it
            // on a later pass instead of leaving it for a manual delete.
            inspected.delete(thread.id)
            continue
          }
          if (result !== 'deleted') continue
          removed = true
          queryClient.removeQueries({ queryKey: queryKeys.thread(thread.id) })
          queryClient.removeQueries({ queryKey: queryKeys.messages(thread.id) })
          queryClient.removeQueries({ queryKey: queryKeys.threadInbox(thread.id) })
          queryClient.removeQueries({ queryKey: queryKeys.threadMailbox(thread.id) })
        }
        if (removed) void queryClient.invalidateQueries({ queryKey: ['threads'] })
      })()
    }, PRUNE_DELAY_MS)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [client, enabled, queryClient, running, threads, signals])
}

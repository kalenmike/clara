import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { threadModeOf } from '@/features/chat/thread-mode'
import { resolveAttentionKind, type AttentionKind } from '@/features/notifications/attention'
import { isSubagentThread } from '@/features/threads/thread-subagents'
import { isThreadUnread } from '@/features/threads/thread-unread'

/** Rows read so delegated runs cannot crowd primary threads out of a badge. */
export const SPACE_ATTENTION_FETCH_LIMIT = 50

/**
 * Primary threads folded into one inactive space's attention badge. Running
 * delegated children are counted across the whole fetched window instead.
 */
export const SPACE_ATTENTION_PROBE_LIMIT = 12

/**
 * A space badge summarizes primary threads. Delegated sub-agent runs stay in
 * their thread's Sub-agents dock, where the orchestrating agent owns the result,
 * but a running child still lights the space's running mark.
 */
export function filterSpaceAttentionThreads(threads: readonly ClaraThread[]): ClaraThread[] {
  return threads.filter((thread) => !isSubagentThread(thread))
}

/**
 * Count running delegated children across the fetched window. The parent turn
 * can settle while a child still works, so a space with no primary activity
 * would otherwise look quiet even though work is happening in it.
 */
export function countRunningSubagentThreads(
  threads: readonly ClaraThread[],
  running: Readonly<Record<string, unknown>> | undefined
): number {
  if (!running) return 0
  let count = 0
  for (const thread of threads) {
    if (!isSubagentThread(thread) || !running[thread.id]) continue
    count += 1
  }
  return count
}

/** The order a space's badge picks when several threads need something. */
export const ATTENTION_PRIORITY: readonly AttentionKind[] = ['question', 'error', 'plan', 'review']

export type SpaceAttentionSummary = {
  kind: AttentionKind | null
  counts: Record<AttentionKind, number>
  running: number
}

/**
 * Fold one inactive space's recent threads into a single badge. A running
 * thread stays in Outbox unless it is waiting for an answer, and a finished
 * reply only counts while it is still unread, so an already reviewed Inbox does
 * not keep a space lit up.
 */
export function summarizeSpaceAttention(input: {
  threads: readonly ClaraThread[]
  signals: ReadonlyMap<string, ThreadMailboxSignals>
  running: Readonly<Record<string, unknown>> | undefined
  awaitingInput: ReadonlySet<string>
  /** Running children counted outside the primary attention window. */
  runningSubagents: number
}): SpaceAttentionSummary {
  const counts: Record<AttentionKind, number> = {
    error: 0,
    question: 0,
    plan: 0,
    review: 0,
  }
  let running = 0

  for (const thread of input.threads) {
    const isRunning = Boolean(input.running?.[thread.id])
    if (isRunning) running += 1

    const kind = resolveAttentionKind(
      input.signals.get(thread.id),
      threadModeOf(thread).kind,
      input.awaitingInput.has(thread.id)
    )
    if (!kind) continue
    if (isRunning && kind !== 'question') continue
    if (kind === 'review' && !isThreadUnread(thread)) continue
    counts[kind] += 1
  }

  return {
    kind: ATTENTION_PRIORITY.find((kind) => counts[kind] > 0) ?? null,
    counts,
    running: running + input.runningSubagents,
  }
}

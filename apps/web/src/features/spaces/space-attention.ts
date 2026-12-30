import type { ClaraThread, ClaraThreadWaitingOutput } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { threadModeOf } from '@/features/chat/thread-mode'
import { resolveAttentionKind } from '@/features/notifications/attention'
import { resolveThreadStatus, type ThreadStatusKind } from '@/features/threads/thread-status'
import { isSubagentThread } from '@/features/threads/thread-subagents'
import { isThreadUnread } from '@/features/threads/thread-unread'

/** Rows read so delegated runs cannot crowd primary threads out of a mark. */
export const SPACE_ATTENTION_FETCH_LIMIT = 50

/**
 * Primary threads folded into one inactive space's status mark. Running
 * delegated children are read from the whole fetched window instead.
 */
export const SPACE_ATTENTION_PROBE_LIMIT = 12

/**
 * A space mark summarizes primary threads. Delegated sub-agent runs stay in
 * their thread's Sub-agents dock, where the orchestrating agent owns the result,
 * but a running child still marks the space as running.
 */
export function filterSpaceAttentionThreads(threads: readonly ClaraThread[]): ClaraThread[] {
  return threads.filter((thread) => !isSubagentThread(thread))
}

export type SpaceAttentionSummary = {
  /** The state the space's mark shows, or null when it has nothing to report. */
  status: ThreadStatusKind | null
  unread: boolean
  /** A thread behind the mark is still waiting on sub-agents or background work. */
  waiting: boolean
}

type MarkCandidate = { status: ThreadStatusKind; unread?: boolean }

/**
 * The order a space's mark picks when its threads disagree. Unread work comes
 * before running and seen work, so an old failure never hides a new reply.
 */
const MARK_PRIORITY: readonly MarkCandidate[] = [
  { status: 'question' },
  { status: 'error', unread: true },
  { status: 'plan', unread: true },
  { status: 'review', unread: true },
  { status: 'active' },
  { status: 'error', unread: false },
  { status: 'plan', unread: false },
  { status: 'review', unread: false },
]

/**
 * Fold one inactive space's recent threads into the single mark a thread row
 * would show. The parent turn can settle while a child still works, so a
 * running child counts as running even when no primary thread is.
 */
export function summarizeSpaceAttention(input: {
  threads: readonly ClaraThread[]
  signals: ReadonlyMap<string, ThreadMailboxSignals>
  running: Readonly<Record<string, unknown>> | undefined
  waiting: ClaraThreadWaitingOutput | undefined
  awaitingInput: ReadonlySet<string>
  /** Parents of running children, read outside the primary thread window. */
  runningSubagentParents: ReadonlySet<string>
}): SpaceAttentionSummary {
  const marks = input.threads.map((thread) => ({
    status: resolveThreadStatus({
      active: Boolean(input.running?.[thread.id]),
      attention: resolveAttentionKind(
        input.signals.get(thread.id),
        threadModeOf(thread).kind,
        input.awaitingInput.has(thread.id)
      ),
    }),
    unread: isThreadUnread(thread),
    waiting: input.runningSubagentParents.has(thread.id) || Boolean(input.waiting?.[thread.id]),
  }))

  for (const candidate of MARK_PRIORITY) {
    const matches = marks.filter(
      (mark) =>
        mark.status === candidate.status &&
        (candidate.unread === undefined || mark.unread === candidate.unread)
    )
    const childRunning = candidate.status === 'active' && input.runningSubagentParents.size > 0
    if (matches.length === 0 && !childRunning) continue
    return {
      status: candidate.status,
      unread: matches.some((mark) => mark.unread),
      waiting: matches.some((mark) => mark.waiting),
    }
  }

  return { status: null, unread: false, waiting: false }
}

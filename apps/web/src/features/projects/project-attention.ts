import type { ClaraSession } from '@clara/api-contract'
import type { SessionMailboxSignals } from '@clara/shared-types'
import { resolveAttentionKind, type AttentionKind } from '@/features/notifications/attention'
import { isSessionUnread } from '@/features/sessions/session-unread'

/** Sessions read for one inactive project's status badge. */
export const PROJECT_ATTENTION_PROBE_LIMIT = 12

/** The order a project's badge picks when several sessions need something. */
export const ATTENTION_PRIORITY: readonly AttentionKind[] = ['question', 'error', 'plan', 'review']

export type ProjectAttentionSummary = {
  kind: AttentionKind | null
  counts: Record<AttentionKind, number>
  running: number
}

/**
 * Fold one inactive project's recent sessions into a single badge. A running
 * session stays in Outbox unless it is waiting for an answer, and a finished
 * reply only counts while it is still unread, so an already reviewed Inbox does
 * not keep a project lit up.
 */
export function summarizeProjectAttention(input: {
  sessions: readonly ClaraSession[]
  signals: ReadonlyMap<string, SessionMailboxSignals>
  running: Readonly<Record<string, unknown>> | undefined
  awaitingInput: ReadonlySet<string>
}): ProjectAttentionSummary {
  const counts: Record<AttentionKind, number> = {
    error: 0,
    question: 0,
    plan: 0,
    review: 0,
  }
  let running = 0

  for (const session of input.sessions) {
    const isRunning = Boolean(input.running?.[session.id])
    if (isRunning) running += 1

    const kind = resolveAttentionKind(
      input.signals.get(session.id),
      session.agent,
      input.awaitingInput.has(session.id)
    )
    if (!kind) continue
    if (isRunning && kind !== 'question') continue
    if (kind === 'review' && !isSessionUnread(session)) continue
    counts[kind] += 1
  }

  return {
    kind: ATTENTION_PRIORITY.find((kind) => counts[kind] > 0) ?? null,
    counts,
    running,
  }
}

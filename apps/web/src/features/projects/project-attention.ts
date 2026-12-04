import type { ClaraAgent, ClaraSession } from '@clara/api-contract'
import type { SessionMailboxSignals } from '@clara/shared-types'
import { resolveAttentionKind, type AttentionKind } from '@/features/notifications/attention'
import { isSubagentSession } from '@/features/sessions/session-subagents'
import { isSessionUnread } from '@/features/sessions/session-unread'

/** Rows read so delegated runs cannot crowd primary sessions out of a badge. */
export const PROJECT_ATTENTION_FETCH_LIMIT = 50

/**
 * Primary sessions folded into one inactive project's attention badge. Running
 * delegated children are counted across the whole fetched window instead.
 */
export const PROJECT_ATTENTION_PROBE_LIMIT = 12

export type ProjectAgentCatalogs = ReadonlyMap<
  string,
  readonly Pick<ClaraAgent, 'id' | 'mode'>[] | undefined
>

/**
 * A project badge summarizes primary sessions. Delegated sub-agent runs stay in
 * their thread's Sub-agents dock, where the orchestrating agent owns the result,
 * but a running child still lights the project's running mark.
 */
export function filterProjectAttentionSessions(
  sessions: readonly ClaraSession[],
  agentsByHarness: ProjectAgentCatalogs
): ClaraSession[] {
  return sessions.filter((session) => {
    if (!session.parentID || session.fork) return true
    const agents = session.harnessID ? agentsByHarness.get(session.harnessID) : undefined
    // A child run waits for its catalog: delegated runs are the common case,
    // and the badge must not flash one before the agent mode is known.
    if (!agents) return false
    return !isSubagentSession(session, agents)
  })
}

/**
 * Count running delegated children across the fetched window. The parent turn
 * can settle while a child still works, so a project with no primary activity
 * would otherwise look quiet even though work is happening in it.
 */
export function countRunningSubagentSessions(
  sessions: readonly ClaraSession[],
  agentsByHarness: ProjectAgentCatalogs,
  running: Readonly<Record<string, unknown>> | undefined
): number {
  if (!running) return 0
  let count = 0
  for (const session of sessions) {
    if (!session.parentID || session.fork || !running[session.id]) continue
    const agents = session.harnessID ? agentsByHarness.get(session.harnessID) : undefined
    if (isSubagentSession(session, agents)) count += 1
  }
  return count
}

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
  /** Running children counted outside the primary attention window. */
  runningSubagents: number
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
    running: running + input.runningSubagents,
  }
}

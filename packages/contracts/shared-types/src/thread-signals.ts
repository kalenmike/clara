export const ATTENTION_KINDS = ['error', 'question', 'plan', 'review'] as const

/** The four reasons an idle thread needs the person. */
export type AttentionKind = (typeof ATTENTION_KINDS)[number]

export const ATTENTION_LABELS: Record<AttentionKind, string> = {
  error: 'Error',
  question: 'Needs Input',
  plan: 'Ready for Review',
  review: 'Thread Complete',
}

/**
 * Errors and waiting-for-input states ask the person to act, so alerts request
 * a persistent notification. Finished replies remain normal notifications.
 */
export function isPersistentAttention(kind: AttentionKind): boolean {
  return kind === 'error' || kind === 'question'
}

export type ThreadMailboxSignals = {
  last: 'user' | 'assistant' | 'none'
  awaitingInput: boolean
  /** The newest conversational message is a failed assistant turn. */
  lastError: boolean
  /** The newest conversational message is a finished, error-free Plan reply. */
  planReply: boolean
}

export type ThreadMailbox = 'inbox' | 'outbox' | 'draft'

/**
 * Resolve which section a thread belongs to.
 *
 * A thread needs the person (Attention) when the agent is waiting on an approval
 * or a question, or when the thread is idle. Working is only for agent work in
 * progress: while a run is active the thread stays in Working even after the
 * agent has written, so a reply landing mid-run never looks like an unanswered
 * message. An empty thread with no messages stays in Draft.
 */
export function resolveThreadMailbox(
  signals: ThreadMailboxSignals | undefined,
  { running, awaitingInput }: { running: boolean; awaitingInput: boolean }
): ThreadMailbox {
  if (signals?.awaitingInput || awaitingInput) return 'inbox'
  if (running) return 'outbox'
  // A failed lookup keeps the historical Attention fallback.
  const last = signals?.last ?? 'assistant'
  if (last === 'none') return 'draft'
  return 'inbox'
}

/**
 * Resolve why a thread is in Attention. A pending approval or question wins,
 * then a failed reply, then a finished Plan reply, then any other reply that is
 * waiting for the person.
 */
export function resolveAttentionKind(
  signals: ThreadMailboxSignals | undefined,
  threadMode: string | undefined,
  awaitingInput: boolean
): AttentionKind | null {
  if (awaitingInput || signals?.awaitingInput) return 'question'
  if (!signals || signals.last !== 'assistant') return null
  if (signals.lastError) return 'error'
  if (signals.planReply && threadMode === 'plan') return 'plan'
  return 'review'
}

/** A failed turn has no content parts, so it must stay visible even when hidden. */
export function assistantHasFailed(message: { error?: unknown; finish?: string }): boolean {
  return Boolean(message.error) || message.finish === 'error'
}

/** A finished reply that carries no error and stopped on its own terms. */
export function isFinishedPlanReply(message: { finish?: string; error?: unknown }): boolean {
  return message.finish === 'stop' && !message.error
}

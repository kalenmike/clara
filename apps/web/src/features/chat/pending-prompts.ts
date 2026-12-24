import type { ClaraThreadInboxUser } from '@clara/api-contract'

/** Why a sent prompt is not part of the settled transcript yet. */
export type PendingPromptState = 'waiting' | 'queued' | 'draft'

/**
 * Name the state of every prompt the transcript does not own yet. A delivered
 * prompt wins over a stale inbox entry, and an inbox prompt on an idle thread
 * waits on the person rather than the agent.
 */
export function pendingPromptStates(
  sent: ReadonlyArray<{ id: string }>,
  inbox: ReadonlyArray<Pick<ClaraThreadInboxUser, 'id' | 'delivery'>>,
  busy: boolean
): Map<string, PendingPromptState> {
  const states = new Map<string, PendingPromptState>()
  for (const item of inbox) {
    states.set(item.id, !busy ? 'draft' : item.delivery === 'queue' ? 'queued' : 'waiting')
  }
  for (const message of sent) states.set(message.id, 'waiting')
  return states
}

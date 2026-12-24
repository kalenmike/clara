import type { ClaraThreadInboxUser } from '@clara/api-contract'

/** Why the agent does not have a prompt yet. */
export type PendingPromptState = 'waiting' | 'queued' | 'draft'

/**
 * Name the state of every prompt the harness has not accepted yet. Only the
 * harness inbox holds those: once a prompt is delivered it counts as sent, even
 * while the transcript and the reply are still on their way. An inbox prompt on
 * an idle thread waits on the person rather than the agent.
 */
export function pendingPromptStates(
  inbox: ReadonlyArray<Pick<ClaraThreadInboxUser, 'id' | 'delivery'>>,
  busy: boolean
): Map<string, PendingPromptState> {
  const states = new Map<string, PendingPromptState>()
  for (const item of inbox) {
    states.set(item.id, !busy ? 'draft' : item.delivery === 'queue' ? 'queued' : 'waiting')
  }
  return states
}

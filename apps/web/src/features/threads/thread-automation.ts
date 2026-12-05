import type { ClaraThread } from '@clara/api-contract'

/**
 * A thread created by an automation source rather than a person. Clara writes
 * this marker when the daemon launches a worker stage.
 */
export function isAutomationThread(thread: Pick<ClaraThread, 'metadata'>): boolean {
  return thread.metadata?.automation === true
}

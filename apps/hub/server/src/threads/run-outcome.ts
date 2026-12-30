import type { ClaraThreadMessage, ClaraThreadMessageAssistant } from '@clara/api-contract'

/** Reasons a harness records when a reply was stopped rather than failed. */
const STOPPED_REASONS = new Set(['aborted', 'cancelled', 'interrupted'])

/**
 * Whether the newest work in a transcript was cut off, given messages newest
 * first. Only ask this about a run the hub never saw settle: a person's Stop
 * goes through the hub, so an interruption found here came from a shutdown.
 */
export function wasCutOff(messages: readonly ClaraThreadMessage[]): boolean {
  for (const message of messages) {
    switch (message.type) {
      case 'idle':
        return message.outcome === 'interrupted'
      case 'user':
      case 'synthetic':
        // Input that never got a reply, or a harness's own interruption note.
        return true
      case 'assistant':
        return replyCutOff(message)
      default:
        continue
    }
  }
  return false
}

function replyCutOff(message: ClaraThreadMessageAssistant): boolean {
  if (message.rawFinish && STOPPED_REASONS.has(message.rawFinish)) return true
  if (message.error || message.finish === 'error') return false
  // A finished turn ends on a final reply; anything else still had work to do.
  return message.finish === undefined || message.finish === 'tool-calls'
}

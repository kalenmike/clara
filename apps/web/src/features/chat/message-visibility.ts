import { assistantHasFailed, messageOrigin, readBackgroundTask } from '@clara/shared-types'
import type { ClaraThreadMessageAssistant, ClaraThreadMessage } from '@clara/api-contract'
import type { Verbosity } from '@/features/chat/verbosity'
import { isQuestionTool } from '@/features/chat/questions'
import { isClaraSynthetic } from '@/features/chat/system-events'

export { assistantHasFailed }

/**
 * Focus content — the conversation itself — is always visible. Activity adds the
 * work behind it, and Debug adds thread plumbing such as navigation and agent
 * changes. A message is visible when its extra level is enabled.
 */
export function getVisibleMessages(
  messages: ClaraThreadMessage[],
  verbosity: Verbosity
): ClaraThreadMessage[] {
  return messages.filter((message) => {
    switch (message.type) {
      case 'system':
      case 'idle':
        return false
      case 'agent-switched':
      case 'model-switched':
      case 'location-switched':
        return verbosity.debug
      case 'user':
        return true
      case 'synthetic':
        if (isClaraSynthetic(message) || readBackgroundTask(message)) return true
        return messageOrigin(message) ? verbosity.activity : verbosity.debug
      case 'skill':
        return verbosity.activity
      case 'compaction':
        return verbosity.debug
      case 'shell':
        return verbosity.activity
      case 'assistant':
        return assistantHasContent(message, verbosity)
      default:
        return false
    }
  })
}

/**
 * A turn counts as a reply once it has text to show or a failure to report.
 * Reasoning and tool-only steps still describe work in progress, so they do not
 * take the newest-message slot away from the prompt that started the run.
 */
export function assistantHasReply(message: ClaraThreadMessageAssistant): boolean {
  return (
    assistantHasFailed(message) ||
    message.content.some((part) => part.type === 'text' && part.text.trim().length > 0)
  )
}

/** Whether an assistant message has anything that is shown at this detail level. */
export function assistantHasContent(
  message: ClaraThreadMessageAssistant,
  verbosity: Verbosity
): boolean {
  if (message.error) return true

  return message.content.some((part) => {
    if (part.type === 'text') return part.text.trim().length > 0
    if (part.type === 'reasoning') return verbosity.activity && part.text.trim().length > 0
    if (isQuestionTool(part)) return true
    return verbosity.activity
  })
}

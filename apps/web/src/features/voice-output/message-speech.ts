import type { ClaraThreadMessage } from '@clara/api-contract'
import { speakableAssistantText } from './auto-speak'

export type MessageSpeechAction = {
  speaking: boolean
  onToggle: () => void
}

export function speechTextForMessage(message: ClaraThreadMessage): string | null {
  return speakableAssistantText(message)
}

/** Return the play/stop control only where voice output can speak the reply. */
export function messageSpeechFor(input: {
  message: ClaraThreadMessage
  available: boolean
  speakingMessageID?: string | null
  onToggle: (message: ClaraThreadMessage) => void
}): MessageSpeechAction | undefined {
  if (!input.available) return undefined
  if (!speechTextForMessage(input.message)) return undefined
  return {
    speaking: input.speakingMessageID === input.message.id,
    onToggle: () => input.onToggle(input.message),
  }
}

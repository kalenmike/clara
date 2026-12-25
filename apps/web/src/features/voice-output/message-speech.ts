import type { ClaraThreadMessage } from '@clara/api-contract'
import { speakableAssistantText } from './auto-speak'
import { buildSpeechPlan, type SpeechPlan } from './speech-plan'

export type MessageSpeechAction = {
  speaking: boolean
  onToggle: () => void
}

/** The speech plan for an assistant reply, including rendered-text offsets. */
export function speechPlanForMessage(message: ClaraThreadMessage): SpeechPlan | null {
  if (message.type !== 'assistant') return null
  const parts = message.content.flatMap((part, contentIndex) =>
    part.type === 'text' && part.text.trim() ? [{ contentIndex, text: part.text }] : []
  )
  if (parts.length === 0) return null
  const plan = buildSpeechPlan(message.id, parts)
  return plan.text.trim() ? plan : null
}

/** The projected text sent to the speech service for an assistant reply. */
export function speechTextForMessage(message: ClaraThreadMessage): string | null {
  return speechPlanForMessage(message)?.text ?? null
}

/** Return the play/stop control only where voice output can speak the reply. */
export function messageSpeechFor(input: {
  message: ClaraThreadMessage
  available: boolean
  speakingMessageID?: string | null
  onToggle: (message: ClaraThreadMessage) => void
}): MessageSpeechAction | undefined {
  if (!input.available) return undefined
  // Cheap raw-text gate; the speech plan is built only when speech starts.
  if (!speakableAssistantText(input.message)) return undefined
  return {
    speaking: input.speakingMessageID === input.message.id,
    onToggle: () => input.onToggle(input.message),
  }
}

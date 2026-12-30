import { appendDictation } from './append-dictation'
import type { DictationCompletion } from './dictation-controller'

export type HeldDictationDraft = {
  text: string
  editing: boolean
  hasActiveForm: boolean
}

/**
 * A hold is a deliberate send gesture, so it may send an existing draft and
 * attachments with the new words. Editing an earlier message, answering a
 * waiting form, and running a spoken command still need the person's explicit
 * Send action.
 */
export function canSendHeldDictation(input: {
  completion: DictationCompletion
  draft: HeldDictationDraft
}): boolean {
  const { completion, draft } = input
  if (completion.origin !== 'manual' || completion.finish !== 'manual') return false
  if (completion.release !== 'hold') return false
  if (!appendDictation('', completion.text)) return false
  const text = draft.text.trim()
  if (!text || text.startsWith('/')) return false
  if (draft.editing || draft.hasActiveForm) return false
  return true
}

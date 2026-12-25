import { appendDictation } from './append-dictation'
import type { DictationCompletion } from './dictation-controller'

export type WakeAutoSendDraft = {
  text: string
  fileCount: number
  editing: boolean
  hasActiveForm: boolean
}

/**
 * Decide whether a wake-started utterance can be sent without a person
 * reviewing it. Only a fresh draft containing exactly the words from this
 * silence-finished wake session qualifies, so an existing draft or an edit
 * during dictation is never sent by surprise.
 */
export function canAutoSendWakeDictation(input: {
  completion: DictationCompletion
  autoSend: boolean
  draft: WakeAutoSendDraft
}): boolean {
  const { completion, autoSend, draft } = input
  if (!autoSend || completion.origin !== 'wake' || completion.finish !== 'silence') return false
  const spoken = appendDictation('', completion.text)
  if (!spoken) return false
  if (spoken.startsWith('/')) return false
  if (draft.text !== spoken) return false
  if (draft.fileCount > 0 || draft.editing || draft.hasActiveForm) return false
  return true
}

import { readDraft } from '@/lib/storage'

/**
 * Composer input that has not reached local storage: text inside the save
 * delay, and attachments, which are only ever held in memory.
 */
const live = new Map<string, boolean>()

export function setLiveInput(threadID: string, hasInput: boolean): void {
  live.set(threadID, hasInput)
}

/** Forget live input when the composer unmounts and its text has been saved. */
export function clearLiveInput(): void {
  live.clear()
}

/** Whether this browser holds unsent text or attachments for a thread. */
export function hasUnsentInput(threadID: string): boolean {
  return live.get(threadID) ?? readDraft(threadID).trim().length > 0
}

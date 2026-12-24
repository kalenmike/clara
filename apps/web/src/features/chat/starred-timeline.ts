import type { ClaraThreadMessage } from '@clara/api-contract'
import { isQuestionTool, questionEventID } from '@/features/chat/questions'
import type { HistoryBuffer } from '@/features/chat/thread-history-backfill'
import type { TimelineItem } from '@/features/chat/timeline'
import type { Verbosity } from '@/features/chat/verbosity'

/** The starred view shows every starred row, whatever the saved detail level. */
export const STARRED_VERBOSITY: Verbosity = { activity: true, debug: true }

/**
 * The ID a transcript row is starred under. Question answers have their own,
 * apart from the reply that asked. The typing dots are not a message.
 */
export function starID(item: TimelineItem): string | null {
  if (item.type === 'message') return item.message.id
  if (item.type === 'event') return item.event.id
  return null
}

/** Keep only the starred rows, in transcript order. */
export function filterStarred(
  items: readonly TimelineItem[],
  starredIDs: ReadonlySet<string>
): TimelineItem[] {
  return items.filter((item) => {
    const id = starID(item)
    return id !== null && starredIDs.has(id)
  })
}

/** Whether a message, or a question answer inside it, carries one of the IDs. */
function carriesStar(message: ClaraThreadMessage, ids: ReadonlySet<string>): boolean {
  if (ids.has(message.id)) return true
  if (message.type !== 'assistant') return false
  return message.content.some((part) => isQuestionTool(part) && ids.has(questionEventID(part.id)))
}

/** The stars whose messages are not in the loaded transcript. */
export function missingStars(
  messages: readonly ClaraThreadMessage[],
  starredIDs: ReadonlySet<string>
): Set<string> {
  const missing = new Set(starredIDs)
  for (const message of messages) {
    if (missing.size === 0) break
    missing.delete(message.id)
    if (message.type !== 'assistant') continue
    for (const part of message.content) {
      if (isQuestionTool(part)) missing.delete(questionEventID(part.id))
    }
  }
  return missing
}

/** The oldest buffered message that carries a missing star, so one load reaches them all. */
export function oldestBufferedStar(
  buffer: HistoryBuffer,
  missing: ReadonlySet<string>
): string | null {
  for (let index = buffer.pages.length - 1; index >= 0; index -= 1) {
    const found = buffer.pages[index]?.messages.find((message) => carriesStar(message, missing))
    if (found) return found.id
  }
  return null
}

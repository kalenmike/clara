import type { ClaraThreadMessage } from '@clara/api-contract'
import { parseClaraThreadMessagesResponse } from '../api/dto.ts'
import { query, readJson, upstreamError } from '../api/harness.ts'
import type { HarnessManager } from '../harness/manager.ts'

const PAGE_SIZE = 100
/** Ten thousand messages is a deliberate ceiling, not a silent truncation. */
const MAX_PAGES = 100

export type MessageDelta = {
  messages: ClaraThreadMessage[]
  truncated: boolean
}

/**
 * Read the messages newer than the last retained one. The adapter pages
 * newest-first, so a settle usually stops on the first page instead of reading
 * the whole transcript. A missing stop message (retracted or compacted) falls
 * back to its creation timestamp.
 */
export async function loadThreadMessagesSince(
  harness: HarnessManager,
  harnessID: string,
  threadID: string,
  signal: AbortSignal,
  options: {
    stopAtMessageID?: string
    stopAtCreatedAt?: number
    maxPages?: number
  } = {}
): Promise<MessageDelta> {
  const messages: ClaraThreadMessage[] = []
  const maxPages = Math.max(1, options.maxPages ?? MAX_PAGES)
  let stopFound = false
  let truncated = false
  let cursor: string | undefined

  for (let page = 0; page < maxPages; page += 1) {
    const response = await harness.requestFor(
      harnessID,
      {
        method: 'GET',
        path: `/threads/${encodeURIComponent(threadID)}/messages`,
        search: query({
          limit: PAGE_SIZE,
          ...(cursor ? { cursor } : { order: 'desc' }),
        }),
      },
      signal
    )
    if (!response.ok) throw await upstreamError(response)
    const parsed = parseClaraThreadMessagesResponse(await readJson<unknown>(response))
    if (parsed.data.length === 0) break

    const stopIndex = options.stopAtMessageID
      ? parsed.data.findIndex((message) => message.id === options.stopAtMessageID)
      : -1
    if (stopIndex >= 0) {
      messages.push(...parsed.data.slice(0, stopIndex))
      stopFound = true
      break
    }

    messages.push(...parsed.data)
    const next = parsed.cursor.next ?? undefined
    if (!next || next === cursor) break
    if (page + 1 >= maxPages) {
      truncated = true
      break
    }
    cursor = next
  }

  const filtered =
    !stopFound && options.stopAtCreatedAt !== undefined
      ? messages.filter((message) => message.time.created > options.stopAtCreatedAt!)
      : messages

  return { messages: filtered.reverse(), truncated }
}

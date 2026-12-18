import type { ClaraClient } from '@clara/sdk'
import type { ClaraThreadMessage } from '@clara/api-contract'

/** The server rejects page sizes above 100. */
export const MESSAGE_PAGE_SIZE = 100

/** One older-history page in chronological order. */
export type HistoryPage = {
  /** Messages oldest-first. */
  messages: ClaraThreadMessage[]
  /** Cursor for the next older page, or null when history is exhausted. */
  nextCursor: string | null
}

/**
 * Fetch one older page of thread history. The hub returns messages newest-first
 * for a backward cursor walk, so the page is reversed to chronological order
 * and a short page ends the walk.
 */
export async function fetchOlderHistoryPage(
  client: ClaraClient,
  threadID: string,
  cursor: string,
  signal?: AbortSignal
): Promise<HistoryPage> {
  const result = await client.message.list(
    {
      threadID,
      cursor,
      limit: MESSAGE_PAGE_SIZE,
    },
    signal ? { signal } : undefined
  )
  return {
    messages: [...result.data].reverse(),
    nextCursor: result.data.length >= MESSAGE_PAGE_SIZE ? (result.cursor.next ?? null) : null,
  }
}

/**
 * Merge message lists by ID and chronological order. Duplicate IDs from the
 * incoming list replace earlier copies; neither input is mutated.
 */
export function mergeHistoryMessages(
  existing: readonly ClaraThreadMessage[],
  incoming: readonly ClaraThreadMessage[]
): ClaraThreadMessage[] {
  if (incoming.length === 0) return [...existing]

  const byID = new Map<string, ClaraThreadMessage>()
  for (const message of existing) byID.set(message.id, message)
  for (const message of incoming) byID.set(message.id, message)
  return [...byID.values()].sort((a, b) => a.time.created - b.time.created)
}

/** Deduplicate messages by ID while keeping chronological order. */
export function dedupeHistoryMessages(
  messages: readonly ClaraThreadMessage[]
): ClaraThreadMessage[] {
  return mergeHistoryMessages([], messages)
}

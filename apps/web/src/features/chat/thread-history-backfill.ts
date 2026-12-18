import type { ClaraThreadMessage } from '@clara/api-contract'
import { mergeHistoryMessages, type HistoryPage } from './thread-history'

type BackfillStatus = 'exhausted' | 'stopped' | 'failed' | 'stale'

export type HistoryOrigin = {
  /** Cursor currently held by the live store when the search walk starts. */
  readonly cursor: string
  /** Live store history generation captured alongside the cursor. */
  readonly generation: number
}

export type HistoryPageRecord = {
  /** Cursor used to fetch this page. */
  readonly cursor: string
  /** Page messages in chronological order, oldest-first. */
  readonly messages: readonly ClaraThreadMessage[]
  /** Cursor for the next older page, or null when history is exhausted. */
  readonly nextCursor: string | null
}

/**
 * Immutable, find-owned copy of older history. Pages are stored in fetch order:
 * the first page starts at `origin.cursor` and each following page starts at
 * the prior page's `nextCursor`.
 */
export type HistoryBuffer = {
  readonly origin: HistoryOrigin
  readonly pages: readonly HistoryPageRecord[]
  /** Cursor to continue after the last buffered page. */
  readonly nextCursor: string | null
}

export function emptyHistoryBuffer(origin: HistoryOrigin): HistoryBuffer {
  return { origin, pages: [], nextCursor: origin.cursor }
}

export function appendHistoryPage(buffer: HistoryBuffer, page: HistoryPageRecord): HistoryBuffer {
  return {
    origin: buffer.origin,
    pages: [...buffer.pages, page],
    nextCursor: page.nextCursor,
  }
}

/**
 * Combine page records into one chronological, ID-deduped message list. When
 * pages overlap, the page nearer the live transcript wins.
 */
function mergeHistoryPages(pages: readonly HistoryPageRecord[]): ClaraThreadMessage[] {
  let merged: ClaraThreadMessage[] = []
  for (let index = pages.length - 1; index >= 0; index -= 1) {
    merged = mergeHistoryMessages(merged, pages[index].messages)
  }
  return merged
}

export function bufferedMessages(buffer: HistoryBuffer): ClaraThreadMessage[] {
  return mergeHistoryPages(buffer.pages)
}

/**
 * Build the searchable transcript view from the live messages plus buffered
 * older history. The live messages win duplicate IDs and input arrays are left
 * untouched.
 */
export function combineLiveAndBufferedMessages(
  liveMessages: readonly ClaraThreadMessage[],
  buffer: HistoryBuffer
): ClaraThreadMessage[] {
  return mergeHistoryMessages(bufferedMessages(buffer), liveMessages)
}

export function isTargetLive(
  liveMessages: readonly ClaraThreadMessage[],
  targetID: string
): boolean {
  return liveMessages.some((message) => message.id === targetID)
}

/**
 * Check that every page starts at the previous page's next cursor and that the
 * walk never revisits a cursor or continues past an exhausted page.
 */
export function areHistoryPagesContinuous(
  pages: readonly HistoryPageRecord[],
  startCursor?: string
): boolean {
  if (pages.length === 0) return true
  let expected: string | null = startCursor ?? pages[0].cursor
  const seen = new Set<string>()
  if (expected !== null) seen.add(expected)

  for (const page of pages) {
    if (expected === null || page.cursor !== expected) return false
    if (page.nextCursor !== null) {
      if (page.nextCursor === page.cursor || seen.has(page.nextCursor)) return false
      seen.add(page.nextCursor)
    }
    expected = page.nextCursor
  }
  return true
}

export function isHistoryBufferContinuous(buffer: HistoryBuffer): boolean {
  if (!areHistoryPagesContinuous(buffer.pages, buffer.origin.cursor)) return false
  const expectedNext =
    buffer.pages.length === 0
      ? buffer.origin.cursor
      : buffer.pages[buffer.pages.length - 1].nextCursor
  return buffer.nextCursor === expectedNext
}

export type ThreadHistoryDrainOptions = {
  /** Starting cursor and generation captured from the live store. */
  readonly start: HistoryOrigin
  /** Fetch one page at a cursor; abort errors must reject with name AbortError. */
  readonly fetchPage: (cursor: string, signal?: AbortSignal) => Promise<HistoryPage>
  /** Returns the live store's current history generation for this thread. */
  readonly getGeneration: () => number
  readonly signal?: AbortSignal
  readonly isCancelled?: () => boolean
  /** Called after each accepted page is committed to the returned buffer. */
  readonly onPage?: (page: HistoryPageRecord, buffer: HistoryBuffer) => void
}

export type ThreadHistoryDrainResult = {
  readonly status: BackfillStatus
  readonly buffer: HistoryBuffer
  /** Failure or stale reason, or null for exhausted/stopped walks. */
  readonly error: string | null
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : 'history fetch failed'
}

/**
 * Walk older history from a starting cursor until the server reports the end.
 * A generation change discards the in-flight page and stops as stale, an abort
 * stops as stopped, and a fetch error or repeated/looping next cursor stops as
 * failed. Accepted pages stay in the returned buffer in every case, and the
 * drain never touches the chat store or UI.
 */
export async function drainThreadHistory(
  options: ThreadHistoryDrainOptions
): Promise<ThreadHistoryDrainResult> {
  const { start, fetchPage, getGeneration, signal, isCancelled, onPage } = options
  const cancelled = () => Boolean(signal?.aborted) || Boolean(isCancelled?.())
  const stale = () => getGeneration() !== start.generation

  let buffer = emptyHistoryBuffer(start)
  let cursor = start.cursor
  const seen = new Set<string>([cursor])

  const stop = (status: BackfillStatus, error: string | null = null) => ({
    status,
    buffer,
    error,
  })

  for (;;) {
    if (cancelled()) return stop('stopped')
    if (stale()) return stop('stale', 'stale history generation')

    let page: HistoryPage
    try {
      page = await fetchPage(cursor, signal)
    } catch (error) {
      if (isAbortError(error) || cancelled()) return stop('stopped')
      return stop('failed', errorMessage(error))
    }

    // Re-check after the await so a late page never enters the buffer.
    if (cancelled()) return stop('stopped')
    if (stale()) return stop('stale', 'stale history generation')

    if (page.nextCursor !== null) {
      if (page.nextCursor === cursor || seen.has(page.nextCursor)) {
        return stop('failed', `repeated history cursor: ${page.nextCursor}`)
      }
      seen.add(page.nextCursor)
    }

    const record: HistoryPageRecord = {
      cursor,
      messages: [...page.messages],
      nextCursor: page.nextCursor,
    }
    buffer = appendHistoryPage(buffer, record)
    onPage?.(record, buffer)

    if (page.nextCursor === null) return stop('exhausted')
    cursor = page.nextCursor
  }
}

export type HistoryPromotion = {
  /** Older messages to prepend, chronological and deduped. */
  readonly messages: ClaraThreadMessage[]
  /** Cursor the live store should hold after prepending. */
  readonly nextCursor: string | null
}

export type PlanHistoryPromotionInput = {
  readonly buffer: HistoryBuffer
  /** Cursor currently held by the live store; must match the buffer origin. */
  readonly liveCursor: string
  readonly targetID: string
  /** Current live messages, used to detect a target that is already live. */
  readonly liveMessages?: readonly ClaraThreadMessage[]
}

/**
 * Decide which buffered pages must move into the live transcript so the target
 * becomes part of it. Returns null when the target is already live, is missing
 * from the buffer, or the buffer no longer starts continuously at the live
 * cursor. Only pages from the live cursor through the target page are included.
 */
export function planHistoryPromotion(input: PlanHistoryPromotionInput): HistoryPromotion | null {
  const { buffer, liveCursor, targetID, liveMessages = [] } = input
  if (isTargetLive(liveMessages, targetID)) return null
  if (!isHistoryBufferContinuous(buffer)) return null

  // The live cursor can have moved deeper while find was buffering, because a
  // reader (or the scroll fill) loaded another page. Resume from that page in
  // the same buffer instead of discarding the whole walk.
  const startIndex =
    buffer.origin.cursor === liveCursor
      ? 0
      : buffer.pages.findIndex((page) => page.cursor === liveCursor)
  if (startIndex === -1) return null
  if (!areHistoryPagesContinuous(buffer.pages.slice(startIndex), liveCursor)) return null

  const targetIndex = buffer.pages.findIndex(
    (page, index) => index >= startIndex && page.messages.some((message) => message.id === targetID)
  )
  if (targetIndex === -1) return null

  const consumed = buffer.pages.slice(startIndex, targetIndex + 1)
  const last = consumed[consumed.length - 1]
  return {
    messages: mergeHistoryPages(consumed),
    nextCursor: last?.nextCursor ?? null,
  }
}

import type { ClaraThreadMessage } from '@clara/api-contract'
import { parseClaraThreadMessagesResponse } from '../api/dto.ts'
import { query, readJson, upstreamError } from '../api/harness.ts'
import type { HarnessManager } from '../harness/manager.ts'
import { hashMessageContent } from './log/index.ts'
import { messageIdentity, type MessageAnchor } from './reconcile.ts'

const PAGE_SIZE = 100
const DEFAULT_MAX_SNAPSHOT_PAGES = 100
const DEFAULT_MAX_INCREMENTAL_PAGES = 10

export type ThreadMessageSnapshot = {
  /** Canonical adapter messages from oldest to newest. */
  messages: ClaraThreadMessage[]
  /** True only when every cursor page was read. */
  complete: boolean
  truncated: boolean
  pages: number
  digest: string
}

export type SnapshotOptions = {
  pageSize?: number
  maxPages?: number
}

/**
 * Read one complete ordered adapter message snapshot. The adapter pages
 * newest-first; this follows every cursor and reverses the result. Reaching
 * the page bound or a repeated/non-progressing cursor marks the snapshot
 * incomplete so callers never infer deletions from a partial page set.
 */
export async function loadThreadMessageSnapshot(
  harness: Pick<HarnessManager, 'requestFor'>,
  harnessID: string,
  harnessThreadID: string,
  signal: AbortSignal,
  options: SnapshotOptions = {}
): Promise<ThreadMessageSnapshot> {
  const pageSize = Math.max(1, options.pageSize ?? PAGE_SIZE)
  const maxPages = Math.max(1, options.maxPages ?? DEFAULT_MAX_SNAPSHOT_PAGES)
  const messages: ClaraThreadMessage[] = []
  const seenCursors = new Set<string>()
  let cursor: string | undefined
  let pages = 0
  let complete = false

  for (let page = 0; page < maxPages; page += 1) {
    const response = await harness.requestFor(
      harnessID,
      {
        method: 'GET',
        path: `/threads/${encodeURIComponent(harnessThreadID)}/messages`,
        search: query({
          limit: pageSize,
          ...(cursor ? { cursor } : { order: 'desc' }),
        }),
      },
      signal
    )
    if (!response.ok) throw await upstreamError(response)
    const parsed = parseClaraThreadMessagesResponse(await readJson<unknown>(response))
    pages += 1
    messages.push(...parsed.data)
    const next = parsed.cursor.next ?? undefined
    if (!next) {
      complete = true
      break
    }
    if (next === cursor || seenCursors.has(next) || parsed.data.length === 0) break
    seenCursors.add(next)
    cursor = next
  }

  const ordered = messages.reverse()
  return {
    messages: ordered,
    complete,
    truncated: !complete,
    pages,
    digest: hashMessageContent(ordered),
  }
}

export type ThreadMessageSuffix =
  | {
      status: 'suffix'
      /** Newer messages after the matching anchor, oldest to newest. */
      messages: ClaraThreadMessage[]
      pages: number
      digest: string
    }
  | {
      status: 'fallback'
      reason: 'anchor_missing' | 'anchor_changed' | 'truncated' | 'bound'
      pages: number
    }

/**
 * Fetch only the newest pages until a known current message ID/content-hash
 * anchor is found. A found anchor proves the newer suffix without reading the
 * older transcript. Missing or changed anchors, repeated cursors, or exceeding
 * the incremental page bound ask the caller to run a bounded full snapshot.
 */
export async function loadThreadMessageSuffix(
  harness: Pick<HarnessManager, 'requestFor'>,
  harnessID: string,
  harnessThreadID: string,
  anchor: MessageAnchor,
  signal: AbortSignal,
  options: SnapshotOptions = {}
): Promise<ThreadMessageSuffix> {
  const pageSize = Math.max(1, options.pageSize ?? PAGE_SIZE)
  const maxPages = Math.max(1, options.maxPages ?? DEFAULT_MAX_INCREMENTAL_PAGES)
  const newerDescending: ClaraThreadMessage[] = []
  const seenCursors = new Set<string>()
  let cursor: string | undefined
  let pages = 0

  for (let page = 0; page < maxPages; page += 1) {
    const response = await harness.requestFor(
      harnessID,
      {
        method: 'GET',
        path: `/threads/${encodeURIComponent(harnessThreadID)}/messages`,
        search: query({
          limit: pageSize,
          ...(cursor ? { cursor } : { order: 'desc' }),
        }),
      },
      signal
    )
    if (!response.ok) throw await upstreamError(response)
    const parsed = parseClaraThreadMessagesResponse(await readJson<unknown>(response))
    pages += 1

    let anchorIndex = -1
    for (let index = 0; index < parsed.data.length; index += 1) {
      const message = parsed.data[index]!
      const identity = messageIdentity(message)
      if (message.id === anchor.messageID && identity.contentHash !== anchor.contentHash) {
        return { status: 'fallback', reason: 'anchor_changed', pages }
      }
      if (identity.recordID === anchor.recordID) {
        anchorIndex = index
        break
      }
    }
    if (anchorIndex >= 0) {
      const messages = [...newerDescending, ...parsed.data.slice(0, anchorIndex)].reverse()
      return {
        status: 'suffix',
        messages,
        pages,
        digest: hashMessageContent(messages),
      }
    }

    newerDescending.push(...parsed.data)
    const next = parsed.cursor.next ?? undefined
    if (!next) return { status: 'fallback', reason: 'anchor_missing', pages }
    if (next === cursor || seenCursors.has(next) || parsed.data.length === 0) {
      return { status: 'fallback', reason: 'truncated', pages }
    }
    seenCursors.add(next)
    cursor = next
  }

  return { status: 'fallback', reason: 'bound', pages }
}

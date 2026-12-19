import {
  claraThreadMessageSchema,
  type ClaraThreadMessage,
  type ClaraThreadMessagesHistory,
  type ClaraThreadMessagesResponse,
} from '@clara/api-contract'
import type { HistoryReadResult } from '../history/service.ts'
import type { TranscriptMessage } from '../history/log/index.ts'
import { ApiRequestError } from './context.ts'

const MAX_MESSAGE_PAGE_SIZE = 100

type EnabledHistoryRead = Extract<HistoryReadResult, { enabled: true }>

type HistoryMessageView = 'current' | 'all'

export type HistoryMessageQuery = {
  order?: 'asc' | 'desc'
  limit?: number
  cursor?: string
  type?: string
  /** `all` includes immutable superseded records; default is the current view. */
  view?: HistoryMessageView
}

type HistoryMessageCursor = {
  v: 1
  order: 'asc' | 'desc'
  type: string | null
  recordID: string
  sequence: number
  view?: 'all'
}

type LoggedMessage = {
  recordID: string
  sequence: number
  message: ClaraThreadMessage
}

/**
 * Serve one message page from a log read, preserving the adapter's ordering,
 * filtering, and `cursor.next` paging contract without mutating message DTOs.
 */
export function readHistoryMessagePage(
  read: EnabledHistoryRead,
  params: HistoryMessageQuery
): ClaraThreadMessagesResponse {
  const requestedType = params.type ? params.type : undefined
  const cursor = decodeCursor(params.cursor)
  if (cursor) {
    if (params.order && params.order !== cursor.order) {
      throw invalidCursor('The message cursor does not match the requested order.')
    }
    if (requestedType !== undefined && requestedType !== (cursor.type ?? undefined)) {
      throw invalidCursor('The message cursor does not match the requested message type.')
    }
    if (params.view && params.view !== (cursor.view ?? 'current')) {
      throw invalidCursor('The message cursor does not match the requested history view.')
    }
  }

  const order = params.order ?? cursor?.order ?? 'desc'
  const type = requestedType ?? cursor?.type ?? undefined
  const view = params.view ?? cursor?.view ?? 'current'
  const requestedLimit = params.limit ?? MAX_MESSAGE_PAGE_SIZE
  const limit = Math.min(Math.max(1, requestedLimit), MAX_MESSAGE_PAGE_SIZE)
  const messages = readLoggedMessages(read, view)
  const filtered = type ? messages.filter((entry) => entry.message.type === type) : messages
  const ordered = order === 'desc' ? [...filtered].reverse() : filtered
  const start = cursor ? resumeIndex(ordered, cursor, order) : 0
  const page = ordered.slice(start, start + limit)
  const last = page[page.length - 1]
  const hasMore = start + limit < ordered.length

  return {
    data: page.map((entry) => entry.message),
    cursor: {
      previous: null,
      next:
        hasMore && last
          ? encodeCursor({
              v: 1,
              order,
              type: type ?? null,
              recordID: last.recordID,
              sequence: last.sequence,
              ...(view === 'all' ? { view: 'all' } : {}),
            })
          : null,
    },
    history: historyMetadata(read),
  }
}

/** Serve the log's current visible messages for the context route. */
export function readHistoryContext(read: EnabledHistoryRead): ClaraThreadMessage[] {
  return readLoggedMessages(read, 'current').map((entry) => entry.message)
}

function historyMetadata(read: EnabledHistoryRead): ClaraThreadMessagesHistory {
  return {
    source: 'log',
    status: read.status,
    ...(read.lastCaptureAt !== undefined ? { lastCaptureAt: read.lastCaptureAt } : {}),
    ...(read.lastError ? { lastError: read.lastError } : {}),
    ...(read.gap ? { gap: read.gap } : {}),
  }
}

function readLoggedMessages(read: EnabledHistoryRead, view: HistoryMessageView): LoggedMessage[] {
  const source =
    view === 'all' ? (read.snapshot?.messages ?? []) : (read.messages as TranscriptMessage[])
  return source.map((entry: TranscriptMessage) => {
    const parsed = claraThreadMessageSchema.safeParse(entry.message)
    if (!parsed.success) {
      throw new ApiRequestError(
        500,
        'history_invalid',
        'The captured transcript contains an invalid message.'
      )
    }
    return {
      recordID: entry.recordID,
      sequence: entry.sequence,
      message: view === 'all' ? { ...parsed.data, superseded: !entry.retained } : parsed.data,
    }
  })
}

function resumeIndex(
  ordered: readonly LoggedMessage[],
  cursor: HistoryMessageCursor,
  order: 'asc' | 'desc'
): number {
  const anchor = ordered.findIndex((entry) => entry.recordID === cursor.recordID)
  if (anchor !== -1) return anchor + 1
  // The anchored record can disappear after a replace or compaction; keep
  // normal paging safe by resuming after its immutable sequence instead.
  const next = ordered.findIndex((entry) =>
    order === 'asc' ? entry.sequence > cursor.sequence : entry.sequence < cursor.sequence
  )
  return next === -1 ? ordered.length : next
}

function encodeCursor(cursor: HistoryMessageCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url')
}

function decodeCursor(value: string | undefined): HistoryMessageCursor | undefined {
  if (value === undefined) return undefined
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw invalidCursor()
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
  } catch {
    throw invalidCursor()
  }
  if (
    !isRecord(parsed) ||
    parsed.v !== 1 ||
    (parsed.order !== 'asc' && parsed.order !== 'desc') ||
    !(parsed.type === null || typeof parsed.type === 'string') ||
    typeof parsed.recordID !== 'string' ||
    parsed.recordID.length === 0 ||
    typeof parsed.sequence !== 'number' ||
    !Number.isInteger(parsed.sequence) ||
    parsed.sequence < 0 ||
    (parsed.view !== undefined && parsed.view !== 'current' && parsed.view !== 'all')
  ) {
    throw invalidCursor()
  }
  return {
    v: 1,
    order: parsed.order,
    type: parsed.type,
    recordID: parsed.recordID,
    sequence: parsed.sequence,
    ...(parsed.view === 'all' ? { view: 'all' as const } : {}),
  }
}

function invalidCursor(message = 'The message cursor is invalid.'): ApiRequestError {
  return new ApiRequestError(400, 'invalid_request', message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

import type { ClaraThread, ClaraThreadsResponse } from '@clara/api-contract'

/** One linked harness project's page, tagged with its harness and record. */
export type ThreadPage = ClaraThreadsResponse & {
  harnessID: string
  /** The harness's own project record id. */
  harnessProjectID: string
}

/** Keyset position in the hub-saved stream, ordered by updated time then thread id. */
export type SavedThreadCursor = {
  updatedAt: number
  threadID: string
}

/**
 * The hub-owned cursor for a project linked to more than one harness record.
 * Each record keeps its own opaque cursor; the hub stores them together so
 * pagination stays complete instead of dropping or repeating a record's page.
 *
 * A missing key means "first page"; `null` means that record is exhausted.
 * Version 2 keys include the harness because the same harness project ID can
 * exist on two paired harnesses. Version 3 adds the saved-thread keyset stream
 * and the live IDs still waiting to be skipped in that stream.
 */
export type MergedThreadCursor = {
  v: 2 | 3
  projects: Record<string, string | null>
  saved?: SavedThreadCursor | null
  seenLive?: string[]
}

export function decodeMergedThreadCursor(
  value: string | undefined
): MergedThreadCursor | undefined {
  if (!value) return undefined
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as unknown
    if (
      !isRecord(parsed) ||
      (parsed.v !== 1 && parsed.v !== 2 && parsed.v !== 3) ||
      !isRecord(parsed.projects)
    ) {
      return undefined
    }
    const projects: Record<string, string | null> = {}
    for (const [key, item] of Object.entries(parsed.projects)) {
      if (item !== null && typeof item !== 'string') return undefined
      projects[key] = item
    }
    let saved: SavedThreadCursor | null | undefined
    if ('saved' in parsed && parsed.saved !== undefined) {
      if (parsed.saved === null) {
        saved = null
      } else if (isSavedThreadCursor(parsed.saved)) {
        saved = { updatedAt: parsed.saved.updatedAt, threadID: parsed.saved.threadID }
      } else {
        return undefined
      }
    }
    let seenLive: string[] | undefined
    if ('seenLive' in parsed && parsed.seenLive !== undefined) {
      if (
        !Array.isArray(parsed.seenLive) ||
        !parsed.seenLive.every((item): item is string => typeof item === 'string')
      ) {
        return undefined
      }
      if (parsed.seenLive.length > 0) seenLive = [...parsed.seenLive]
    }
    return {
      v: parsed.v === 3 ? 3 : 2,
      projects,
      ...(saved !== undefined ? { saved } : {}),
      ...(seenLive ? { seenLive } : {}),
    }
  } catch {
    return undefined
  }
}

export function encodeMergedThreadCursor(input: {
  projects: Record<string, string | null>
  saved?: SavedThreadCursor | null
  seenLive?: readonly string[]
}): string {
  const payload: Record<string, unknown> = {
    v: input.saved !== undefined ? 3 : 2,
    projects: input.projects,
  }
  if (input.saved !== undefined) payload.saved = input.saved
  if (input.seenLive && input.seenLive.length > 0) payload.seenLive = [...input.seenLive]
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

/** Read a record's cursor from either the v2/v3 key or a legacy project-only key. */
export function cursorForRecord(
  cursor: MergedThreadCursor | undefined,
  harnessID: string,
  harnessProjectID: string
): string | null | undefined {
  if (!cursor) return undefined
  const key = `${harnessID}:${harnessProjectID}`
  if (key in cursor.projects) return cursor.projects[key]
  return cursor.projects[harnessProjectID]
}

/** Project each adapter record's cursor into the hub envelope shape. */
export function projectCursorMap(
  pages: ThreadPage[],
  direction: 'previous' | 'next'
): Record<string, string | null> {
  const cursors: Record<string, string | null> = {}
  for (const page of pages) {
    cursors[`${page.harnessID}:${page.harnessProjectID}`] = page.cursor?.[direction] ?? null
  }
  return cursors
}

export function buildScopedThreadCursor(input: {
  pages: ThreadPage[]
  direction: 'previous' | 'next'
  saved?: { cursor: SavedThreadCursor | null; participated: boolean }
  seenLive?: readonly string[]
}): string | null {
  const projects = projectCursorMap(input.pages, input.direction)
  const hasAdapterCursor = Object.values(projects).some((cursor) => cursor !== null)
  const savedParticipated = input.direction === 'next' && input.saved?.participated === true
  const savedNext = savedParticipated ? (input.saved?.cursor ?? null) : undefined
  if (!hasAdapterCursor && savedNext === undefined) return null
  if (!hasAdapterCursor && savedNext === null) return null
  return encodeMergedThreadCursor({
    projects,
    ...(savedNext !== undefined ? { saved: savedNext } : {}),
    ...(savedNext && input.seenLive && input.seenLive.length > 0
      ? { seenLive: input.seenLive }
      : {}),
  })
}

export type ScopedSavedPage = {
  data: ClaraThread[]
  nextCursor: SavedThreadCursor | null
  participated: boolean
}

/** Public IDs already supplied by live pages and explicitly homed rows. */
export function liveThreadIDSet(
  pages: readonly ThreadPage[],
  explicit: readonly ClaraThread[]
): Set<string> {
  const ids = new Set<string>()
  for (const page of pages) {
    for (const thread of page.data) ids.add(thread.id)
  }
  for (const thread of explicit) ids.add(thread.id)
  return ids
}

/**
 * Merge live adapter rows with one saved-stream page. Live rows win by public
 * thread ID, saved-only rows keep their saved flags, and each stream advances
 * its own cursor. Limits apply per stream rather than slicing away rows whose
 * cursor already moved, matching the existing multi-record list behavior.
 */
export function mergeScopedThreadList(input: {
  pages: ThreadPage[]
  explicit: readonly ClaraThread[]
  savedPage: ScopedSavedPage | undefined
  priorSeenLive: readonly string[]
  order?: 'asc' | 'desc'
  harnesses?: ClaraThreadsResponse['harnesses']
}): ClaraThreadsResponse {
  const liveByID = new Map<string, ClaraThread>()
  for (const page of input.pages) {
    for (const thread of page.data) {
      if (!liveByID.has(thread.id)) liveByID.set(thread.id, thread)
    }
  }
  for (const thread of input.explicit) {
    if (!liveByID.has(thread.id)) liveByID.set(thread.id, thread)
  }
  const priorSeen = new Set(input.priorSeenLive)
  const combined = new Map(liveByID)
  const savedRows = input.savedPage?.data ?? []
  for (const thread of savedRows) {
    if (liveByID.has(thread.id) || priorSeen.has(thread.id) || combined.has(thread.id)) continue
    combined.set(thread.id, thread)
  }

  const direction = input.order === 'asc' ? 1 : -1
  const data = [...combined.values()].sort((left, right) => {
    const byTime = left.time.updated - right.time.updated
    if (byTime !== 0) return direction * byTime
    return left.id.localeCompare(right.id)
  })

  const savedParticipated = input.savedPage?.participated ?? false
  const savedNextCursor = input.savedPage?.nextCursor ?? null
  let nextSeenLive: string[] = []
  if (savedParticipated && savedNextCursor !== null) {
    const remaining = new Set(priorSeen)
    for (const id of liveByID.keys()) remaining.add(id)
    for (const thread of savedRows) remaining.delete(thread.id)
    nextSeenLive = [...remaining].sort()
  }

  const singlePage = input.pages.length === 1 ? input.pages[0] : undefined
  const cursor =
    singlePage && !savedParticipated
      ? {
          previous: singlePage.cursor?.previous ?? null,
          next: singlePage.cursor?.next ?? null,
        }
      : {
          previous: buildScopedThreadCursor({ pages: input.pages, direction: 'previous' }),
          next: buildScopedThreadCursor({
            pages: input.pages,
            direction: 'next',
            ...(input.savedPage
              ? {
                  saved: {
                    cursor: savedNextCursor,
                    participated: savedParticipated,
                  },
                }
              : {}),
            ...(nextSeenLive.length > 0 ? { seenLive: nextSeenLive } : {}),
          }),
        }

  return {
    data,
    cursor,
    ...(input.harnesses ? { harnesses: input.harnesses } : {}),
  }
}

/**
 * Merge pages returned for every harness record linked to one Clara project.
 * Records can overlap, so threads are deduplicated by id and ordered by the
 * harness's requested direction. Each record is fetched with the requested
 * limit, so a multi-record project may return more than `limit` rows per page;
 * the cursor still advances all records exactly once.
 */
export function mergeThreadPages(
  pages: ThreadPage[],
  order: 'asc' | 'desc' | undefined
): ClaraThreadsResponse {
  const byID = new Map<string, ClaraThread>()
  for (const page of pages) {
    for (const thread of page.data) {
      if (!byID.has(thread.id)) byID.set(thread.id, thread)
    }
  }

  const direction = order === 'asc' ? 1 : -1
  const data = [...byID.values()].sort((a, b) => {
    const byTime = a.time.updated - b.time.updated
    if (byTime !== 0) return direction * byTime
    return a.id.localeCompare(b.id)
  })

  return {
    data,
    cursor: {
      previous: cursorEnvelope(pages, 'previous'),
      next: cursorEnvelope(pages, 'next'),
    },
  }
}

function cursorEnvelope(pages: ThreadPage[], direction: 'previous' | 'next'): string | null {
  const cursors = projectCursorMap(pages, direction)
  const hasCursor = Object.values(cursors).some((cursor) => cursor !== null)
  if (!hasCursor) return null
  return encodeMergedThreadCursor({ projects: cursors })
}

function isSavedThreadCursor(value: unknown): value is SavedThreadCursor {
  return (
    isRecord(value) &&
    typeof value.updatedAt === 'number' &&
    Number.isFinite(value.updatedAt) &&
    typeof value.threadID === 'string' &&
    value.threadID.length > 0
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

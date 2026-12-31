import type { ClaraThread, ClaraThreadsResponse } from '@clara/api-contract'

/** One linked harness project's page, tagged with its harness and record. */
export type ThreadPage = ClaraThreadsResponse & {
  harnessID: string
  /** The harness's own project record id. */
  harnessProjectID: string
}

/** Keyset position in the hub-saved stream, ordered by updated time then thread id. */
type SavedThreadCursor = {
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
 * and the IDs already emitted by either stream that the other stream must
 * still skip.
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

function encodeMergedThreadCursor(input: {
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
function projectCursorMap(
  pages: ThreadPage[],
  direction: 'previous' | 'next'
): Record<string, string | null> {
  const cursors: Record<string, string | null> = {}
  for (const page of pages) {
    cursors[`${page.harnessID}:${page.harnessProjectID}`] = page.cursor?.[direction] ?? null
  }
  return cursors
}

function buildScopedThreadCursor(input: {
  pages: ThreadPage[]
  direction: 'previous' | 'next'
  saved?: { cursor: SavedThreadCursor | null; participated: boolean }
  seenLive?: readonly string[]
}): string | null {
  const projects = projectCursorMap(input.pages, input.direction)
  const hasAdapterCursor = Object.values(projects).some((cursor) => cursor !== null)
  const saved = input.direction === 'next' ? input.saved : undefined
  // The saved cursor is the furthest scanned keyset position, whether or not
  // any scanned row was emitted. `null` marks the stream exhausted only once it
  // actually participated; otherwise leave it out so adapter-only pages keep
  // their raw cursor.
  const savedNext =
    saved === undefined
      ? undefined
      : saved.cursor !== null
        ? saved.cursor
        : saved.participated
          ? null
          : undefined
  if (!hasAdapterCursor && (savedNext === undefined || savedNext === null)) return null
  return encodeMergedThreadCursor({
    projects,
    ...(savedNext !== undefined ? { saved: savedNext } : {}),
    ...(input.seenLive && input.seenLive.length > 0 ? { seenLive: input.seenLive } : {}),
  })
}

export type ScopedSavedPage = {
  data: ClaraThread[]
  nextCursor: SavedThreadCursor | null
  participated: boolean
}

function scopedCursor(input: {
  pages: ThreadPage[]
  savedPage: ScopedSavedPage | undefined
  savedActive: boolean
  savedParticipated: boolean
  savedNextCursor: SavedThreadCursor | null
  nextSeenLive: readonly string[]
}): ClaraThreadsResponse['cursor'] {
  const singlePage = input.pages.length === 1 ? input.pages[0] : undefined
  if (singlePage && !input.savedActive) {
    return {
      previous: singlePage.cursor?.previous ?? null,
      next: singlePage.cursor?.next ?? null,
    }
  }
  return {
    previous: buildScopedThreadCursor({ pages: input.pages, direction: 'previous' }),
    next: buildScopedThreadCursor({
      pages: input.pages,
      direction: 'next',
      ...(input.savedPage
        ? {
            saved: {
              cursor: input.savedNextCursor,
              participated: input.savedParticipated,
            },
          }
        : {}),
      ...(input.nextSeenLive.length > 0 ? { seenLive: input.nextSeenLive } : {}),
    }),
  }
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
 * IDs still pending in the opposite stream after this page. Emitted rows are
 * added after scanned removals so a row both streams reached now is not kept.
 */
function nextSeenLiveIDs(input: {
  priorSeen: ReadonlySet<string>
  rawLiveIDs: Iterable<string>
  liveIDs: Iterable<string>
  savedRowIDs: ReadonlySet<string>
  emittedSavedIDs: Iterable<string>
  savedParticipated: boolean
  savedNextCursor: SavedThreadCursor | null
  hasLiveNext: boolean
}): string[] {
  const remaining = new Set(input.priorSeen)
  for (const id of input.savedRowIDs) remaining.delete(id)
  for (const id of input.rawLiveIDs) remaining.delete(id)
  if (input.savedParticipated && input.savedNextCursor !== null) {
    for (const id of input.liveIDs) {
      if (!input.savedRowIDs.has(id)) remaining.add(id)
    }
  }
  if (input.hasLiveNext) {
    for (const id of input.emittedSavedIDs) remaining.add(id)
  }
  return [...remaining].sort()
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
  const rawLiveByID = new Map<string, ClaraThread>()
  for (const page of input.pages) {
    for (const thread of page.data) {
      if (!rawLiveByID.has(thread.id)) rawLiveByID.set(thread.id, thread)
    }
  }
  for (const thread of input.explicit) {
    if (!rawLiveByID.has(thread.id)) rawLiveByID.set(thread.id, thread)
  }
  const priorSeen = new Set(input.priorSeenLive)
  // Rows emitted by the saved stream on an earlier page reappear later on the
  // live stream. Skip that duplicate when the live stream catches up.
  const liveByID = new Map<string, ClaraThread>()
  for (const [id, thread] of rawLiveByID) {
    if (!priorSeen.has(id)) liveByID.set(id, thread)
  }
  const combined = new Map(liveByID)
  const savedRows = input.savedPage?.data ?? []
  const savedRowIDs = new Set<string>()
  const emittedSaved: ClaraThread[] = []
  for (const thread of savedRows) {
    savedRowIDs.add(thread.id)
    if (priorSeen.has(thread.id) || liveByID.has(thread.id) || combined.has(thread.id)) continue
    combined.set(thread.id, thread)
    emittedSaved.push(thread)
  }
  const direction = input.order === 'asc' ? 1 : -1
  const data = [...combined.values()].sort((left, right) => {
    const byTime = left.time.updated - right.time.updated
    if (byTime !== 0) return direction * byTime
    return left.id.localeCompare(right.id)
  })

  const savedParticipated = input.savedPage?.participated ?? false
  const savedNextCursor = input.savedPage?.nextCursor ?? null
  const savedActive = Boolean(input.savedPage && (savedParticipated || savedNextCursor !== null))
  const hasLiveNext = input.pages.some((page) => (page.cursor?.next ?? null) !== null)
  const nextSeenLive = savedActive
    ? nextSeenLiveIDs({
        priorSeen,
        rawLiveIDs: rawLiveByID.keys(),
        liveIDs: liveByID.keys(),
        savedRowIDs,
        emittedSavedIDs: emittedSaved.map((thread) => thread.id),
        savedParticipated,
        savedNextCursor,
        hasLiveNext,
      })
    : []

  return {
    data,
    cursor: scopedCursor({
      pages: input.pages,
      savedPage: input.savedPage,
      savedActive,
      savedParticipated,
      savedNextCursor,
      nextSeenLive,
    }),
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

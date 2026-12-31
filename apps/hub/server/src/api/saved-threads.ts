import type {
  ClaraThread,
  ClaraThreadMessagesHistory,
  ClaraThreadMetadata,
} from '@clara/api-contract'
import type { HistoryThreadListing } from '../history/service.ts'
import type { SavedThreadCursor } from '../history/store.ts'
import type { ApiDependencies } from './context.ts'

export type SavedThreadListOptions = {
  spaceID?: string
  projectID?: string
  harnessID?: string
  search?: string
  archived?: boolean
  order?: 'asc' | 'desc'
  limit?: number
  /** Keyset cursor over saved order; `null` marks the saved stream exhausted. */
  cursor?: SavedThreadCursor | null
  /** Parent listings stay adapter-authoritative. */
  parentID?: string
}

export type SavedThreadListPage = {
  data: ClaraThread[]
  nextCursor: SavedThreadCursor | null
  /** True when the saved stream was queried (first page or cursor carried in). */
  participated: boolean
}

/**
 * One saved-stream page for the normal thread list. Membership comes from the
 * hub's SQLite index (registered threads plus history display metadata), so it
 * stays available while capture is off and never reads transcript logs.
 */
export function listSavedThreads(
  deps: ApiDependencies,
  options: SavedThreadListOptions = {}
): SavedThreadListPage {
  if (options.parentID) return { data: [], nextCursor: null, participated: false }
  const history = deps.history?.()
  if (!history) return { data: [], nextCursor: null, participated: false }
  if (options.cursor === null) return { data: [], nextCursor: null, participated: true }
  const page = history.listIndexedThreads({
    ...(options.harnessID ? { harnessID: options.harnessID } : {}),
    ...(options.spaceID ? { spaceID: options.spaceID } : {}),
    ...(options.projectID ? { projectID: options.projectID } : {}),
    ...(options.archived !== undefined ? { archived: options.archived } : {}),
    ...(options.search?.trim() ? { search: options.search } : {}),
    ...(options.order ? { order: options.order } : {}),
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
    ...(options.cursor !== undefined ? { cursor: options.cursor } : {}),
  })
  return {
    data: page.data.map(savedThreadFromListing),
    nextCursor: page.nextCursor,
    participated: page.data.length > 0 || options.cursor !== undefined,
  }
}

/**
 * Load one saved-stream page for a scoped list, advancing through pages that
 * contain only rows already seen live so no empty stream is emitted.
 */
export function loadScopedSavedPage(
  deps: ApiDependencies,
  options: SavedThreadListOptions,
  liveIDs: ReadonlySet<string>,
  priorSeenLive: readonly string[]
): SavedThreadListPage | undefined {
  if (options.parentID) return undefined
  if (options.cursor === null) return { data: [], nextCursor: null, participated: true }
  const startedWithSavedCursor = options.cursor !== undefined
  let cursor = options.cursor
  const data: ClaraThread[] = []
  let nextCursor: SavedThreadListPage['nextCursor'] = null
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const page = listSavedThreads(deps, {
      ...options,
      ...(cursor !== undefined ? { cursor } : {}),
    })
    data.push(...page.data)
    nextCursor = page.nextCursor
    const hasUnseen = page.data.some(
      (thread) => !liveIDs.has(thread.id) && !priorSeenLive.includes(thread.id)
    )
    if (hasUnseen || page.nextCursor === null || page.data.length === 0) break
    cursor = page.nextCursor
  }
  return {
    data,
    nextCursor,
    participated: data.length > 0 || startedWithSavedCursor,
  }
}

/** One saved hub thread for direct links while its adapter is offline or gone. */
export function getSavedThread(deps: ApiDependencies, threadID: string): ClaraThread | undefined {
  const history = deps.history?.()
  if (!history || !history.historyEnabled()) return undefined
  const listing = history.getCapturedThread(threadID)
  return listing ? savedThreadFromListing(listing) : undefined
}

function savedThreadFromListing(listing: HistoryThreadListing): ClaraThread {
  const metadata: Record<string, unknown> = { ...(listing.metadata ?? {}) }
  if (listing.snoozedAt !== undefined) metadata.snoozed = true
  else delete metadata.snoozed
  const hasMetadata = Object.keys(metadata).length > 0
  const fork =
    listing.parentID && listing.isFork
      ? {
          threadID: listing.parentID,
          // Saved history stores only fork classification, not a boundary. The
          // API contract requires one, so use the empty through boundary while
          // preserving the row's top-level fork classification.
          boundary: { type: 'through' as const, messageID: '' },
        }
      : undefined
  const history: ClaraThreadMessagesHistory = {
    source: 'log',
    status: listing.status,
    ...(listing.lastCaptureAt !== undefined ? { lastCaptureAt: listing.lastCaptureAt } : {}),
    ...(listing.lastError ? { lastError: listing.lastError } : {}),
    ...(listing.gap ? { gap: listing.gap } : {}),
  }
  return {
    id: listing.threadID,
    ...(listing.harnessThreadID ? { harnessThreadID: listing.harnessThreadID } : {}),
    ...(listing.harnessID ? { harnessID: listing.harnessID } : {}),
    ...(listing.spaceID ? { spaceID: listing.spaceID } : {}),
    ...(listing.projectID ? { projectID: listing.projectID } : {}),
    harnessProjectID: listing.harnessProjectID ?? listing.projectID ?? 'global',
    ...(listing.parentID ? { parentID: listing.parentID } : {}),
    ...(fork ? { fork } : {}),
    ...(listing.title ? { title: listing.title } : {}),
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: {
      created: listing.createdAt,
      updated: listing.updatedAt,
      inboxed: listing.inboxAt ?? listing.updatedAt,
      ...(listing.archivedAt !== undefined ? { archived: listing.archivedAt } : {}),
      ...(listing.viewedAt !== undefined ? { viewed: listing.viewedAt } : {}),
      ...(listing.unreadAt !== undefined ? { unread: listing.unreadAt } : {}),
    },
    ...(hasMetadata ? { metadata: metadata as ClaraThreadMetadata } : {}),
    location: { directory: listing.directory ?? '' },
    saved: true,
    history,
  }
}

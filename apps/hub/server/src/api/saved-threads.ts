import type {
  ClaraThread,
  ClaraThreadMessagesHistory,
  ClaraThreadMetadata,
} from '@clara/api-contract'
import type { HistoryThreadListing } from '../history/service.ts'
import type { ApiDependencies } from './context.ts'

export type SavedThreadListOptions = {
  spaceID?: string
  projectID?: string
  harnessID?: string
  search?: string
  archived?: boolean
  /** Cursor pages come from the adapter; saved rows only augment the first page. */
  cursor?: string
  parentID?: string
}

/**
 * Hub-owned saved threads for the normal thread list. Only retained-history
 * data is merged here so turning history off keeps the adapter-only behavior.
 */
export function listSavedThreads(
  deps: ApiDependencies,
  options: SavedThreadListOptions = {}
): ClaraThread[] {
  const history = deps.history?.()
  if (!history || !history.historyEnabled()) return []
  if (options.cursor || options.parentID) return []
  const listings = history.listCapturedThreads({
    ...(options.harnessID ? { harnessID: options.harnessID } : {}),
    ...(options.spaceID ? { spaceID: options.spaceID } : {}),
    ...(options.projectID ? { projectID: options.projectID } : {}),
    ...(options.archived !== undefined ? { archived: options.archived } : {}),
    ...(options.search?.trim() ? { search: options.search } : {}),
  })
  const search = options.search?.trim().toLowerCase()
  const results: ClaraThread[] = []
  for (const listing of listings) {
    if (options.archived !== undefined && Boolean(listing.archivedAt) !== options.archived) continue
    if (search && !matchesSavedThread(listing, search)) continue
    results.push(savedThreadFromListing(listing))
  }
  return results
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

function matchesSavedThread(listing: HistoryThreadListing, search: string): boolean {
  return [
    listing.title,
    listing.latestMessage?.preview,
    listing.threadID,
    listing.harnessThreadID,
  ].some((value) => value?.toLowerCase().includes(search))
}

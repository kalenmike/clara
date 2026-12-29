import type { ClaraThread, ClaraThreadsResponse } from '@clara/api-contract'
import { collectThreadDescendants, THREAD_CHILD_PAGE_SIZE } from '@clara/shared-types'
import { query, readJson, upstreamError } from '../api/harness.ts'
import { parseClaraThreads } from '../api/dto.ts'
import type { HarnessManager } from '../harness/manager.ts'

export type ThreadArchiveDeps = {
  harness: HarnessManager
  log: (message: string, detail?: unknown) => void
}

/**
 * Every non-fork thread below one thread, read from the owning harness rather
 * than from local metadata so nested sub-agent runs are complete even when the
 * hub has never listed them. Callers that walk several roots can share
 * `visited` so a thread is queried only once.
 */
export function collectArchiveDescendants(
  deps: ThreadArchiveDeps,
  harnessID: string,
  threadID: string,
  signal: AbortSignal,
  visited?: Set<string>
): Promise<ClaraThread[]> {
  return collectThreadDescendants(
    (parentID, cursor) => listChildren(deps.harness, harnessID, parentID, cursor, signal),
    threadID,
    visited
  )
}

/**
 * Mirror one archive state onto every collected descendant. The hub marker is
 * written first so Clara hides the thread even when the harness rejects the
 * bulk write; a per-thread adapter failure is logged and does not stop the
 * rest of the tree.
 */
export async function applyArchiveState(
  deps: ThreadArchiveDeps,
  harnessID: string,
  threads: readonly ClaraThread[],
  archived: boolean,
  signal: AbortSignal
): Promise<void> {
  for (const thread of threads) {
    signal.throwIfAborted()
    deps.harness.metadata.setArchived(harnessID, thread.id, archived)
    try {
      await patchThread(deps.harness, harnessID, thread.id, archived, signal)
    } catch (cause) {
      deps.log(
        `could not ${archived ? 'archive' : 'reopen'} sub-agent thread ${thread.id}; Clara state was saved`,
        cause
      )
    }
  }
}

/** Collect and apply in one call for backfill paths that own the whole tree. */
export async function cascadeThreadArchive(
  deps: ThreadArchiveDeps,
  harnessID: string,
  threadID: string,
  archived: boolean,
  signal: AbortSignal,
  visited?: Set<string>
): Promise<void> {
  const descendants = await collectArchiveDescendants(deps, harnessID, threadID, signal, visited)
  await applyArchiveState(deps, harnessID, descendants, archived, signal)
}

/** Threads one archive job works on at a time. */
const ARCHIVE_CONCURRENCY = 8
/** Sub-agent work after the response covers a whole job. */
const ARCHIVE_FOLLOW_UP_TIMEOUT_MS = 5 * 60_000

export type ArchiveTarget = {
  publicID: string
  harnessID: string
  harnessThreadID: string
}

export type ArchivedThreadTree = ArchiveTarget & { descendants: ClaraThread[] }

/**
 * Archive many threads independently and return the trees that were archived.
 * A thread counts once its harness accepted the write or no longer has it.
 * Sub-agents get their hub marker here; `finishThreadArchive` does the rest.
 */
export async function archiveThreads(
  deps: ThreadArchiveDeps,
  targets: readonly ArchiveTarget[],
  signal: AbortSignal
): Promise<ArchivedThreadTree[]> {
  const archived: ArchivedThreadTree[] = []
  await forEachLimited(targets, async (target) => {
    const { publicID, harnessID, harnessThreadID } = target
    try {
      signal.throwIfAborted()
      // Read the tree first: some harnesses hide an archived parent.
      let descendants: ClaraThread[] = []
      try {
        descendants = await collectArchiveDescendants(deps, harnessID, harnessThreadID, signal)
      } catch (cause) {
        signal.throwIfAborted()
        deps.log(`could not read sub-agent threads for ${publicID}`, cause)
      }
      await patchThreadArchived(deps.harness, harnessID, harnessThreadID, true, signal)
      for (const threadID of [harnessThreadID, ...descendants.map((thread) => thread.id)]) {
        deps.harness.metadata.setArchived(harnessID, threadID, true)
      }
      archived.push({ ...target, descendants })
    } catch (cause) {
      deps.log(`could not archive thread ${publicID}`, cause)
    }
  })
  return archived
}

/**
 * Mirror an archive job onto the harness sub-agents. This runs after the
 * response, so every step checks that the thread was not reopened in the
 * meantime. Failures are logged.
 */
export async function finishThreadArchive(
  deps: ThreadArchiveDeps,
  trees: readonly ArchivedThreadTree[]
): Promise<void> {
  const signal = AbortSignal.timeout(ARCHIVE_FOLLOW_UP_TIMEOUT_MS)
  const stillArchived = (harnessID: string, threadID: string) =>
    deps.harness.metadata.thread(harnessID, threadID).archivedAt !== undefined

  await forEachLimited(trees, async (tree) => {
    for (const thread of tree.descendants) {
      try {
        if (!stillArchived(tree.harnessID, thread.id)) continue
        await patchThreadArchived(deps.harness, tree.harnessID, thread.id, true, signal)
      } catch (cause) {
        deps.log(`could not archive sub-agent thread ${thread.id}; Clara state was saved`, cause)
      }
    }
  })
}

async function forEachLimited<T>(
  items: readonly T[],
  task: (item: T) => Promise<void>
): Promise<void> {
  const queue = items.values()
  await Promise.all(
    Array.from({ length: Math.min(ARCHIVE_CONCURRENCY, items.length) }, async () => {
      for (const item of queue) await task(item)
    })
  )
}

async function listChildren(
  harness: HarnessManager,
  harnessID: string,
  parentID: string,
  cursor: string | undefined,
  signal: AbortSignal
): Promise<ClaraThreadsResponse> {
  const response = await harness.requestFor(
    harnessID,
    {
      method: 'GET',
      path: '/threads',
      search: query({
        parentID,
        order: 'desc',
        limit: THREAD_CHILD_PAGE_SIZE,
        ...(cursor ? { cursor } : {}),
      }),
    },
    signal
  )
  if (!response.ok) throw await upstreamError(response)
  return parseClaraThreads(await readJson<unknown>(response))
}

async function patchThread(
  harness: HarnessManager,
  harnessID: string,
  threadID: string,
  archived: boolean,
  signal: AbortSignal
): Promise<void> {
  const response = await harness.requestFor(
    harnessID,
    {
      method: 'PATCH',
      path: `/threads/${encodeURIComponent(threadID)}`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ archived }),
    },
    signal
  )
  if (!response.ok) throw await upstreamError(response)
}
async function patchThreadArchived(
  harness: HarnessManager,
  harnessID: string,
  threadID: string,
  archived: boolean,
  signal: AbortSignal
): Promise<'ok' | 'missing'> {
  const response = await harness.requestFor(
    harnessID,
    {
      method: 'PATCH',
      path: `/threads/${encodeURIComponent(threadID)}`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ archived }),
    },
    signal
  )
  if (response.status === 404) return 'missing'
  if (!response.ok) throw await upstreamError(response)
  return 'ok'
}

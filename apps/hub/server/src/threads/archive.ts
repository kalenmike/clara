import type { ClaraThread, ClaraThreadsResponse } from '@clara/api-contract'
import { collectThreadDescendants, THREAD_CHILD_PAGE_SIZE } from '@clara/shared-types'
import { readJson, query, upstreamError } from '../api/harness.ts'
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

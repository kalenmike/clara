import type { QueryClient } from '@tanstack/react-query'
import type { ClaraThread, ClaraSpace } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { isSubagentThread, type ThreadMailboxSignals } from '@clara/shared-types'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { getThreadInfo } from '@/features/threads/thread-cache'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { threadModeOf } from '@/features/chat/thread-mode'
import { resolveAttentionKind, type AttentionKind } from './attention'

export type ThreadAttention = {
  kind: AttentionKind
  thread: ClaraThread
}

/**
 * Read the mailbox summary for a thread that just finished. The thread detail
 * cache may predate the live events that moved the hub summary, so alerts read
 * the current hub signals instead of classifying from a stale cached thread.
 */
export async function loadThreadAttention(
  client: ClaraClient,
  queryClient: QueryClient,
  threadID: string
): Promise<ThreadAttention | null> {
  const thread = await getThreadInfo(client, queryClient, threadID)
  if (isArchivedThread(thread) || isSnoozedThread(thread)) return null

  const signals = await loadFreshSignals(client, thread)
  const kind = resolveAttentionKind(signals, threadModeOf(thread).kind, false)
  return kind ? { kind, thread } : null
}

async function loadFreshSignals(
  client: ClaraClient,
  thread: ClaraThread
): Promise<ThreadMailboxSignals | undefined> {
  const result = await client.thread.signals({
    threads: [{ threadID: thread.id, updated: thread.time.updated }],
  })
  return result.data.find((entry) => entry.threadID === thread.id)?.signals
}

/**
 * Delegated sub-agent runs return to the thread that spawned them, so they
 * never raise an alert of their own. The rule is structural, so a failed or
 * stale catalog can never turn a delegated run into an alert.
 */
export function isSubagentRun(thread: ClaraThread): boolean {
  return isSubagentThread(thread)
}

/**
 * Find the space that owns a thread so a notification can open the right
 * route. Prefer the thread's space ID, then its project, then the location's
 * directory against a project location.
 */
function spaceIDFromList(spaces: ClaraSpace[], thread: ClaraThread): string | null {
  const direct = thread.spaceID ? spaces.find((space) => space.id === thread.spaceID) : undefined
  if (direct) return direct.id
  const byProject = thread.projectID
    ? spaces.find((space) => space.projects.some((project) => project.id === thread.projectID))
    : undefined
  if (byProject) return byProject.id
  const directory = thread.location.directory
  return (
    spaces.find((space) =>
      space.projects.some((project) =>
        project.locations.some(
          (location) =>
            (location.canonical === directory || location.directory === directory) &&
            (!thread.harnessID || location.harnessID === thread.harnessID)
        )
      )
    )?.id ?? null
  )
}

export async function resolveSpaceID(
  client: ClaraClient,
  queryClient: QueryClient,
  thread: ClaraThread
): Promise<string | null> {
  const cached = queryClient.getQueryData<ClaraSpace[]>(queryKeys.spaces)
  const cachedID = cached ? spaceIDFromList(cached, thread) : null
  if (cachedID) return cachedID

  try {
    const spaces = await client.space.list()
    queryClient.setQueryData(queryKeys.spaces, spaces)
    return spaceIDFromList(spaces, thread)
  } catch {
    return thread.spaceID ?? null
  }
}

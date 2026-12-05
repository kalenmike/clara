import type { QueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'

/** Read a thread from the query cache, fetching it once when the page has not. */
export async function getThreadInfo(
  client: ClaraClient,
  queryClient: QueryClient,
  threadID: string
): Promise<ClaraThread> {
  const cached = queryClient.getQueryData<ClaraThread>(queryKeys.thread(threadID))
  if (cached) return cached

  const thread = await client.thread.get({ threadID })
  queryClient.setQueryData(queryKeys.thread(threadID), thread)
  return thread
}

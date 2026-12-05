import { useEffect } from 'react'
import { chatStore } from '@clara/sdk'
import { useActiveThreads } from '@/features/threads/use-threads'

/**
 * Reconcile the chat store's run state with the server's active-thread map.
 * The event stream is live-only, so an already-running thread would otherwise
 * sit at the store's idle default, and a run whose terminal event was missed
 * would stay busy. Skip while a fetch is in flight so a response that started
 * before the newest live event cannot overwrite it.
 */
export function useActiveThreadStatus(threadID: string) {
  const activeQuery = useActiveThreads()
  const updatedAt = activeQuery.dataUpdatedAt
  const fetching = activeQuery.isFetching
  const running = threadID ? activeQuery.data?.[threadID]?.type === 'running' : false

  useEffect(() => {
    if (!threadID || !activeQuery.isSuccess || fetching) return
    chatStore.seedStatus(threadID, running ? { type: 'busy' } : { type: 'idle' })
  }, [activeQuery.isSuccess, fetching, running, threadID, updatedAt])
}

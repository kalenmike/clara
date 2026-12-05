import { useQueries } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import { loadThreadMailboxSignals } from '@/features/threads/thread-mailbox-signals'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/**
 * Collect the signals that decide a thread's mailbox: the author of the latest
 * conversational message and whether the agent is waiting on a form answer.
 *
 * The server's newest message is often an internal `idle` note, so the latest
 * user and assistant messages are fetched separately. Running state and pending
 * permissions come from their own queries, so a form lookup failure still
 * leaves the message signals intact.
 */
export function useThreadMailboxSignals(threads: ClaraThread[]) {
  const { client } = useClaraConnection()

  return useQueries({
    queries: threads.map((thread) => ({
      queryKey: queryKeys.threadMailbox(thread.id),
      queryFn: ({ signal }) =>
        loadThreadMailboxSignals(client!, thread.id, thread.time.updated, signal),
      enabled: Boolean(client),
      // The lookups are coalesced into one request per render, so a stale
      // signal only affects grouping for a moment and needs no remount refetch.
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    })),
    combine: (results) => ({
      signals: new Map(
        threads.flatMap((thread, index) => {
          const signals = results[index]?.data
          return signals ? [[thread.id, signals] as const] : []
        })
      ),
      pending: results.some((result) => result.isPending),
      pendingIDs: new Set(
        threads.flatMap((thread, index) => (results[index]?.isPending ? [thread.id] : []))
      ),
    }),
  })
}

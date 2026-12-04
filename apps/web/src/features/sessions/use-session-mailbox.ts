import { useQueries } from '@tanstack/react-query'
import type { ClaraSession } from '@clara/api-contract'
import { loadSessionMailboxSignals } from '@/features/sessions/session-mailbox-signals'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/**
 * Collect the signals that decide a session's mailbox: the author of the latest
 * conversational message and whether the agent is waiting on a form answer.
 *
 * The server's newest message is often an internal `idle` note, so the latest
 * user and assistant messages are fetched separately. Running state and pending
 * permissions come from their own queries, so a form lookup failure still
 * leaves the message signals intact.
 */
export function useSessionMailboxSignals(sessions: ClaraSession[]) {
  const { client } = useClaraConnection()

  return useQueries({
    queries: sessions.map((session) => ({
      queryKey: queryKeys.sessionMailbox(session.id),
      queryFn: ({ signal }) =>
        loadSessionMailboxSignals(client!, session.id, session.time.updated, signal),
      enabled: Boolean(client),
      // The lookups are coalesced into one request per render, so a stale
      // signal only affects grouping for a moment and needs no remount refetch.
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    })),
    combine: (results) => ({
      signals: new Map(
        sessions.flatMap((session, index) => {
          const signals = results[index]?.data
          return signals ? [[session.id, signals] as const] : []
        })
      ),
      pending: results.some((result) => result.isPending),
      pendingIDs: new Set(
        sessions.flatMap((session, index) => (results[index]?.isPending ? [session.id] : []))
      ),
    }),
  })
}

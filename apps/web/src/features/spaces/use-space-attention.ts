import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ClaraSpace } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { useLocationPendingPermissions } from '@/features/chat/use-permissions'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { runningSubagentParentIDs } from '@/features/threads/thread-subagents'
import { useThreadMailboxSignals } from '@/features/threads/use-thread-mailbox'
import { useActiveThreads } from '@/features/threads/use-threads'
import { useWaitingThreads } from '@/features/threads/use-waiting-threads'
import {
  filterSpaceAttentionThreads,
  SPACE_ATTENTION_FETCH_LIMIT,
  SPACE_ATTENTION_PROBE_LIMIT,
  summarizeSpaceAttention,
} from '@/features/spaces/space-attention'

/**
 * Keep an inactive space's status mark current without mounting its whole sidebar.
 * The probe rides the existing `threads` invalidation root so live events
 * refresh it, and permissions rely on events instead of polling.
 */
export function useSpaceAttention(space: ClaraSpace, enabled: boolean) {
  const { client } = useClaraConnection()
  const locations = useMemo(
    () => space.projects.flatMap((project) => project.locations),
    [space.projects]
  )
  const hasLocation = locations.some((location) => location.linked)
  const threadsQuery = useQuery({
    // A fourth segment keeps the probe apart from a title search named "attention".
    queryKey: [...queryKeys.threads(space.id), 'attention', 'probe'],
    queryFn: () =>
      client!.thread.list({
        space: space.id,
        archived: false,
        limit: SPACE_ATTENTION_FETCH_LIMIT,
      }),
    enabled: Boolean(client) && enabled && hasLocation,
    staleTime: 10_000,
  })
  const fetchedThreads = useMemo(() => threadsQuery.data?.data ?? [], [threadsQuery.data])
  const liveThreads = useMemo(
    () => fetchedThreads.filter((thread) => !isSnoozedThread(thread)),
    [fetchedThreads]
  )
  const threads = useMemo(
    () => filterSpaceAttentionThreads(liveThreads).slice(0, SPACE_ATTENTION_PROBE_LIMIT),
    [liveThreads]
  )
  const activeQuery = useActiveThreads()
  const waitingQuery = useWaitingThreads()
  const permissions = useLocationPendingPermissions(locations, {
    refetchInterval: false,
  })
  const { signals, pending: signalsPending } = useThreadMailboxSignals(enabled ? threads : [])
  const awaitingInput = useMemo(
    () => new Set(permissions.requests.map((request) => request.threadID)),
    [permissions.requests]
  )
  const summary = useMemo(
    () =>
      summarizeSpaceAttention({
        threads,
        signals,
        running: activeQuery.data,
        waiting: waitingQuery.data,
        awaitingInput,
        runningSubagentParents: runningSubagentParentIDs(liveThreads, activeQuery.data),
      }),
    [activeQuery.data, waitingQuery.data, awaitingInput, liveThreads, threads, signals]
  )

  return {
    ...summary,
    pending: enabled && (threadsQuery.isPending || signalsPending || permissions.pending),
  }
}

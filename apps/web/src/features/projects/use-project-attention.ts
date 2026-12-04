import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ClaraAgent, ClaraProject } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { useAgentsForHarnessDetails } from '@/features/catalog/use-catalog'
import { useWorkspacePendingPermissions } from '@/features/chat/use-permissions'
import { isSnoozedSession } from '@/features/sessions/session-snooze'
import { useSessionMailboxSignals } from '@/features/sessions/use-session-mailbox'
import { useActiveSessions } from '@/features/sessions/use-sessions'
import {
  countRunningSubagentSessions,
  filterProjectAttentionSessions,
  PROJECT_ATTENTION_FETCH_LIMIT,
  PROJECT_ATTENTION_PROBE_LIMIT,
  summarizeProjectAttention,
} from '@/features/projects/project-attention'

/**
 * Keep an inactive project's badge current without mounting its whole sidebar.
 * The probe rides the existing `sessions` invalidation root so live events
 * refresh it, and permissions rely on events instead of polling.
 */
export function useProjectAttention(project: ClaraProject, enabled: boolean) {
  const { client } = useClaraConnection()
  const hasWorkspace = project.workspaces.some((workspace) => workspace.linked)
  const sessionsQuery = useQuery({
    // A fourth segment keeps the probe apart from a title search named "attention".
    queryKey: [...queryKeys.sessions(project.id), 'attention', 'probe'],
    queryFn: () =>
      client!.session.list({
        project: project.id,
        archived: false,
        limit: PROJECT_ATTENTION_FETCH_LIMIT,
      }),
    enabled: Boolean(client) && enabled && hasWorkspace,
    staleTime: 10_000,
  })
  const fetchedSessions = useMemo(() => sessionsQuery.data?.data ?? [], [sessionsQuery.data])
  const childHarnessIDs = useMemo(
    () =>
      fetchedSessions.flatMap((session) =>
        session.parentID && session.harnessID ? [session.harnessID] : []
      ),
    [fetchedSessions]
  )
  const agentsByHarness = useAgentsForHarnessDetails(childHarnessIDs)
  const agentCatalogs = useMemo(() => {
    const catalogs = new Map<string, readonly ClaraAgent[] | undefined>()
    for (const [harnessID, catalog] of agentsByHarness) {
      catalogs.set(harnessID, catalog.data)
    }
    return catalogs
  }, [agentsByHarness])
  const liveSessions = useMemo(
    () => fetchedSessions.filter((session) => !isSnoozedSession(session)),
    [fetchedSessions]
  )
  const sessions = useMemo(
    () =>
      filterProjectAttentionSessions(liveSessions, agentCatalogs).slice(
        0,
        PROJECT_ATTENTION_PROBE_LIMIT
      ),
    [agentCatalogs, liveSessions]
  )
  const activeQuery = useActiveSessions()
  const permissions = useWorkspacePendingPermissions(project.workspaces, {
    refetchInterval: false,
  })
  const { signals, pending: signalsPending } = useSessionMailboxSignals(enabled ? sessions : [])
  const awaitingInput = useMemo(
    () => new Set(permissions.requests.map((request) => request.sessionID)),
    [permissions.requests]
  )
  const summary = useMemo(
    () =>
      summarizeProjectAttention({
        sessions,
        signals,
        running: activeQuery.data,
        awaitingInput,
        runningSubagents: countRunningSubagentSessions(
          liveSessions,
          agentCatalogs,
          activeQuery.data
        ),
      }),
    [activeQuery.data, agentCatalogs, awaitingInput, liveSessions, sessions, signals]
  )

  return {
    ...summary,
    pending: enabled && (sessionsQuery.isPending || signalsPending || permissions.pending),
  }
}

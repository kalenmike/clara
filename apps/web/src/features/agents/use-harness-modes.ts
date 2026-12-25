import type {
  ClaraHarnessConnection,
  ClaraThread,
  ClaraThreadModeOption,
} from '@clara/api-contract'
import { useAgents } from '@/features/catalog/use-catalog'
import { agentPickerStatus, type AgentPickerStatus } from '@/features/agents/agent-picker-status'
import { primaryAgents, subagents } from '@/features/agents/default-agent'
import { COMMON_MODES } from '@/features/agents/pending-mode'
import { useThreadModes } from '@/features/chat/use-chat'
import { harnessLacks } from '@/features/harness/capabilities'
import { latestThreadForHarness } from '@/features/projects/project-locations'
import { useThreads } from '@/features/threads/use-threads'

/**
 * The modes, agents, and subagents of one harness. Modes are only served per
 * thread, so a draft moving to another harness reads them from the newest
 * thread there, and falls back to Plan and Act when there is none.
 */
export function useHarnessModes(
  thread: ClaraThread | undefined,
  harnessID: string | undefined,
  /** The connection behind `harnessID`; undefined while it is not known. */
  harness: Pick<ClaraHarnessConnection, 'capabilities'> | undefined
) {
  // A harness without agents has no modes either, so an empty list is not a failure.
  const supported = !harnessLacks(harness, 'catalog.agents')
  const away = Boolean(thread?.harnessID && harnessID !== thread.harnessID)
  const threadsQuery = useThreads(thread?.spaceID ?? null, '', away && supported)
  const threads = threadsQuery.data?.data ?? []
  const source = !away
    ? thread
    : (latestThreadForHarness(
        threads.filter((item) => item.projectID === thread?.projectID),
        harnessID
      ) ?? latestThreadForHarness(threads, harnessID))
  const agentsQuery = useAgents(harnessID)
  const modesQuery = useThreadModes(source?.id ?? '', supported)

  const searching = away && threadsQuery.isPending
  const waiting = supported && (searching || (source !== undefined && modesQuery.isPending))
  const reported: readonly ClaraThreadModeOption[] = modesQuery.data?.options ?? []
  const modes = supported && away && !waiting && reported.length === 0 ? COMMON_MODES : reported
  const primary = supported && modes.length === 0 ? primaryAgents(agentsQuery.data) : []

  const status: AgentPickerStatus =
    !supported || modes.length > 0
      ? 'ready'
      : waiting && primary.length === 0
        ? 'loading'
        : agentPickerStatus(agentsQuery)
  const refreshing = agentsQuery.isFetching || modesQuery.isFetching

  return {
    status,
    groupLabel: modesQuery.data?.groupLabel ?? 'Mode',
    modes,
    /** Selectable agents, for a harness that reports no modes. */
    primary,
    delegated: subagents(agentsQuery.data ?? []),
    refreshing,
    refresh: () => {
      if (refreshing) return
      void agentsQuery.refetch()
      if (source) void modesQuery.refetch()
    },
  }
}

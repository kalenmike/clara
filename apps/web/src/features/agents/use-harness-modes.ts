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
import { harnessLacks, harnessSupports } from '@/features/harness/capabilities'
import { latestThreadForHarness } from '@/features/projects/project-locations'
import { isLocalDraftID } from '@/features/threads/local-drafts'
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
  const agentsSupported = !harnessLacks(harness, 'catalog.agents')
  const modesSupported =
    harnessSupports(harness, 'threads.mode') ||
    (agentsSupported && !harnessLacks(harness, 'threads.mode'))
  const away = Boolean(thread?.harnessID && harnessID !== thread.harnessID)
  const threadsQuery = useThreads(thread?.spaceID ?? null, '', away && modesSupported)
  const threads = threadsQuery.data?.data ?? []
  const source = !away
    ? thread
    : (latestThreadForHarness(
        threads.filter((item) => item.projectID === thread?.projectID),
        harnessID
      ) ?? latestThreadForHarness(threads, harnessID))
  const agentsQuery = useAgents(harnessID, agentsSupported)
  const modesQuery = useThreadModes(source?.id ?? '', modesSupported)

  const localSource = source !== undefined && isLocalDraftID(source.id)
  const searching = away && threadsQuery.isPending
  const waiting =
    modesSupported && (searching || (source !== undefined && !localSource && modesQuery.isPending))
  const reported: readonly ClaraThreadModeOption[] = modesQuery.data?.options ?? []
  const modes =
    modesSupported && (away || localSource) && !waiting && reported.length === 0
      ? COMMON_MODES
      : reported
  const primary = agentsSupported && modes.length === 0 ? primaryAgents(agentsQuery.data) : []

  const status: AgentPickerStatus =
    modes.length > 0
      ? 'ready'
      : waiting && primary.length === 0
        ? 'loading'
        : agentsSupported
          ? agentPickerStatus(agentsQuery)
          : 'ready'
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
      if (agentsSupported) void agentsQuery.refetch()
      if (source && modesSupported) void modesQuery.refetch()
    },
  }
}

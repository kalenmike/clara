import type { QueryClient } from '@tanstack/react-query'
import type { ClaraSession, ClaraSpace } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { isSubagentSession } from '@clara/shared-types'
import { isArchivedSession } from '@/features/sessions/session-archive'
import { getSessionInfo } from '@/features/sessions/session-cache'
import { loadSessionMailboxSignals } from '@/features/sessions/session-mailbox-signals'
import { isSnoozedSession } from '@/features/sessions/session-snooze'
import { resolveAttentionKind, type AttentionKind } from './attention'

export type SessionAttention = {
  kind: AttentionKind
  session: ClaraSession
}

/**
 * Re-read the mailbox signals for a session that just finished. Live events are
 * the trigger; this decides which of the four Inbox states the session is in.
 */
export async function loadSessionAttention(
  client: ClaraClient,
  queryClient: QueryClient,
  sessionID: string
): Promise<SessionAttention | null> {
  const session = await getSessionInfo(client, queryClient, sessionID)
  if (isArchivedSession(session) || isSnoozedSession(session)) return null

  const signals = await loadSessionMailboxSignals(client, sessionID, session.time.updated)
  const kind = resolveAttentionKind(signals ?? undefined, session.agent, false)
  return kind ? { kind, session } : null
}

/**
 * Delegated sub-agent runs return to the session that spawned them, so they
 * never raise an alert of their own. The agent catalog is shared with the
 * sidebar through the query cache.
 */
export async function isSubagentRun(
  client: ClaraClient,
  queryClient: QueryClient,
  session: ClaraSession
): Promise<boolean> {
  const harnessID = session.harnessID
  if (!session.parentID || session.fork || !session.agent || !harnessID) return false

  try {
    const agents = await queryClient.fetchQuery({
      queryKey: queryKeys.agents(harnessID),
      queryFn: () => client.agent.list({ harnessID }),
      staleTime: 60_000,
    })
    return isSubagentSession(session, agents.data)
  } catch {
    // A missing catalog must not silence a real session alert.
    return false
  }
}

/**
 * Find the space that owns a session so a notification can open the right
 * route. Prefer the session's space ID, then its project, then the location's
 * directory against a project location.
 */
function spaceIDFromList(spaces: ClaraSpace[], session: ClaraSession): string | null {
  const direct = session.spaceID ? spaces.find((space) => space.id === session.spaceID) : undefined
  if (direct) return direct.id
  const byProject = session.projectID
    ? spaces.find((space) => space.projects.some((project) => project.id === session.projectID))
    : undefined
  if (byProject) return byProject.id
  const directory = session.location.directory
  return (
    spaces.find((space) =>
      space.projects.some((project) =>
        project.locations.some(
          (location) =>
            (location.canonical === directory || location.directory === directory) &&
            (!session.harnessID || location.harnessID === session.harnessID)
        )
      )
    )?.id ?? null
  )
}

export async function resolveSpaceID(
  client: ClaraClient,
  queryClient: QueryClient,
  session: ClaraSession
): Promise<string | null> {
  const cached = queryClient.getQueryData<ClaraSpace[]>(queryKeys.spaces)
  const cachedID = cached ? spaceIDFromList(cached, session) : null
  if (cachedID) return cachedID

  try {
    const spaces = await client.space.list()
    queryClient.setQueryData(queryKeys.spaces, spaces)
    return spaceIDFromList(spaces, session)
  } catch {
    return session.spaceID ?? null
  }
}

import type { QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { ClaraSession } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { isMissingDirectoryError } from '@/features/chat/location-recovery'
import { getSessionInfo } from '@/features/sessions/session-cache'
import { isArchivedSession } from '@/features/sessions/session-archive'
import { isSnoozedSession, unsnoozeMetadata } from '@/features/sessions/session-snooze'
import { readSessionWording } from '@/features/sessions/wording'

/**
 * Clear the server's archive and snooze markers before an action that
 * re-engages the agent, so the session returns to its mailbox section.
 * Best effort: the action still runs when the write fails, and the next
 * interaction retries.
 */
export async function clearSessionMailboxOnEngage(
  client: ClaraClient,
  queryClient: QueryClient,
  sessionID: string
): Promise<void> {
  let remaining = 'archived or snoozed'
  try {
    const session = await getSessionInfo(client, queryClient, sessionID)
    const archived = isArchivedSession(session)
    const snoozed = isSnoozedSession(session)
    if (!archived && !snoozed) return
    remaining = archived && snoozed ? 'archived or snoozed' : archived ? 'archived' : 'snoozed'

    const metadata = snoozed ? unsnoozeMetadata(session.metadata) : undefined
    await client.session.update({
      sessionID,
      ...(archived ? { archived: false } : {}),
      ...(metadata ? { metadata } : {}),
    })

    let next = archived ? withoutArchive(session) : session
    if (metadata) next = { ...next, metadata }
    queryClient.setQueryData(queryKeys.session(sessionID), next)
    void queryClient.invalidateQueries({ queryKey: ['sessions'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.archivedSessionsRoot })
    void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
  } catch (error) {
    // The message send that follows moves a deleted workspace and retries the
    // write later; warning about the mailbox state here would be misleading.
    if (isMissingDirectoryError(error)) return
    toast.warning(`The ${readSessionWording().lowerSingular} is still ${remaining}`)
  }
}

/** Drop the archive timestamp without changing any other session time. */
function withoutArchive(session: ClaraSession): ClaraSession {
  const time = { ...session.time }
  delete time.archived
  return { ...session, time }
}

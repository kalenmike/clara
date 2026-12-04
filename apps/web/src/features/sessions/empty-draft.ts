import type {
  ClaraProjectLocation,
  ClaraSession,
  ClaraSessionActiveOutput,
} from '@clara/api-contract'
import { sessionLocation } from '@/features/projects/project-locations'
import { isArchivedSession } from '@/features/sessions/session-archive'
import { isSnoozedSession } from '@/features/sessions/session-snooze'
import type { ClaraClient } from '@clara/sdk'

export type EmptyDraftInspection = 'empty' | 'has-content' | 'unknown'

export type DiscardResult = 'deleted' | 'kept' | 'failed'

export type InspectEmptyDraftOptions = {
  /** The cached session, when the caller already has a fresh copy. */
  session?: ClaraSession
  /** The running map, so a batch of checks does not fetch it per session. */
  running?: ClaraSessionActiveOutput
}

/**
 * Confirm that a session is still an untitled draft with nothing for the person
 * to lose: no user or assistant message, no saved or queued inbox item, no
 * pending form, and no active run.
 *
 * A form lookup failure counts as no form, matching the mailbox signals: a form
 * can only follow an assistant message, which is checked separately. Every
 * other lookup must succeed, so an unreadable session is never deleted or
 * reused.
 */
export async function inspectEmptyDraft(
  client: ClaraClient,
  sessionID: string,
  options: InspectEmptyDraftOptions = {}
): Promise<EmptyDraftInspection> {
  try {
    const session = options.session ?? (await client.session.get({ sessionID }))
    if (session.title?.trim()) return 'has-content'
    if (isArchivedSession(session) || isSnoozedSession(session)) return 'has-content'

    const running = options.running ?? (await client.session.active())
    if (running[sessionID]) return 'has-content'

    const [users, assistants, inbox, forms] = await Promise.all([
      client.message.list({ sessionID, order: 'desc', limit: 1, type: 'user' }),
      client.message.list({ sessionID, order: 'desc', limit: 1, type: 'assistant' }),
      client.session.inbox.list({ sessionID }),
      client.session.form.list({ sessionID }).catch(() => []),
    ])

    if (users.data.length > 0 || assistants.data.length > 0) return 'has-content'
    if (inbox.length > 0 || forms.length > 0) return 'has-content'
    return 'empty'
  } catch {
    return 'unknown'
  }
}

/**
 * Remove an untitled draft once the harness confirms it is empty and the view
 * is still abandoned. The newest message is often an internal selection or idle
 * note, so only user and assistant messages count as content.
 */
export async function discardEmptyDraft(
  client: ClaraClient,
  sessionID: string,
  stillAbandoned: () => boolean
): Promise<DiscardResult> {
  const inspection = await inspectEmptyDraft(client, sessionID)
  if (inspection === 'has-content') return 'kept'
  if (inspection === 'unknown') return 'failed'
  if (!stillAbandoned()) return 'kept'

  try {
    await client.session.remove({ sessionID })
    return 'deleted'
  } catch {
    return 'failed'
  }
}

/**
 * Sessions whose empty draft may be reused for a New action in the target
 * location. The recorded Clara project decides membership; when an older
 * session has none, its harness and directory must still resolve to the target.
 * Filtering before the reuse check keeps New inside the selected project.
 */
export function selectDraftScopeSessions(
  sessions: readonly ClaraSession[],
  target: ClaraProjectLocation
): ClaraSession[] {
  return sessions.filter((session) => sessionLocation(session, [target]) !== undefined)
}

/**
 * Sessions the New action can confirm as an empty draft, newest first. The list
 * is already project-scoped; the composer check keeps a thread whose saved
 * draft has not reached the harness yet out of the candidates.
 */
export function selectEmptyDraftCandidates(
  sessions: readonly ClaraSession[],
  hasLocalDraft: (sessionID: string) => boolean
): ClaraSession[] {
  return sessions
    .filter((session) => !session.title?.trim())
    .filter((session) => !isArchivedSession(session) && !isSnoozedSession(session))
    .filter((session) => !hasLocalDraft(session.id))
    .sort((a, b) => b.time.updated - a.time.updated)
}

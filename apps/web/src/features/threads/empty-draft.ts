import type {
  ClaraProjectLocation,
  ClaraThread,
  ClaraThreadActiveOutput,
} from '@clara/api-contract'
import { threadLocation } from '@/features/projects/project-locations'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import type { ClaraClient } from '@clara/sdk'

export type EmptyDraftInspection = 'empty' | 'has-content' | 'unknown'

export type DiscardResult = 'deleted' | 'kept' | 'failed'

export type InspectEmptyDraftOptions = {
  /** The cached thread, when the caller already has a fresh copy. */
  thread?: ClaraThread
  /** The running map, so a batch of checks does not fetch it per thread. */
  running?: ClaraThreadActiveOutput
}

/**
 * Confirm that a thread is still an untitled draft with nothing for the person
 * to lose: no user or assistant message, no saved or queued inbox item, no
 * pending form, and no active run.
 *
 * A form lookup failure counts as no form, matching the mailbox signals: a form
 * can only follow an assistant message, which is checked separately. Every
 * other lookup must succeed, so an unreadable thread is never deleted or
 * reused.
 */
export async function inspectEmptyDraft(
  client: ClaraClient,
  threadID: string,
  options: InspectEmptyDraftOptions = {}
): Promise<EmptyDraftInspection> {
  try {
    const thread = options.thread ?? (await client.thread.get({ threadID }))
    if (thread.title?.trim()) return 'has-content'
    if (isArchivedThread(thread) || isSnoozedThread(thread)) return 'has-content'

    const running = options.running ?? (await client.thread.active())
    if (running[threadID]) return 'has-content'

    const [users, assistants, inbox, forms] = await Promise.all([
      client.message.list({ threadID, order: 'desc', limit: 1, type: 'user' }),
      client.message.list({ threadID, order: 'desc', limit: 1, type: 'assistant' }),
      client.thread.inbox.list({ threadID }),
      client.thread.form.list({ threadID }).catch(() => []),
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
  threadID: string,
  stillAbandoned: () => boolean
): Promise<DiscardResult> {
  const inspection = await inspectEmptyDraft(client, threadID)
  if (inspection === 'has-content') return 'kept'
  if (inspection === 'unknown') return 'failed'
  if (!stillAbandoned()) return 'kept'

  try {
    await client.thread.remove({ threadID })
    return 'deleted'
  } catch {
    return 'failed'
  }
}

/**
 * Threads whose empty draft may be reused for a New action in the target
 * location. The recorded Clara project decides membership; when an older
 * thread has none, its harness and directory must still resolve to the target.
 * Filtering before the reuse check keeps New inside the selected project, and
 * `siblings` keeps it in the target folder when the project has several.
 */
export function selectDraftScopeThreads(
  threads: readonly ClaraThread[],
  target: ClaraProjectLocation,
  siblings: readonly ClaraProjectLocation[] = [target]
): ClaraThread[] {
  return threads.filter((thread) => threadLocation(thread, siblings)?.id === target.id)
}

/**
 * Threads the New action can confirm as an empty draft, newest first. The list
 * is already project-scoped; the composer check keeps a thread whose saved
 * draft has not reached the harness yet out of the candidates.
 */
export function selectEmptyDraftCandidates(
  threads: readonly ClaraThread[],
  hasLocalDraft: (threadID: string) => boolean
): ClaraThread[] {
  return threads
    .filter((thread) => !thread.title?.trim())
    .filter((thread) => !isArchivedThread(thread) && !isSnoozedThread(thread))
    .filter((thread) => !hasLocalDraft(thread.id))
    .sort((a, b) => b.time.updated - a.time.updated)
}

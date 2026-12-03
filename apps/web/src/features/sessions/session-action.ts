import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { ClaraSession } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { runWithConcurrencySettled } from '@/lib/concurrency'
import { snoozeMetadata } from './session-snooze'

export type SessionAction = 'snooze' | 'archive' | 'delete'

export type SessionActionResult = {
  completed: string[]
  failed: Array<{ session: ClaraSession; error: unknown }>
}

export type SessionActionOutcomeCopy = {
  tone: 'success' | 'error'
  title: string
  description?: string
}

export const SESSION_ACTION_CONCURRENCY = 4

const ACTION_COPY: Record<SessionAction, { past: string; present: string; pending: string }> = {
  snooze: { past: 'Snoozed', present: 'snooze', pending: 'Snoozing…' },
  archive: { past: 'Archived', present: 'archive', pending: 'Archiving…' },
  delete: { past: 'Deleted', present: 'delete', pending: 'Deleting…' },
}

/** The present-tense verb used in error copy for a batch action. */
export function sessionActionVerb(action: SessionAction): string {
  return ACTION_COPY[action].present
}

/** The busy label shown on a batch action's confirmation button. */
export function sessionActionPendingLabel(action: SessionAction): string {
  return ACTION_COPY[action].pending
}

async function runOne(
  client: ClaraClient,
  action: SessionAction,
  session: ClaraSession
): Promise<void> {
  switch (action) {
    case 'snooze':
      await client.session.update({
        sessionID: session.id,
        metadata: snoozeMetadata(session.metadata),
      })
      return
    case 'archive':
      await client.session.update({ sessionID: session.id, archived: true })
      return
    case 'delete':
      await client.session.remove({ sessionID: session.id })
  }
}

/** Run one action per session with four concurrent writes and keep every result. */
export async function runSessionAction(
  client: ClaraClient,
  action: SessionAction,
  sessions: readonly ClaraSession[]
): Promise<SessionActionResult> {
  const settled = await runWithConcurrencySettled(sessions, SESSION_ACTION_CONCURRENCY, (session) =>
    runOne(client, action, session)
  )

  const completed: string[] = []
  const failed: SessionActionResult['failed'] = []

  settled.forEach((result) => {
    if (result.status === 'fulfilled') completed.push(result.item.id)
    else failed.push({ session: result.item, error: result.reason })
  })

  return { completed, failed }
}

/** Invalidate the list once and each successfully changed session's query. */
export async function invalidateSessionAction(
  queryClient: QueryClient,
  result: SessionActionResult
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['sessions'] })
  await queryClient.invalidateQueries({ queryKey: queryKeys.archivedSessionsRoot })
  await Promise.all(
    result.completed.map((sessionID) =>
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
    )
  )
}

/** Build a short failure description, naming at most three sessions. */
export function describeFailedSessions(
  failed: SessionActionResult['failed'],
  lowerSingular: string
): string {
  const names = failed.map(({ session }) => {
    const title = session.title?.trim()
    return title || `Untitled ${lowerSingular}`
  })

  const shown = names.slice(0, 3)
  const remaining = names.length - shown.length

  if (shown.length === 0) return ''
  if (remaining > 0) return `${shown.join(', ')} and ${remaining} more`
  if (shown.length === 1) return shown[0]!
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

/** Build the result toast copy, or null when nothing was attempted. */
export function describeSessionActionOutcome(
  action: SessionAction,
  result: SessionActionResult,
  wording: { lowerSingular: string; lowerPlural: string }
): SessionActionOutcomeCopy | null {
  const completed = result.completed.length
  const failed = result.failed.length
  if (completed === 0 && failed === 0) return null

  const { past, present } = ACTION_COPY[action]
  const completedNoun = completed === 1 ? wording.lowerSingular : wording.lowerPlural
  const failedNoun = failed === 1 ? wording.lowerSingular : wording.lowerPlural

  if (failed === 0) {
    return { tone: 'success', title: `${past} ${completed} ${completedNoun}` }
  }

  const description = describeFailedSessions(result.failed, wording.lowerSingular)
  const title =
    completed === 0
      ? `Could not ${present} ${failed} ${failedNoun}`
      : `${past} ${completed} ${completedNoun} and failed to ${present} ${failed} ${failedNoun}`

  return description ? { tone: 'error', title, description } : { tone: 'error', title }
}

export type SessionActionInput = {
  action: SessionAction
  sessions: readonly ClaraSession[]
}

export function useSessionAction() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ action, sessions }: SessionActionInput) => {
      const result = await runSessionAction(client!, action, sessions)
      await invalidateSessionAction(queryClient, result)
      return result
    },
  })
}

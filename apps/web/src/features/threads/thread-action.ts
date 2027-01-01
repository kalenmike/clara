import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { runWithConcurrencySettled } from '@/lib/concurrency'
import { errorMessage } from '@/lib/errors'
import { clearLocalDraft, isLocalDraftID } from './local-drafts'
import { snoozeMetadata } from './thread-snooze'

export type ThreadAction = 'snooze' | 'archive' | 'delete'

/** Actions written one thread at a time; archiving sends one batch instead. */
export type ThreadWriteAction = Exclude<ThreadAction, 'archive'>

export type ThreadActionResult = {
  completed: string[]
  failed: Array<{ thread: ClaraThread; error: unknown }>
}

export type ThreadActionOutcomeCopy = {
  tone: 'success' | 'error'
  title: string
  description?: string
}

export const THREAD_ACTION_CONCURRENCY = 4

const ACTION_COPY: Record<ThreadAction, { past: string; present: string; pending: string }> = {
  snooze: { past: 'Snoozed', present: 'snooze', pending: 'Snoozing…' },
  archive: { past: 'Archived', present: 'archive', pending: 'Archiving…' },
  delete: { past: 'Deleted', present: 'delete', pending: 'Deleting…' },
}

/** The present-tense verb used in error copy for a batch action. */
function threadActionVerb(action: ThreadAction): string {
  return ACTION_COPY[action].present
}

/** The busy label shown on a batch action's confirmation button. */
export function threadActionPendingLabel(action: ThreadAction): string {
  return ACTION_COPY[action].pending
}

async function runOne(
  client: ClaraClient,
  action: ThreadWriteAction,
  thread: ClaraThread
): Promise<void> {
  if (isLocalDraftID(thread.id)) {
    if (action === 'delete') {
      clearLocalDraft(thread.id)
      return
    }
    throw new Error('Local drafts only support delete')
  }
  switch (action) {
    case 'snooze':
      await client.thread.update({
        threadID: thread.id,
        metadata: snoozeMetadata(thread.metadata),
      })
      return
    case 'delete':
      await client.thread.remove({ threadID: thread.id })
  }
}

/** Run one action per thread with four concurrent writes and keep every result. */
export async function runThreadAction(
  client: ClaraClient,
  action: ThreadWriteAction,
  threads: readonly ClaraThread[]
): Promise<ThreadActionResult> {
  const settled = await runWithConcurrencySettled(threads, THREAD_ACTION_CONCURRENCY, (thread) =>
    runOne(client, action, thread)
  )

  const completed: string[] = []
  const failed: ThreadActionResult['failed'] = []

  settled.forEach((result) => {
    if (result.status === 'fulfilled') completed.push(result.item.id)
    else failed.push({ thread: result.item, error: result.reason })
  })

  return { completed, failed }
}

/**
 * Invalidate the lists once and each successfully changed thread's query. The
 * archived list goes first: a newly archived thread must be in it before the
 * active list drops the row, or the row would vanish between the two reads.
 */
export async function invalidateThreadAction(
  queryClient: QueryClient,
  result: ThreadActionResult
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
  await queryClient.invalidateQueries({ queryKey: ['threads'] })
  await Promise.all(
    result.completed
      .filter((threadID) => !isLocalDraftID(threadID))
      .map((threadID) => queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) }))
  )
}

/** Build a short failure description, naming at most three threads. */
export function describeFailedThreads(failed: ThreadActionResult['failed']): string {
  const names = failed.map(({ thread }) => {
    const title = thread.title?.trim()
    return title || 'Untitled thread'
  })

  const shown = names.slice(0, 3)
  const remaining = names.length - shown.length

  if (shown.length === 0) return ''
  if (remaining > 0) return `${shown.join(', ')} and ${remaining} more`
  if (shown.length === 1) return shown[0]!
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

/** Distinct underlying error messages for failed threads, in first-seen order. */
function describeFailedThreadReasons(failed: ThreadActionResult['failed']): string {
  const reasons: string[] = []
  for (const { error } of failed) {
    const reason = errorMessage(error).trim()
    if (reason && !reasons.includes(reason)) reasons.push(reason)
  }
  return reasons.join('; ')
}

/** Build a short failure description naming failed threads and why they failed. */
function describeFailedThreadsWithReasons(failed: ThreadActionResult['failed']): string {
  const names = describeFailedThreads(failed)
  if (!names) return ''
  const reasons = describeFailedThreadReasons(failed)
  return reasons ? `${names}: ${reasons}` : names
}

/** Build the result toast copy, or null when nothing was attempted. */
export function describeThreadActionOutcome(
  action: ThreadAction,
  result: ThreadActionResult
): ThreadActionOutcomeCopy | null {
  const completed = result.completed.length
  const failed = result.failed.length
  if (completed === 0 && failed === 0) return null

  const { past, present } = ACTION_COPY[action]
  const completedNoun = completed === 1 ? 'thread' : 'threads'
  const failedNoun = failed === 1 ? 'thread' : 'threads'

  if (failed === 0) {
    return { tone: 'success', title: `${past} ${completed} ${completedNoun}` }
  }

  const description = describeFailedThreadsWithReasons(result.failed)
  const title =
    completed === 0
      ? `Could not ${present} ${failed} ${failedNoun}`
      : `${past} ${completed} ${completedNoun} and failed to ${present} ${failed} ${failedNoun}`

  return description ? { tone: 'error', title, description } : { tone: 'error', title }
}

/** Build the fallback toast copy when the batch request itself rejects. */
export function describeThreadActionFailure(
  action: ThreadAction,
  threadCount: number,
  cause: unknown
): ThreadActionOutcomeCopy {
  const noun = threadCount === 1 ? 'thread' : 'threads'
  return {
    tone: 'error',
    title: `Could not ${threadActionVerb(action)} ${threadCount} ${noun}`,
    description: errorMessage(cause),
  }
}

export type ThreadActionInput = {
  action: ThreadWriteAction
  threads: readonly ClaraThread[]
}

export function useThreadAction() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ action, threads }: ThreadActionInput) => {
      const result = await runThreadAction(client!, action, threads)
      await invalidateThreadAction(queryClient, result)
      return result
    },
  })
}

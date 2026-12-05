import {
  assistantHasFailed,
  isFinishedPlanReply,
  resolveAttentionKind,
  type AttentionKind,
  type ThreadMailboxSignals,
} from '@clara/shared-types'
import type { ClaraThread } from '@clara/api-contract'
import type { HarnessRequest } from '../harness/types.ts'
import { getThread, listForms, listRecentMessages } from './harness.ts'

export type ThreadAttention = {
  kind: AttentionKind
  thread: ClaraThread
}

export function isArchivedThread(thread: ClaraThread): boolean {
  return thread.time.archived != null
}

export function isSnoozedThread(thread: ClaraThread): boolean {
  return thread.metadata?.snoozed === true
}

/**
 * The hub mirrors the web's mailbox signals so a push and the sidebar agree
 * on why a thread needs the person.
 */
export async function loadThreadSignals(
  client: HarnessRequest,
  threadID: string
): Promise<ThreadMailboxSignals> {
  const [users, assistants, forms] = await Promise.all([
    listRecentMessages(client, threadID, 'user'),
    listRecentMessages(client, threadID, 'assistant'),
    listForms(client, threadID),
  ])

  const lastUser = users[0]
  const lastAssistant = assistants[0]
  const last: ThreadMailboxSignals['last'] =
    !lastUser && !lastAssistant
      ? 'none'
      : lastAssistant && (!lastUser || lastAssistant.time.created >= lastUser.time.created)
        ? 'assistant'
        : 'user'

  const assistantLast =
    last === 'assistant' && lastAssistant?.type === 'assistant' ? lastAssistant : undefined

  return {
    last,
    awaitingInput: forms.length > 0,
    lastError: Boolean(assistantLast && assistantHasFailed(assistantLast)),
    planReply: Boolean(assistantLast && isFinishedPlanReply(assistantLast)),
  }
}

export async function loadThreadAttention(
  client: HarnessRequest,
  threadID: string
): Promise<ThreadAttention | null> {
  const thread = await getThread(client, threadID)
  if (!thread || isArchivedThread(thread) || isSnoozedThread(thread)) return null

  const signals = await loadThreadSignals(client, threadID)
  const mode = thread.mode?.kind ?? (thread.agent === 'plan' ? 'plan' : 'act')
  const kind = resolveAttentionKind(signals, mode, false)
  return kind ? { kind, thread } : null
}

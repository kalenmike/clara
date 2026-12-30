import { useMemo } from 'react'
import type { ClaraThreadInboxUser } from '@clara/api-contract'
import { composerMenuMode, type ComposerMenuMode } from '@/features/chat/composer-menu'
import { findPlanReadyReply } from '@/features/chat/plan-ready'
import { threadModeOf } from '@/features/chat/thread-mode'
import { inboxDraftToMessage, mergeThreadMessages } from '@/features/chat/thread-messages'
import { useChatSnapshot, useThreadInbox, useThreadMessages } from '@/features/chat/use-chat'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { useThread } from '@/features/threads/use-threads'
import { withoutRevertedMessages } from '@/features/chat/thread-revert'

/**
 * Thread data for the composer window. It is deliberately independent of the
 * route so an open composer keeps reading the thread it was opened for.
 */
export function useComposerTarget(threadID: string) {
  const threadQuery = useThread(threadID || null)
  const snapshot = useChatSnapshot(threadID)
  const messagesQuery = useThreadMessages(threadID)
  const inboxQuery = useThreadInbox(threadID)
  const thread = threadQuery.data

  const pendingDrafts = useMemo(
    () =>
      (inboxQuery.data ?? []).filter((item): item is ClaraThreadInboxUser => item.type === 'user'),
    [inboxQuery.data]
  )

  const drafts = useMemo(
    () => [...snapshot.sent, ...pendingDrafts.map(inboxDraftToMessage)],
    [pendingDrafts, snapshot.sent]
  )
  const messages = useMemo(
    () =>
      withoutRevertedMessages(
        mergeThreadMessages(snapshot.messages, messagesQuery.data?.messages ?? [], drafts),
        thread?.revert
      ),
    [drafts, messagesQuery.data?.messages, thread?.revert, snapshot.messages]
  )

  const busy = snapshot.status.type !== 'idle'
  const ready = snapshot.messages.length > 0 || messagesQuery.isSuccess
  const empty = useMemo(
    () => !messages.some((message) => message.type === 'user' || message.type === 'assistant'),
    [messages]
  )
  const hasAssistant = useMemo(
    () => messages.some((message) => message.type === 'assistant'),
    [messages]
  )
  const menuMode: ComposerMenuMode = composerMenuMode({ ready, busy, hasAssistant })
  const planReady = useMemo(
    () =>
      thread && !isArchivedThread(thread)
        ? findPlanReadyReply(messages, threadModeOf(thread).kind, busy) !== undefined
        : false,
    [busy, messages, thread]
  )

  return {
    thread,
    threadQuery,
    snapshot,
    directory: thread?.location.directory,
    busy,
    ready,
    empty,
    menuMode,
    planReady,
    // A failed background refetch keeps the cached thread, so only a thread that
    // never loaded blocks sending, along with one its harness only lets us read.
    disabled: (threadQuery.isError && !thread) || thread?.readOnly === true,
  }
}

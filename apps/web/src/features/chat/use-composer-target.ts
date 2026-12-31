import { useCallback, useMemo } from 'react'
import type { ClaraThreadInboxUser } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { composerMenuMode, type ComposerMenuMode } from '@/features/chat/composer-menu'
import { findPlanReadyReply } from '@/features/chat/plan-ready'
import { threadModeOf } from '@/features/chat/thread-mode'
import { inboxDraftToMessage, mergeThreadMessages } from '@/features/chat/thread-messages'
import {
  selectChatBusy,
  useChatSelector,
  useThreadInbox,
  useThreadMessages,
} from '@/features/chat/use-chat'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { localDraftToThread } from '@/features/threads/local-drafts'
import { useLocalDraft } from '@/features/threads/use-local-drafts'
import { useThread } from '@/features/threads/use-threads'
import { withoutRevertedMessages } from '@/features/chat/thread-revert'
import { shallowEqual } from '@/hooks/use-stable'

const selectHasMessages = (snapshot: ChatSnapshot) => snapshot.messages.length > 0

/**
 * Thread data for the composer window. It is deliberately independent of the
 * route so an open composer keeps reading the thread it was opened for.
 *
 * The composer reads a few facts about the transcript, not the transcript. It
 * selects those facts from the chat store, so text streaming into a reply does
 * not render the composer again.
 */
export function useComposerTarget(threadID: string) {
  const localDraft = useLocalDraft(threadID)
  const threadQuery = useThread(threadID || null)
  const messagesQuery = useThreadMessages(threadID)
  const inboxQuery = useThreadInbox(threadID)
  const thread = localDraft ? localDraftToThread(localDraft) : threadQuery.data
  const busy = useChatSelector(threadID, selectChatBusy)
  const hasLiveMessages = useChatSelector(threadID, selectHasMessages)

  const pendingDrafts = useMemo(
    () =>
      (inboxQuery.data ?? [])
        .filter((item): item is ClaraThreadInboxUser => item.type === 'user')
        .map(inboxDraftToMessage),
    [inboxQuery.data]
  )
  const history = messagesQuery.data?.messages
  const revert = thread?.revert
  const planMode = thread && !isArchivedThread(thread) ? threadModeOf(thread).kind : undefined
  const selectTranscript = useCallback(
    (snapshot: ChatSnapshot) => {
      const messages = withoutRevertedMessages(
        mergeThreadMessages(snapshot.messages, history ?? [], [...snapshot.sent, ...pendingDrafts]),
        revert
      )
      return {
        empty: !messages.some((message) => message.type === 'user' || message.type === 'assistant'),
        hasAssistant: messages.some((message) => message.type === 'assistant'),
        planReady:
          planMode !== undefined &&
          findPlanReadyReply(messages, planMode, selectChatBusy(snapshot)) !== undefined,
      }
    },
    [history, pendingDrafts, planMode, revert]
  )
  const { empty, hasAssistant, planReady } = useChatSelector(
    threadID,
    selectTranscript,
    shallowEqual
  )

  const ready = localDraft !== undefined || hasLiveMessages || messagesQuery.isSuccess
  const menuMode: ComposerMenuMode = localDraft
    ? 'draft'
    : composerMenuMode({ ready, busy, hasAssistant })

  return {
    thread,
    threadQuery,
    directory: thread?.location.directory,
    busy,
    ready,
    empty: localDraft ? true : empty,
    menuMode,
    planReady: localDraft ? false : planReady,
    // A failed background refetch keeps the cached thread, so only a thread that
    // never loaded blocks sending, along with one its harness only lets us read.
    disabled: localDraft ? false : (threadQuery.isError && !thread) || thread?.readOnly === true,
  }
}

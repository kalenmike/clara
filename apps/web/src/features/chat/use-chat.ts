import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  ClaraJsonValue,
  ClaraThread,
  ClaraThreadMessage,
  ClaraThreadMessagesHistory,
  ClaraThreadModes,
} from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
export type PromptFile = {
  uri: string
  name?: string
  description?: string
}
import { saveLastMode } from '@/features/agents/default-mode'
import { chatStore, type ChatSnapshot } from '@clara/sdk'
import { withLocationRecovery } from '@/features/chat/location-recovery'
import type { OlderPageResult } from '@/features/chat/history-fill'
import { historyRefetchInterval } from '@/features/chat/history-state'
import { fetchOlderHistoryPage, MESSAGE_PAGE_SIZE } from '@/features/chat/thread-history'
import { clearThreadMailboxOnEngage } from '@/features/threads/engage'
import { isLocalDraftID } from '@/features/threads/local-drafts'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

type ThreadMessagesPage = {
  messages: ClaraThreadMessage[]
  nextCursor: string | null
  history?: ClaraThreadMessagesHistory
}

export function useChatSnapshot(threadID: string): ChatSnapshot {
  const subscribe = useCallback(
    (listener: () => void) => chatStore.subscribe(threadID, listener),
    [threadID]
  )
  const getSnapshot = useCallback(() => chatStore.getSnapshot(threadID), [threadID])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/**
 * Subscribe to one slice of a thread's chat state. The component renders again
 * only when the selected value changes, so a streamed token does not reach a
 * reader that only wants the run status.
 *
 * Pass a selector with a stable identity. It must return a primitive, a value
 * taken from the snapshot, or a new value together with `isEqual`.
 */
export function useChatSelector<T>(
  threadID: string,
  selector: (snapshot: ChatSnapshot) => T,
  isEqual: (previous: T, next: T) => boolean = Object.is
): T {
  const cache = useRef<{
    snapshot: ChatSnapshot
    selector: (snapshot: ChatSnapshot) => T
    value: T
  } | null>(null)
  const subscribe = useCallback(
    (listener: () => void) => chatStore.subscribe(threadID, listener),
    [threadID]
  )
  const getSelection = useCallback(() => {
    const snapshot = chatStore.getSnapshot(threadID)
    const cached = cache.current
    if (cached && cached.snapshot === snapshot && cached.selector === selector) return cached.value
    const next = selector(snapshot)
    const value = cached && isEqual(cached.value, next) ? cached.value : next
    cache.current = { snapshot, selector, value }
    return value
  }, [isEqual, selector, threadID])
  return useSyncExternalStore(subscribe, getSelection, getSelection)
}

export const selectChatBusy = (snapshot: ChatSnapshot) => snapshot.status.type !== 'idle'

export function useThreadMessages(threadID: string) {
  const { client } = useClaraConnection()
  const [loadingOlder, setLoadingOlder] = useState(false)
  const loading = useRef<string | null>(null)
  const query = useQuery({
    queryKey: queryKeys.messages(threadID),
    queryFn: async (): Promise<ThreadMessagesPage> => {
      const result = await client!.message.list({
        threadID,
        order: 'desc',
        limit: MESSAGE_PAGE_SIZE,
      })
      return {
        messages: [...result.data].reverse(),
        nextCursor: result.data.length >= MESSAGE_PAGE_SIZE ? (result.cursor.next ?? null) : null,
        ...(result.history ? { history: result.history } : {}),
      }
    },
    enabled: Boolean(client && threadID && !isLocalDraftID(threadID)),
    // A newly enabled hub may still be importing this thread. The read stays
    // log-only; poll briefly for the committed transcript, then leave a manual
    // Refresh in control instead of refetching forever.
    refetchInterval: (query) =>
      historyRefetchInterval(query.state.data?.history, query.state.dataUpdateCount),
  })

  useEffect(() => {
    if (!query.data) return
    chatStore.hydrate(threadID, query.data.messages, query.data.nextCursor)
  }, [query.data, threadID])

  useEffect(() => {
    loading.current = null
    setLoadingOlder(false)
  }, [threadID])

  const loadOlder = useCallback(async (): Promise<OlderPageResult> => {
    if (!client) return 'exhausted'
    if (loading.current === threadID) return 'busy'
    const { cursor, generation } = chatStore.getOlderPage(threadID)
    if (!cursor) return 'exhausted'

    loading.current = threadID
    setLoadingOlder(true)
    try {
      const page = await fetchOlderHistoryPage(client, threadID, cursor)
      chatStore.prependOlder(threadID, page.messages, page.nextCursor, generation)
      return 'loaded'
    } catch {
      toast.error('Could not load earlier messages')
      return 'failed'
    } finally {
      if (loading.current === threadID) {
        loading.current = null
        setLoadingOlder(false)
      }
    }
  }, [client, threadID])

  return { ...query, loadOlder, loadingOlder }
}

export function useThreadInbox(threadID: string) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.threadInbox(threadID),
    queryFn: () => client!.thread.inbox.list({ threadID }),
    enabled: Boolean(client && threadID && !isLocalDraftID(threadID)),
  })
}

export function useSendPrompt(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: {
      text: string
      files?: PromptFile[]
      delivery?: 'steer' | 'queue'
      resume?: boolean
      /** The real hub thread when a local draft is materialized by the caller. */
      threadID?: string
    }) => {
      const targetID = input.threadID ?? threadID
      await clearThreadMailboxOnEngage(client!, queryClient, targetID)
      const sent = await withLocationRecovery(
        { client: client!, queryClient, threadID: targetID },
        () =>
          client!.thread.prompt({
            threadID: targetID,
            text: input.text,
            files: input.files,
            delivery: input.delivery,
            resume: input.resume,
          })
      )
      // Show the prompt before the capture log catches up. The transcript
      // replaces this pending entry once the harness assigns the same ID.
      chatStore.deliverUser(targetID, sent)
      return sent
    },
    onSuccess: (_data, input) => {
      const targetID = input.threadID ?? threadID
      window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages(targetID) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.threadInbox(targetID) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.threadMailbox(targetID) })
        void queryClient.invalidateQueries({ queryKey: ['threads'] })
      }, 200)
    },
  })
}

export function useCancelInbox(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (inboxID: string) => client!.thread.inbox.cancel({ threadID, inboxID }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.threadInbox(threadID) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.threadMailbox(threadID) })
    },
  })
}

/**
 * Record a non-user input that may start or steer the agent. Synthetic input
 * keeps the transcript free of fake user prompts while still reaching the
 * model, and `description` is a free UI label that is never sent to the model.
 */
export function useSendSynthetic(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: {
      text: string
      description?: string
      metadata?: Record<string, ClaraJsonValue>
      delivery?: 'steer' | 'queue'
      resume?: boolean
    }) => {
      await clearThreadMailboxOnEngage(client!, queryClient, threadID)
      return withLocationRecovery({ client: client!, queryClient, threadID }, () =>
        client!.thread.synthetic({
          threadID,
          text: input.text,
          description: input.description,
          metadata: input.metadata,
          delivery: input.delivery,
          resume: input.resume,
        })
      )
    },
    onSuccess: () => {
      window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages(threadID) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.threadInbox(threadID) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.threadMailbox(threadID) })
        void queryClient.invalidateQueries({ queryKey: ['threads'] })
      }, 200)
    },
  })
}

export function useSaveDraft(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: {
      text: string
      files?: PromptFile[]
      title?: string
      threadID?: string
    }) => {
      const targetID = input.threadID ?? threadID
      await clearThreadMailboxOnEngage(client!, queryClient, targetID)
      await withLocationRecovery({ client: client!, queryClient, threadID: targetID }, () =>
        client!.thread.prompt({
          threadID: targetID,
          text: input.text,
          files: input.files,
          resume: false,
        })
      )

      let titleUpdated = true
      if (input.title) {
        try {
          await client!.thread.update({ threadID: targetID, title: input.title })
        } catch {
          titleUpdated = false
        }
      }

      return { titleUpdated }
    },
    onSuccess: (_data, input) => {
      const targetID = input.threadID ?? threadID
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages(targetID) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.threadInbox(targetID) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.threadMailbox(targetID) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(targetID) })
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
    },
  })
}

export function useRunCommand(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: {
      name: string
      text: string
      files?: PromptFile[]
      delivery?: 'steer' | 'queue'
      threadID?: string
    }) => {
      const targetID = input.threadID ?? threadID
      await clearThreadMailboxOnEngage(client!, queryClient, targetID)
      return withLocationRecovery({ client: client!, queryClient, threadID: targetID }, () =>
        client!.thread.command({
          threadID: targetID,
          name: input.name,
          text: input.text,
          files: input.files,
          delivery: input.delivery,
        })
      )
    },
    onSuccess: (_data, input) => {
      const targetID = input.threadID ?? threadID
      window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.messages(targetID) })
      }, 250)
    },
  })
}

export function useInterruptThread(threadID: string) {
  const { client } = useClaraConnection()
  return useMutation({
    mutationFn: () => client!.thread.interrupt({ threadID }),
  })
}

export function useSwitchAgent(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (agent: string) =>
      withLocationRecovery({ client: client!, queryClient, threadID }, () =>
        client!.thread.switchAgent({ threadID, agent })
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
    },
  })
}

export function useThreadModes(threadID: string, enabled = true) {
  const { client } = useClaraConnection()
  return useQuery<ClaraThreadModes>({
    queryKey: ['thread-modes', threadID],
    queryFn: () => client!.thread.modes({ threadID }),
    enabled: Boolean(client && threadID && enabled && !isLocalDraftID(threadID)),
    staleTime: 60_000,
  })
}

export function useSwitchMode(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { mode?: 'plan' | 'act'; optionID?: string }) =>
      withLocationRecovery({ client: client!, queryClient, threadID }, () =>
        client!.thread.switchMode({ threadID, ...input })
      ),
    onSuccess: (mode) => {
      const thread = queryClient.getQueryData<ClaraThread>(queryKeys.thread(threadID))
      saveLastMode(thread?.harnessID, mode)
      // Show the new mode at once instead of the old one until the refetch.
      if (thread) {
        queryClient.setQueryData<ClaraThread>(queryKeys.thread(threadID), { ...thread, mode })
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: ['thread-modes', threadID] })
    },
  })
}

export function useSwitchModel(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (model: { id: string; providerID: string; variant?: string }) =>
      withLocationRecovery({ client: client!, queryClient, threadID }, () =>
        client!.thread.switchModel({ threadID, model })
      ),
    onSuccess: (_, model) => {
      // Show the new model at once instead of the old one until the refetch.
      queryClient.setQueryData<ClaraThread>(
        queryKeys.thread(threadID),
        (thread) => thread && { ...thread, model }
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
      // New threads inherit the newest model for their harness.
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
    },
  })
}

export function useCompactThread(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () =>
      withLocationRecovery({ client: client!, queryClient, threadID }, () =>
        client!.thread.compact({ threadID })
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages(threadID) })
    },
  })
}

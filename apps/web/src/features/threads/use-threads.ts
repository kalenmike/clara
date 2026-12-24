import { useCallback } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraThread, ClaraThreadsResponse } from '@clara/api-contract'
import { saveLastMode } from '@/features/agents/default-mode'
import { applyPendingArchives, usePendingArchives } from '@/features/threads/pending-archive'
import { isSnoozedThread, snoozeMetadata, unsnoozeMetadata } from '@/features/threads/thread-snooze'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/** Archived rows are older and read on demand instead of with the active list. */
const ARCHIVED_THREADS_PAGE_SIZE = 20

/**
 * While a search loads, keep showing the previous result from the same Space.
 * Both list keys hold the Space at index 1, so rows never cross Spaces.
 */
function keepsPreviousRows(
  previousKey: readonly unknown[] | undefined,
  key: readonly unknown[],
  text: string
): boolean {
  return text !== '' && previousKey?.[1] === key[1]
}

export function useThreads(spaceID: string | null, search: string, enabled = true) {
  const { client } = useClaraConnection()
  const pending = usePendingArchives()
  const select = useCallback(
    (response: ClaraThreadsResponse): ClaraThreadsResponse => {
      const data = applyPendingArchives(response.data, pending)
      return data === response.data ? response : { ...response, data }
    },
    [pending]
  )
  const text = search.trim()
  const queryKey = [...queryKeys.threads(spaceID), text]
  return useQuery({
    select,
    queryKey,
    queryFn: ({ signal }) =>
      client!.thread.list(
        {
          space: spaceID ?? undefined,
          search: text || undefined,
          archived: false,
          limit: 50,
        },
        { signal }
      ),
    placeholderData: (previous, query) =>
      keepsPreviousRows(query?.queryKey, queryKey, text) ? previous : undefined,
    enabled: Boolean(client) && enabled,
  })
}

export function useArchivedThreads(spaceID: string | null, search: string, enabled = true) {
  const { client } = useClaraConnection()
  const text = search.trim()
  const queryKey = [...queryKeys.archivedThreads(spaceID), text]
  return useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      client!.thread.list(
        {
          space: spaceID ?? undefined,
          search: text || undefined,
          archived: true,
          limit: ARCHIVED_THREADS_PAGE_SIZE,
          cursor: pageParam,
        },
        { signal }
      ),
    placeholderData: (previous, query) =>
      keepsPreviousRows(query?.queryKey, queryKey, text) ? previous : undefined,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.cursor?.next ?? undefined,
    enabled: Boolean(client) && enabled,
  })
}

export function useThread(threadID: string | null) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: threadID ? queryKeys.thread(threadID) : ['thread', 'none'],
    queryFn: () => client!.thread.get({ threadID: threadID! }),
    enabled: Boolean(client && threadID),
  })
}

export function useActiveThreads() {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.activeThreads,
    queryFn: () => client!.thread.active(),
    enabled: Boolean(client),
    refetchInterval: 10_000,
  })
}

export type CreateThreadInput = {
  title?: string
  agent?: string
  mode?: 'plan' | 'act'
  modeID?: string
  model?: { id: string; providerID: string; variant?: string }
  /** Routes creation to a paired harness; the hub strips it before forwarding. */
  harnessID?: string
  /** The Space the thread belongs to; the hub uses it to scope the overlay. */
  spaceID?: string
  /** Links a manually started thread to a draft Case. */
  caseID?: string
}

export function useCreateThread() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateThreadInput & { directory: string }) =>
      client!.thread.create({
        title: input.title || undefined,
        agent: input.agent,
        mode: input.mode,
        modeID: input.modeID,
        model: input.model,
        harnessID: input.harnessID,
        spaceID: input.spaceID,
        ...(input.caseID ? { caseID: input.caseID } : {}),
        location: { directory: input.directory },
      }),
    onSuccess: (thread: ClaraThread) => {
      if (thread.mode) saveLastMode(thread.harnessID, thread.mode)
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      queryClient.setQueryData(queryKeys.thread(thread.id), thread)
    },
  })
}

export function useRenameThread(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (title: string) => client!.thread.update({ threadID, title }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
    },
  })
}

export function useArchiveThread(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (archived: boolean) => client!.thread.update({ threadID, archived }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
    },
  })
}

export function useMarkThreadUnread() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (thread: ClaraThread) =>
      client!.thread.update({ threadID: thread.id, unread: true }),
    onSuccess: (_result, thread) => {
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(thread.id) })
    },
  })
}

export function useSnoozeThread() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ thread, snoozed }: { thread: ClaraThread; snoozed: boolean }) =>
      client!.thread.update({
        threadID: thread.id,
        metadata: snoozed ? snoozeMetadata(thread.metadata) : unsnoozeMetadata(thread.metadata),
      }),
    onSuccess: (_result, { thread }) => {
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(thread.id) })
    },
  })
}

/** Reopen a thread, clearing its archived flag and any snooze metadata. */
export function useReopenThread() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ thread }: { thread: ClaraThread }) =>
      client!.thread.update({
        threadID: thread.id,
        archived: false,
        ...(isSnoozedThread(thread) ? { metadata: unsnoozeMetadata(thread.metadata) } : {}),
      }),
    onSuccess: (_result, { thread }) => {
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(thread.id) })
    },
  })
}

export function useDeleteThread() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (threadID: string) => client!.thread.remove({ threadID }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
    },
  })
}

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { withLocationRecovery } from '@/features/chat/location-recovery'
import { chatStore, queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

function refreshRetracted(threadID: string, queryClient: QueryClient): void {
  void queryClient.resetQueries({ queryKey: queryKeys.messages(threadID) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.threadInbox(threadID) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.threadMailbox(threadID) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.activeThreads })
  void queryClient.invalidateQueries({ queryKey: ['threads'] })
}

/** Stop the run behind a prompt and roll the thread back to it. */
export function useRetractMessage(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { messageID: string; files?: boolean }) =>
      withLocationRecovery({ client: client!, queryClient, threadID }, () =>
        client!.thread.retract({ threadID, ...input })
      ),
    onSuccess: (result, input) => {
      // Trim before the head refetch lands so the thread reacts immediately.
      chatStore.applyRevert(threadID, result.revert?.messageID ?? input.messageID)
      refreshRetracted(threadID, queryClient)
      if (input.files) {
        void queryClient.invalidateQueries({ queryKey: ['vcs'] })
        void queryClient.invalidateQueries({ queryKey: ['git'] })
      }
    },
  })
}

/** Cancel a staged rollback and bring the messages back. */
export function useUnretractMessage(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () =>
      withLocationRecovery({ client: client!, queryClient, threadID }, () =>
        client!.thread.unretract({ threadID })
      ),
    onSuccess: () => {
      chatStore.resetHistory(threadID)
      refreshRetracted(threadID, queryClient)
    },
  })
}

/** Keep a staged rollback without sending a replacement. */
export function useCommitRetract(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () =>
      withLocationRecovery({ client: client!, queryClient, threadID }, () =>
        client!.thread.commitRetract({ threadID })
      ),
    onSuccess: () => {
      chatStore.resetHistory(threadID)
      refreshRetracted(threadID, queryClient)
    },
  })
}

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { chatStore, queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

function refreshRetracted(sessionID: string, queryClient: QueryClient): void {
  void queryClient.resetQueries({ queryKey: queryKeys.messages(sessionID) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionID) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.sessionInbox(sessionID) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.sessionMailbox(sessionID) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.activeSessions })
  void queryClient.invalidateQueries({ queryKey: ['sessions'] })
}

/** Stop the run behind a prompt and roll the session back to it. */
export function useRetractMessage(sessionID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { messageID: string; files?: boolean }) =>
      client!.session.retract({ sessionID, ...input }),
    onSuccess: (result, input) => {
      // Trim before the head refetch lands so the thread reacts immediately.
      chatStore.applyRevert(sessionID, result.revert?.messageID ?? input.messageID)
      refreshRetracted(sessionID, queryClient)
      if (input.files) {
        void queryClient.invalidateQueries({ queryKey: ['vcs'] })
        void queryClient.invalidateQueries({ queryKey: ['git'] })
      }
    },
  })
}

/** Cancel a staged rollback and bring the messages back. */
export function useUnretractMessage(sessionID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => client!.session.unretract({ sessionID }),
    onSuccess: () => {
      chatStore.resetHistory(sessionID)
      refreshRetracted(sessionID, queryClient)
    },
  })
}

/** Keep a staged rollback without sending a replacement. */
export function useCommitRetract(sessionID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => client!.session.commitRetract({ sessionID }),
    onSuccess: () => {
      chatStore.resetHistory(sessionID)
      refreshRetracted(sessionID, queryClient)
    },
  })
}

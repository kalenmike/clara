import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/** Mark a thread done by archiving it on the server without renaming it. */
export function useDoneThread() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ thread, empty }: { thread: ClaraThread; empty: boolean }) =>
      empty
        ? client!.thread.remove({ threadID: thread.id })
        : client!.thread.update({ threadID: thread.id, archived: true }),
    onSuccess: (_result, { thread, empty }) => {
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
      if (empty) {
        queryClient.removeQueries({ queryKey: queryKeys.thread(thread.id) })
        queryClient.removeQueries({ queryKey: queryKeys.messages(thread.id) })
        queryClient.removeQueries({ queryKey: queryKeys.threadMailbox(thread.id) })
      } else {
        void queryClient.invalidateQueries({ queryKey: queryKeys.thread(thread.id) })
      }
    },
  })
}

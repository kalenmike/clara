import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import type { ClaraThread } from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
import type { MessageFork } from '@/features/threads/fork'
import { isSnoozedThread, unsnoozeMetadata } from '@/features/threads/thread-snooze'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

type ThreadTarget = {
  thread: ClaraThread | undefined
  spaceID: string | undefined
}

/** Create a child thread from the whole transcript or from a message boundary. */
export function useForkThread({ thread, spaceID }: ThreadTarget) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  return useMutation({
    mutationFn: async (input: MessageFork = {}) => {
      if (!thread || !client) throw new Error('No thread to fork')
      const forked = await client.thread.fork({
        threadID: thread.id,
        ...(input.before ? { before: input.before } : {}),
      })

      // The server copies parent metadata, including the snooze marker. A new
      // branch should be visible in the mailbox immediately.
      if (isSnoozedThread(forked)) {
        const metadata = unsnoozeMetadata(forked.metadata)
        try {
          await client.thread.update({ threadID: forked.id, metadata })
          return { ...forked, metadata }
        } catch {
          // Keep the branch usable even when the cleanup call fails.
        }
      }

      return forked
    },
    onSuccess: (forked) => {
      queryClient.setQueryData(queryKeys.thread(forked.id), forked)
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages(forked.id) })

      const targetSpace = spaceID ?? thread?.spaceID
      if (targetSpace) navigate(`/s/${targetSpace}/t/${forked.id}`)
    },
    onError: () => {
      toast.error(`Could not fork the thread`)
    },
  })
}

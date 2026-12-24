import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import type { ClaraThread } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import type { ClaraClient } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { ThreadWithoutSpaceError } from '@/features/master-control/master-control'
import { runningThreadPathForThread } from '@/features/running/running-tools'

/** Resolve a thread ID on the hub, whichever Space or harness owns the thread. */
export async function lookupThread(
  client: ClaraClient,
  threadID: string
): Promise<{ thread: ClaraThread; path: string }> {
  const thread = await client.thread.get({ threadID })
  const path = runningThreadPathForThread(thread)
  if (!path) throw new ThreadWithoutSpaceError()
  return { thread, path }
}

/**
 * Open a thread from its ID alone. Navigation runs from the per-call callback,
 * which TanStack Query drops after `reset` or unmount, so a lookup the person
 * walked away from never moves them.
 */
export function useOpenThread(onOpened: () => void) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const lookup = useMutation({
    mutationFn: async (threadID: string) => {
      if (!client) throw new Error('Clara is not connected to the hub.')
      return lookupThread(client, threadID)
    },
  })

  const open = (threadID: string) => {
    if (!threadID || lookup.isPending) return
    lookup.mutate(threadID, {
      onSuccess: ({ thread, path }) => {
        queryClient.setQueryData(queryKeys.thread(thread.id), thread)
        navigate(path)
        onOpened()
      },
    })
  }

  return { open, pending: lookup.isPending, error: lookup.error, reset: lookup.reset }
}

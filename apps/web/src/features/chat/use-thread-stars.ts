import { useCallback, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraThreadStars } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

type StarChange = { threadID: string; messageID: string; starred: boolean }

const MUTATION_KEY = ['thread-stars-change'] as const

/** Set one star without touching the others, so quick changes do not undo each other. */
export function withStar(
  stars: ClaraThreadStars,
  messageID: string,
  starred: boolean
): ClaraThreadStars {
  const rest = stars.messageIDs.filter((id) => id !== messageID)
  return { ...stars, messageIDs: starred ? [...rest, messageID] : rest }
}

/**
 * The starred messages of one thread. `toggleStar` is undefined until the hub
 * has answered, which also hides starring on a hub that does not support it.
 */
export function useThreadStars(threadID: string | undefined) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: queryKeys.threadStars(threadID ?? 'none'),
    queryFn: () => client!.thread.stars.get({ threadID: threadID! }),
    enabled: Boolean(client && threadID),
  })
  const starredIDs = useMemo<ReadonlySet<string>>(() => new Set(data?.messageIDs), [data])

  const apply = ({ threadID: id, messageID }: StarChange, starred: boolean) => {
    queryClient.setQueryData<ClaraThreadStars>(queryKeys.threadStars(id), (current) =>
      current ? withStar(current, messageID, starred) : current
    )
  }

  const { mutate } = useMutation({
    mutationKey: MUTATION_KEY,
    mutationFn: ({ threadID: id, messageID, starred }: StarChange) => {
      if (!client) throw new Error('Not connected')
      const input = { threadID: id, messageID }
      return starred ? client.thread.stars.add(input) : client.thread.stars.remove(input)
    },
    onMutate: async (change) => {
      apply(change, change.starred)
      await queryClient.cancelQueries({ queryKey: queryKeys.threadStars(change.threadID) })
    },
    onError: (_error, change) => {
      apply(change, !change.starred)
      toast.error(change.starred ? 'Could not star the message' : 'Could not remove the star')
    },
    onSettled: (_data, _error, change) => {
      // Refetching while another change is in flight would briefly undo it.
      if (queryClient.isMutating({ mutationKey: MUTATION_KEY }) > 1) return
      void queryClient.invalidateQueries({ queryKey: queryKeys.threadStars(change.threadID) })
    },
  })

  const toggle = useCallback(
    (messageID: string) => {
      if (!threadID) return
      mutate({ threadID, messageID, starred: !starredIDs.has(messageID) })
    },
    [mutate, starredIDs, threadID]
  )

  return { starredIDs, toggleStar: data ? toggle : undefined }
}

import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import { useClaraConnection } from '@clara/sdk-react'
import { loadArchiveFindings } from '@/features/threads/archive-check'

/** Resolve what is unfinished in a thread; an empty list when nothing can be read. */
export function useArchiveCheck(): (thread: ClaraThread) => Promise<string[]> {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useCallback(
    async (thread) => {
      if (!client) return []
      try {
        return await loadArchiveFindings(client, queryClient, thread)
      } catch {
        return []
      }
    },
    [client, queryClient]
  )
}

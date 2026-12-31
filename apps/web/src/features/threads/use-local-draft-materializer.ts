import { useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { useComposer } from '@/features/chat/composer-provider'
import { setStartFallback } from '@/features/projects/start-fallback-store'
import {
  clearLocalDraft,
  createThreadFromLocalDraft,
  isLocalDraftID,
  readLocalDraft,
  type LocalDraftPreparation,
} from '@/features/threads/local-drafts'

/**
 * Create the hub thread for a local draft right before its first real action.
 * Ordinary drafts never reach the hub; the first send or explicit save does.
 */
export function useLocalDraftMaterializer() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const params = useParams<{ spaceId?: string; threadId?: string }>()
  const { forgetTab } = useComposer()

  return useCallback(
    async (localID: string): Promise<LocalDraftPreparation> => {
      if (!isLocalDraftID(localID)) {
        return { threadID: localID, commit: () => undefined, abort: async () => undefined }
      }
      if (!client) throw new Error('Not connected to the hub')
      const draft = readLocalDraft(localID)
      if (!draft) throw new Error('Local draft not found')
      const thread = await createThreadFromLocalDraft(client, draft)
      queryClient.setQueryData(queryKeys.thread(thread.id), thread)
      const fromCurrentRoute = params.threadId === localID
      return {
        threadID: thread.id,
        commit: () => {
          if (fromCurrentRoute) {
            navigate(`/s/${draft.spaceID}/t/${thread.id}`, { replace: true })
          }
          clearLocalDraft(localID)
          setStartFallback(localID, null)
          forgetTab(localID)
          void queryClient.invalidateQueries({ queryKey: ['threads'] })
          void queryClient.invalidateQueries({ queryKey: queryKeys.thread(thread.id) })
        },
        abort: async () => {
          queryClient.removeQueries({ queryKey: queryKeys.thread(thread.id) })
          try {
            await client.thread.remove({ threadID: thread.id })
          } catch {
            // Best effort: the empty thread was never visible to the user.
          }
        },
      }
    },
    [client, forgetTab, navigate, params.threadId, queryClient]
  )
}

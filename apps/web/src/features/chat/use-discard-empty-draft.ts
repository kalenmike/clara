import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useComposer } from '@/features/chat/composer-provider'
import { discardEmptyDraft } from '@/features/threads/empty-draft'
import { queryKeys } from '@clara/sdk'
import { readDraft } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'

/** Outlast the composer's draft save and StrictMode's mount/unmount probe. */
const DISCARD_DELAY_MS = 500

/**
 * Remove a thread when the view leaves it as an untitled draft with no
 * composer text, no saved draft, and nothing else pending.
 *
 * The check runs after the route change so it can verify the fresh thread and
 * its content with the harness. The timer is cancelled when the person returns,
 * and the abandoned guard also refuses to delete the thread on screen.
 */
export function useDiscardEmptyDraft(threadID: string | undefined) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const { draftState, closeTab } = useComposer()

  const timers = useRef(new Map<string, number>())
  const live = useRef({ client, draftState, closeTab, threadID })
  live.current = { client, draftState, closeTab, threadID: live.current.threadID }

  useEffect(() => {
    if (!threadID) return

    live.current.threadID = threadID
    const timerMap = timers.current
    const pending = timerMap.get(threadID)
    if (pending !== undefined) {
      window.clearTimeout(pending)
      timerMap.delete(threadID)
    }

    return () => {
      // An unmount is a real leave; only a mounted view should block the delete.
      live.current.threadID = undefined
      const timer = window.setTimeout(() => {
        timerMap.delete(threadID)
        const current = live.current
        if (!current.client) return
        if (current.draftState(threadID)) return
        if (readDraft(threadID).trim().length > 0) return

        void discardEmptyDraft(current.client, threadID, () => {
          if (live.current.threadID === threadID) return false
          if (live.current.draftState(threadID)) return false
          return readDraft(threadID).trim().length === 0
        }).then((result) => {
          if (result !== 'deleted') return
          live.current.closeTab(threadID)
          void queryClient.invalidateQueries({ queryKey: ['threads'] })
          window.setTimeout(() => {
            queryClient.removeQueries({ queryKey: queryKeys.thread(threadID) })
            queryClient.removeQueries({ queryKey: queryKeys.messages(threadID) })
            queryClient.removeQueries({ queryKey: queryKeys.threadInbox(threadID) })
            queryClient.removeQueries({ queryKey: queryKeys.threadMailbox(threadID) })
          }, 0)
        })
      }, DISCARD_DELAY_MS)
      timerMap.set(threadID, timer)
    }
  }, [queryClient, threadID])
}

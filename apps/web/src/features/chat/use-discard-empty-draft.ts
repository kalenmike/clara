import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useComposer } from '@/features/chat/composer-provider'
import { discardEmptyDraft } from '@/features/sessions/empty-draft'
import { queryKeys } from '@clara/sdk'
import { readDraft } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'

/** Outlast the composer's draft save and StrictMode's mount/unmount probe. */
const DISCARD_DELAY_MS = 500

/**
 * Remove a session when the view leaves it as an untitled draft with no
 * composer text, no saved draft, and nothing else pending.
 *
 * The check runs after the route change so it can verify the fresh session and
 * its content with the harness. The timer is cancelled when the person returns,
 * and the abandoned guard also refuses to delete the session on screen.
 */
export function useDiscardEmptyDraft(sessionID: string | undefined) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const { draftState, closeTab } = useComposer()

  const timers = useRef(new Map<string, number>())
  const live = useRef({ client, draftState, closeTab, sessionID })
  live.current = { client, draftState, closeTab, sessionID: live.current.sessionID }

  useEffect(() => {
    if (!sessionID) return

    live.current.sessionID = sessionID
    const timerMap = timers.current
    const pending = timerMap.get(sessionID)
    if (pending !== undefined) {
      window.clearTimeout(pending)
      timerMap.delete(sessionID)
    }

    return () => {
      // An unmount is a real leave; only a mounted view should block the delete.
      live.current.sessionID = undefined
      const timer = window.setTimeout(() => {
        timerMap.delete(sessionID)
        const current = live.current
        if (!current.client) return
        if (current.draftState(sessionID)) return
        if (readDraft(sessionID).trim().length > 0) return

        void discardEmptyDraft(current.client, sessionID, () => {
          if (live.current.sessionID === sessionID) return false
          if (live.current.draftState(sessionID)) return false
          return readDraft(sessionID).trim().length === 0
        }).then((result) => {
          if (result !== 'deleted') return
          live.current.closeTab(sessionID)
          void queryClient.invalidateQueries({ queryKey: ['sessions'] })
          window.setTimeout(() => {
            queryClient.removeQueries({ queryKey: queryKeys.session(sessionID) })
            queryClient.removeQueries({ queryKey: queryKeys.messages(sessionID) })
            queryClient.removeQueries({ queryKey: queryKeys.sessionInbox(sessionID) })
            queryClient.removeQueries({ queryKey: queryKeys.sessionMailbox(sessionID) })
          }, 0)
        })
      }, DISCARD_DELAY_MS)
      timerMap.set(sessionID, timer)
    }
  }, [queryClient, sessionID])
}

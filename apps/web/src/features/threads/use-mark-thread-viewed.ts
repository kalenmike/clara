import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { isThreadUnread } from '@/features/threads/thread-unread'
import { evaluateThreadView, threadViewRequest } from '@/features/threads/thread-view'

function isPageVisible(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'visible'
}

function isPageFocused(): boolean {
  return typeof document !== 'undefined' && document.hasFocus()
}

/**
 * Report the newest idle transition once the thread is actually on screen. A
 * thread marked unread before any turn settled has no transition to report, but
 * the view still clears its manual mark.
 *
 * Landing on the thread counts as viewing when the page is visible, even if
 * focus has not arrived yet (for example after a notification click). A newer
 * unread turn while the page is already open waits for focus.
 *
 * The server ignores stale and duplicate reports, so focus and visibility
 * changes can safely retry.
 */
export function useMarkThreadViewed(thread: ClaraThread | undefined, routeKey: string): void {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const threadID = thread?.id
  const idle = thread?.time.idle
  const unread = thread ? isThreadUnread(thread) : false
  const token = threadID ? `${threadID}:${routeKey}` : undefined
  const consumedTokenRef = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!client || !threadID || !token) return

    const report = () => {
      const next = evaluateThreadView({
        token,
        consumedToken: consumedTokenRef.current,
        unread,
        visible: isPageVisible(),
        focused: isPageFocused(),
      })
      consumedTokenRef.current = next.consumedToken
      if (!next.report) return

      void client.thread
        .view({ threadID, ...threadViewRequest(idle) })
        .then(() => {
          // The hub also announces thread.viewed, but clear the local row even
          // when the event stream is still connecting after a cold landing.
          void queryClient.invalidateQueries({ queryKey: ['threads'] })
          void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
        })
        .catch((cause: unknown) => {
          // Keep marking best-effort, but surface a broken view route instead of
          // leaving the row unread forever with no signal.
          console.warn('Unable to mark thread viewed', cause)
        })
    }

    report()
    const onFocus = () => report()
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') report()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [client, idle, queryClient, routeKey, threadID, token, unread])
}

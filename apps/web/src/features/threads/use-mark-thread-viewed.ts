import { useEffect } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { isThreadUnread } from '@/features/threads/thread-unread'
import { useClaraConnection } from '@clara/sdk-react'

function isViewing(): boolean {
  return (
    typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus()
  )
}

/**
 * Report the newest idle transition once the thread is actually on screen. A
 * thread marked unread before any turn settled has no transition to report, but
 * the view still clears its manual mark.
 *
 * The server ignores stale and duplicate reports, so focus and visibility
 * changes can safely retry.
 */
export function useMarkThreadViewed(thread: ClaraThread | undefined): void {
  const { client } = useClaraConnection()
  const threadID = thread?.id
  const idle = thread?.time.idle
  const unread = thread ? isThreadUnread(thread) : false

  useEffect(() => {
    if (!client || !threadID || !unread) return

    const mark = () => {
      if (!isViewing()) return
      void client.thread
        .view({ threadID, ...(idle !== undefined ? { idle } : {}) })
        .catch((cause: unknown) => {
          // Keep marking best-effort, but surface a broken view route instead of
          // leaving the row unread forever with no signal.
          console.warn('Unable to mark thread viewed', cause)
        })
    }

    mark()
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') mark()
    }
    window.addEventListener('focus', mark)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('focus', mark)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [client, idle, threadID, unread])
}

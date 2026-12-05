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
 * Report the newest idle transition once the thread is actually on screen.
 * The server ignores stale and duplicate reports, so focus and visibility
 * changes can safely retry.
 */
export function useMarkThreadViewed(thread: ClaraThread | undefined): void {
  const { client } = useClaraConnection()
  const threadID = thread?.id
  const idle = thread?.time.idle
  const unread = thread ? isThreadUnread(thread) : false

  useEffect(() => {
    if (!client || !threadID || idle === undefined || !unread) return

    const mark = () => {
      if (!isViewing()) return
      void client.thread.view({ threadID, idle }).catch((cause: unknown) => {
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

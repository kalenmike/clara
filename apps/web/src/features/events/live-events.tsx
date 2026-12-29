import { useCallback, useMemo, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@clara/ui/components/sonner'
import { onlineHarnessIDs, queryKeys, type ClaraEvent, type ClaraThread } from '@clara/sdk'
import { ClaraEventsProvider } from '@clara/sdk-react'
import { saveLastMode } from '@/features/agents/default-mode'
import { useHarnesses } from '@/features/spaces/use-spaces'

const RECONNECT_NOTICE_MS = 30_000
/**
 * A harness that is up but flapping reconnects in a loop. Keep one recovery
 * notice per quiet period instead of toasting on every bounce.
 */
const RECONNECT_COOLDOWN_MS = 60_000

/**
 * Selects the online harnesses and supplies the web surface's event side
 * effects. Stream lifecycle, chat state, and query invalidation live in the
 * SDK's event provider.
 */
export function LiveEvents({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const harnessesQuery = useHarnesses()
  const harnessIDs = useMemo(
    () => (harnessesQuery.isSuccess ? onlineHarnessIDs(harnessesQuery.data ?? []) : []),
    [harnessesQuery.data, harnessesQuery.isSuccess]
  )

  const onEvent = useCallback(
    (event: ClaraEvent) => {
      if (event.type === 'thread.execution.failed') {
        const error = event.data.error
        toast.error('Run failed', {
          id: `run-failed:${event.data.threadID}`,
          description: error.status ? `${error.message} (${error.status})` : error.message,
        })
      }
      if (event.type === 'thread.mode.selected') {
        const thread = queryClient.getQueryData<ClaraThread>(queryKeys.thread(event.data.threadID))
        saveLastMode(thread?.harnessID, event.data.mode)
      }
    },
    [queryClient]
  )

  const lastNoticeAt = useRef(0)

  const onRecovered = useCallback((downForMs: number) => {
    if (downForMs <= RECONNECT_NOTICE_MS) return
    const now = Date.now()
    if (now - lastNoticeAt.current < RECONNECT_COOLDOWN_MS) return
    lastNoticeAt.current = now
    toast.success('Reconnected', { id: 'stream-reconnected' })
  }, [])

  return (
    <ClaraEventsProvider
      harnessIDs={harnessIDs}
      queryClient={queryClient}
      onEvent={onEvent}
      onRecovered={onRecovered}
    >
      {children}
    </ClaraEventsProvider>
  )
}

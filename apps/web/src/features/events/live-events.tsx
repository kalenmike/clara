import { useCallback, useMemo, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { onlineHarnessIDs, queryKeys, type ClaraEvent, type ClaraSession } from '@clara/sdk'
import { ClaraEventsProvider } from '@clara/sdk-react'
import { saveLastAgent } from '@/features/agents/default-agent'
import { useHarnesses } from '@/features/projects/use-projects'

const RECONNECT_NOTICE_MS = 5_000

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
      if (event.type === 'session.execution.failed') {
        const error = event.data.error
        toast.error('Run failed', {
          id: `run-failed:${event.data.sessionID}`,
          description: error.status ? `${error.message} (${error.status})` : error.message,
        })
      }
      if (event.type === 'session.agent.selected') {
        const session = queryClient.getQueryData<ClaraSession>(
          queryKeys.session(event.data.sessionID)
        )
        saveLastAgent(session?.harnessID, event.data.agent)
      }
    },
    [queryClient]
  )

  const onRecovered = useCallback((downForMs: number) => {
    if (downForMs > RECONNECT_NOTICE_MS) {
      toast.success('Reconnected', { id: 'stream-reconnected' })
    }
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

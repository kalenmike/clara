/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { QueryClient } from '@tanstack/react-query'
import {
  aggregateStreamState,
  chatStore,
  superviseHarnessStream,
  type ClaraEvent,
  type HarnessStreamHandle,
  type StreamState,
} from '@clara/sdk'
import { useClaraConnection } from './connection-provider.tsx'
import { invalidateForEvent } from './query-invalidation.ts'

type EventListener = (event: ClaraEvent) => void

type EventContextValue = {
  live: boolean
  state: StreamState
  lastEventAt: number
  lastError: string | null
  /** Observe raw events without opening another SSE connection. */
  subscribe: (listener: EventListener) => () => void
}

const EventContext = createContext<EventContextValue>({
  live: false,
  state: 'offline',
  lastEventAt: 0,
  lastError: null,
  subscribe: () => () => {},
})

const RECOVERED_QUERIES = [
  'threads',
  'thread',
  'thread-stars',
  'spaces',
  'harnesses',
  'activity',
] as const

export type ClaraEventsProviderProps = {
  /** The harnesses that deserve a live stream; offline ones should be omitted. */
  harnessIDs: readonly string[]
  /** When supplied, durable events invalidate cached queries. */
  queryClient?: QueryClient
  /** UI side effects such as toasts; called for every event. */
  onEvent?: (event: ClaraEvent) => void
  /** Called after a dropped stream recovers. */
  onRecovered?: (downForMs: number) => void
  children: ReactNode
}

export function ClaraEventsProvider({
  harnessIDs,
  queryClient,
  onEvent,
  onRecovered,
  children,
}: ClaraEventsProviderProps) {
  const { client, generation } = useClaraConnection()
  const [state, setState] = useState<StreamState>('offline')
  const [lastEventAt, setLastEventAt] = useState(0)
  const [lastError, setLastError] = useState<string | null>(null)
  const listeners = useRef(new Set<EventListener>())
  const onEventRef = useRef(onEvent)
  const onRecoveredRef = useRef(onRecovered)
  onEventRef.current = onEvent
  onRecoveredRef.current = onRecovered
  const streamTargets = harnessIDs.join('\u0000')

  const subscribe = useCallback((listener: EventListener) => {
    listeners.current.add(listener)
    return () => {
      listeners.current.delete(listener)
    }
  }, [])

  useEffect(() => {
    if (!client) {
      setState('offline')
      return
    }

    const ids: string[] = streamTargets ? streamTargets.split('\u0000') : []
    // A hub-wide public stream keeps hub-originated events alive when every
    // harness is offline and no per-harness stream is open.
    const states = new Map<string, StreamState>()
    const handles: HarnessStreamHandle[] = []
    const timers = new Map<string, number>()

    const publish = () => setState(aggregateStreamState([...states.values()]))

    const invalidateSoon = (key: string, queryKey: readonly unknown[]) => {
      if (!queryClient) return
      const existing = timers.get(key)
      if (existing) window.clearTimeout(existing)
      timers.set(
        key,
        window.setTimeout(() => {
          timers.delete(key)
          void queryClient.invalidateQueries({ queryKey })
        }, 300)
      )
    }

    const handleEvent = (event: ClaraEvent) => {
      setLastEventAt(Date.now())
      for (const listener of listeners.current) {
        try {
          listener(event)
        } catch (cause) {
          console.warn('Event listener failed', cause)
        }
      }
      try {
        onEventRef.current?.(event)
      } catch (cause) {
        console.warn('Event side effect failed', cause)
      }
      chatStore.dispatch(event)
      if (queryClient) invalidateForEvent(event, queryClient, invalidateSoon)
    }

    /** A dropped stream reconnected: nothing that arrived while it was down was replayed. */
    const recovered = (downForMs: number) => {
      chatStore.resetHistories()
      if (queryClient) {
        void queryClient.resetQueries({ queryKey: ['messages'] })
        // Mark everything else stale without refetching it. One gap must not
        // launch the whole sidebar fan-out over the socket that just came back.
        void queryClient.invalidateQueries({
          predicate: (query) => query.queryKey[0] !== 'messages',
          refetchType: 'none',
        })
        for (const key of RECOVERED_QUERIES) {
          void queryClient.invalidateQueries({ queryKey: [key] })
        }
      }
      onRecoveredRef.current?.(downForMs)
    }

    for (const harnessID of ids) {
      states.set(harnessID, 'connecting')
      handles.push(
        superviseHarnessStream({
          client,
          harnessID,
          onEvent: handleEvent,
          onState: (next) => {
            states.set(harnessID, next)
            if (next === 'live') setLastError(null)
            publish()
          },
          onError: (message) => setLastError(message),
          onRecovered: recovered,
        })
      )
    }
    if (ids.length === 0) {
      // With every harness offline there is no per-harness stream, but the hub
      // still broadcasts public events such as hub-owned thread deletions.
      states.set('__hub__', 'connecting')
      handles.push(
        superviseHarnessStream({
          client,
          onEvent: handleEvent,
          onState: (next) => {
            states.set('__hub__', next)
            if (next === 'live') setLastError(null)
            publish()
          },
          onError: (message) => setLastError(message),
          onRecovered: recovered,
        })
      )
    }
    publish()

    return () => {
      for (const handle of handles) handle.stop()
      for (const timer of timers.values()) window.clearTimeout(timer)
    }
  }, [client, generation, queryClient, streamTargets])

  const value = useMemo(
    () => ({ live: state === 'live', state, lastEventAt, lastError, subscribe }),
    [state, lastEventAt, lastError, subscribe]
  )

  return <EventContext.Provider value={value}>{children}</EventContext.Provider>
}

export function useClaraEvents() {
  return useContext(EventContext)
}

export type { StreamState }

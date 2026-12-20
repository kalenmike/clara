import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClaraThreadMonitorResponse } from '@clara/api-contract'
import { getPanelHubClient } from './hub-api.ts'

const POLL_MS = 5_000

export type PanelThreadsState = {
  data?: ClaraThreadMonitorResponse
  error?: string
  loading: boolean
  refreshing: boolean
}

export type UsePanelThreadsOptions = {
  enabled: boolean
  harnessID?: string
  runningOnly: boolean
  includeArchived: boolean
  limit?: number
}

export function usePanelThreads({
  enabled,
  harnessID,
  runningOnly,
  includeArchived,
  limit,
}: UsePanelThreadsOptions): PanelThreadsState & { refresh: () => void } {
  const [state, setState] = useState<PanelThreadsState>({ loading: true, refreshing: false })
  const inFlight = useRef<AbortController | null>(null)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    if (!enabled) return
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller

    setState((previous) => ({
      ...previous,
      refreshing: previous.data !== undefined,
      error: undefined,
    }))

    try {
      const data = await getPanelHubClient().thread.monitor(
        {
          ...(harnessID ? { harnessID } : {}),
          ...(runningOnly ? { running: true } : {}),
          ...(includeArchived ? { archived: true } : {}),
          ...(limit !== undefined ? { limit } : {}),
        },
        { signal: controller.signal }
      )
      if (!mounted.current || controller.signal.aborted) return
      setState({ data, loading: false, refreshing: false })
    } catch (cause) {
      if (controller.signal.aborted || !mounted.current) return
      setState((previous) => ({
        ...previous,
        loading: false,
        refreshing: false,
        error: cause instanceof Error ? cause.message : String(cause),
      }))
    } finally {
      if (inFlight.current === controller) inFlight.current = null
    }
  }, [enabled, harnessID, runningOnly, includeArchived, limit])

  useEffect(() => {
    mounted.current = true
    if (!enabled) {
      setState({ loading: true, refreshing: false })
      return () => {
        mounted.current = false
        inFlight.current?.abort()
      }
    }
    void load()

    const timer = window.setInterval(() => {
      if (!document.hidden) void load()
    }, POLL_MS)
    const onVisibility = () => {
      if (!document.hidden) void load()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      mounted.current = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      inFlight.current?.abort()
    }
  }, [enabled, load])

  return {
    ...state,
    refresh: () => {
      void load()
    },
  }
}

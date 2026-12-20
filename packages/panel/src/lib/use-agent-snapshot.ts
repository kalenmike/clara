import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClaraHubLogs, ClaraHubStatus } from '@clara/api-contract'
import { PANEL_API_VERSION, type PanelSnapshot } from '@clara/shared-types'
import { getPanelHubClient } from './hub-api.ts'
import { isPanelUnauthorized, panelErrorMessage } from './panel-errors.ts'

const POLL_MS = 5_000

export type SnapshotState = {
  data?: PanelSnapshot
  error?: string
  loading: boolean
  refreshing: boolean
  updatedAt?: number
  now?: number
}

export type UseAgentSnapshotOptions = {
  enabled: boolean
  onUnauthorized: () => void
}

/** Combine the typed hub status and logs endpoints into the panel view model. */
export function combineHubSnapshot(status: ClaraHubStatus, logs: ClaraHubLogs): PanelSnapshot {
  return {
    ...status,
    harnessPairings: status.harnessPairings ?? [],
    events: logs.events,
  }
}

export function useAgentSnapshot({
  enabled,
  onUnauthorized,
}: UseAgentSnapshotOptions): SnapshotState & { refresh: () => void } {
  const [state, setState] = useState<SnapshotState>({ loading: true, refreshing: false })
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
      const client = getPanelHubClient()
      const [status, logs] = await Promise.all([
        client.hub.status({ signal: controller.signal }),
        client.hub.logs({ signal: controller.signal }),
      ])
      if (status.apiVersion !== PANEL_API_VERSION) {
        throw new Error(`The panel UI and hub API versions do not match (${status.apiVersion}).`)
      }
      if (!mounted.current || controller.signal.aborted) return

      const data = combineHubSnapshot(status, logs)
      const receivedAt = Date.now()
      setState({
        data,
        loading: false,
        refreshing: false,
        updatedAt: receivedAt,
        now: receivedAt,
      })
    } catch (cause) {
      if (controller.signal.aborted || !mounted.current) return
      if (isPanelUnauthorized(cause)) {
        onUnauthorized()
        return
      }
      setState((previous) => ({
        ...previous,
        loading: false,
        refreshing: false,
        error: panelErrorMessage(cause),
      }))
    } finally {
      if (inFlight.current === controller) inFlight.current = null
    }
  }, [enabled, onUnauthorized])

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

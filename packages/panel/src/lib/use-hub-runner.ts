import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClaraRunnerAction, ClaraRunnerReport } from '@clara/api-contract'
import { fetchRunnerStatus, runRunnerAction } from './runners.ts'

const POLL_MS = 10_000

/** Owns the hub runner report and its start, stop, restart, and workspace stop actions. */
export function useHubRunner({ active }: { active: boolean }) {
  const [report, setReport] = useState<ClaraRunnerReport>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState<string>()
  const inFlight = useRef<AbortController | null>(null)
  const mounted = useRef(true)

  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    if (!silent) {
      setLoading(true)
      setError(undefined)
    }

    try {
      const next = await fetchRunnerStatus({ signal: controller.signal })
      if (!mounted.current || controller.signal.aborted) return
      setReport(next)
      setError(undefined)
    } catch (cause) {
      if (controller.signal.aborted || !mounted.current) return
      setError(errorMessage(cause))
    } finally {
      if (inFlight.current === controller) inFlight.current = null
      if (!silent && mounted.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    if (!active) {
      inFlight.current?.abort()
      setLoading(false)
      return () => {
        mounted.current = false
      }
    }

    void load()
    const timer = window.setInterval(() => {
      if (!document.hidden) void load({ silent: true })
    }, POLL_MS)
    const onVisibility = () => {
      if (!document.hidden) void load({ silent: true })
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      mounted.current = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      inFlight.current?.abort()
    }
  }, [active, load])

  const action = useCallback(
    async (nextAction: ClaraRunnerAction, workspace?: string): Promise<boolean> => {
      if (pending) return false
      const key = workspace ? `${nextAction}:${workspace}` : nextAction
      setPending(key)
      setError(undefined)
      try {
        const next = await runRunnerAction(nextAction, workspace)
        setReport(next)
        return true
      } catch (cause) {
        setError(errorMessage(cause))
        return false
      } finally {
        setPending(undefined)
      }
    },
    [pending]
  )

  return {
    report,
    loading,
    error,
    pending,
    reload: () => void load(),
    action,
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ClaraHarnessRunnerAction, ClaraHarnessRunnerStatus } from '@clara/api-contract'
import { fetchDeviceRunner, runDeviceRunnerAction } from './device-runner.ts'

/** The card is a glance; the modal and refresh button read on demand. */
const POLL_MS = 60_000

/**
 * Owns one device's runner status, read through its first online adapter, and
 * the start/stop action that fans out to every online adapter on the device.
 */
export function useDeviceRunner({
  targetIds,
  active,
}: {
  targetIds: readonly string[]
  active: boolean
}) {
  const [status, setStatus] = useState<ClaraHarnessRunnerStatus>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState<ClaraHarnessRunnerAction>()
  const inFlight = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  // Device objects are rebuilt with every snapshot; key the effects on the ids.
  const key = targetIds.join('\n')
  const ids = useMemo(() => (key ? key.split('\n') : []), [key])

  const load = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const target = ids[0]
      inFlight.current?.abort()
      if (!target) {
        setStatus(undefined)
        return
      }
      const controller = new AbortController()
      inFlight.current = controller
      if (!silent) setLoading(true)
      try {
        const next = await fetchDeviceRunner(target, { signal: controller.signal })
        if (!mounted.current || controller.signal.aborted) return
        setStatus(next)
        setError(undefined)
      } catch (cause) {
        if (controller.signal.aborted || !mounted.current) return
        setError(errorMessage(cause))
      } finally {
        if (inFlight.current === controller) inFlight.current = null
        if (!silent && mounted.current) setLoading(false)
      }
    },
    [ids]
  )

  useEffect(() => {
    mounted.current = true
    if (!active || !key) {
      inFlight.current?.abort()
      setLoading(false)
      if (!key) setStatus(undefined)
      return () => {
        mounted.current = false
      }
    }

    void load()
    const timer = window.setInterval(() => {
      if (!document.hidden) void load({ silent: true })
    }, POLL_MS)

    return () => {
      mounted.current = false
      window.clearInterval(timer)
      inFlight.current?.abort()
    }
  }, [active, key, load])

  const action = useCallback(
    async (next: ClaraHarnessRunnerAction): Promise<boolean> => {
      if (pending || ids.length === 0) return false
      setPending(next)
      setError(undefined)
      try {
        const result = await runDeviceRunnerAction(ids, next)
        if (mounted.current) setStatus(result)
        return true
      } catch (cause) {
        if (mounted.current) setError(errorMessage(cause))
        return false
      } finally {
        if (mounted.current) setPending(undefined)
      }
    },
    [ids, pending]
  )

  return {
    status,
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

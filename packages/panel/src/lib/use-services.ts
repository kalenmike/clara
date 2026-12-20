import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClaraServiceAction, ClaraServicesResponse } from '@clara/api-contract'
import { fetchServices, runServiceAction, type ManagedServiceName } from './services.ts'

const POLL_MS = 10_000

/** Owns the host service table and its lifecycle actions. */
export function useServices({ active }: { active: boolean }) {
  const [data, setData] = useState<ClaraServicesResponse>()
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
      const next = await fetchServices({ signal: controller.signal })
      if (!mounted.current || controller.signal.aborted) return
      setData(next)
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
    async (name: ManagedServiceName, nextAction: ClaraServiceAction): Promise<boolean> => {
      if (pending) return false
      setPending(`${name}:${nextAction}`)
      setError(undefined)
      try {
        const next = await runServiceAction(name, nextAction)
        setData(next)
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
    data,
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

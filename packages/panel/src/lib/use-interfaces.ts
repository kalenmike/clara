import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ClaraInterfaceAction,
  ClaraInterfaceKind,
  ClaraInterfaceMutationRequest,
  ClaraInterfaceStatus,
} from '@clara/api-contract'
import {
  hostActionFailure,
  isHostActionsUnavailable,
  type HostActionFailure,
} from './host-actions.ts'
import {
  fetchInterfaces,
  interfaceActionPastLabel,
  interfaceCliCommand,
  interfaceKindTitle,
  mutateInterface,
} from './interfaces.ts'

export type InterfaceFailure = HostActionFailure & {
  kind: ClaraInterfaceKind
  action: ClaraInterfaceAction
  /** Exact CLI command to show when the hub cannot run host actions. */
  hint?: string
}

export type InterfaceFeedback = {
  kind: ClaraInterfaceKind
  message: string
}

export type InterfacesLoadFailure = HostActionFailure & {
  hints?: string[]
}

/** Owns the installed desktop/TUI status list and interface host actions. */
export function useInterfaces({ active }: { active: boolean }) {
  const [interfaces, setInterfaces] = useState<ClaraInterfaceStatus[]>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<InterfacesLoadFailure>()
  const [pending, setPending] = useState<string>()
  const [failure, setFailure] = useState<InterfaceFailure>()
  const [feedback, setFeedback] = useState<InterfaceFeedback>()
  const inFlight = useRef<AbortController | null>(null)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    setLoading(true)
    setError(undefined)

    try {
      const next = await fetchInterfaces({ signal: controller.signal })
      if (!mounted.current || controller.signal.aborted) return
      setInterfaces(next.interfaces)
    } catch (cause) {
      if (controller.signal.aborted || !mounted.current) return
      const failure = hostActionFailure(cause)
      setError({
        ...failure,
        ...(isHostActionsUnavailable(cause)
          ? {
              hints: ['clara interfaces desktop status', 'clara interfaces tui status'],
            }
          : {}),
      })
    } finally {
      if (inFlight.current === controller) inFlight.current = null
      if (mounted.current) setLoading(false)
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
    return () => {
      mounted.current = false
      inFlight.current?.abort()
    }
  }, [active, load])

  const mutate = useCallback(
    async (
      kind: ClaraInterfaceKind,
      action: ClaraInterfaceAction,
      input: ClaraInterfaceMutationRequest
    ): Promise<boolean> => {
      if (pending) return false
      setPending(`${kind}:${action}`)
      setFailure(undefined)
      setFeedback(undefined)
      try {
        const response = await mutateInterface(kind, action, input)
        setInterfaces(response.interfaces)
        setFeedback({
          kind,
          message: `${interfaceActionPastLabel(action)} ${interfaceKindTitle(kind)}.`,
        })
        return true
      } catch (cause) {
        const info = hostActionFailure(cause)
        const hint = isHostActionsUnavailable(cause)
          ? interfaceCliCommand(kind, action, input)
          : undefined
        setFailure({
          ...info,
          kind,
          action,
          ...(hint ? { hint } : {}),
        })
        return false
      } finally {
        setPending(undefined)
      }
    },
    [pending]
  )

  return {
    interfaces,
    loading,
    error,
    pending,
    failure,
    feedback,
    reload: () => void load(),
    mutate,
  }
}

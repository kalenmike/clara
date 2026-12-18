import { useCallback, useEffect, useRef, useState } from 'react'
import type { PanelSshLink, PanelSshLinkInput } from '@clara/shared-types'
import {
  closeSshLink,
  createSshLink,
  deleteSshLink,
  fetchSshLinks,
  openSshLink,
  refreshSshLink,
  removeSshLink,
  replaceSshLink,
  startSshLinkAdapter,
  stopSshLinkAdapter,
} from './ssh-links.ts'

const POLL_MS = 4_000

type SshLinkAction = () => Promise<{ link: PanelSshLink }>

/**
 * Owns the SSH host link list and its lifecycle actions. The list is refreshed
 * on demand and polled modestly only while the Network view is visible.
 */
export function useSshLinks({ active }: { active: boolean }) {
  const [links, setLinks] = useState<PanelSshLink[]>()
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
      const next = await fetchSshLinks({ signal: controller.signal })
      if (!mounted.current || controller.signal.aborted) return
      setLinks(next.links)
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

  const runLinkAction = useCallback(
    async (key: string, action: SshLinkAction): Promise<boolean> => {
      if (pending) return false
      setPending(key)
      setError(undefined)
      try {
        const result = await action()
        setLinks((current) => replaceSshLink(current ?? [], result.link))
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

  const create = useCallback(
    async (input: PanelSshLinkInput): Promise<boolean> => {
      if (pending) return false
      setPending('create')
      setError(undefined)
      try {
        const result = await createSshLink(input)
        setLinks((current) => [...(current ?? []), result.link])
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

  const remove = useCallback(
    async (link: PanelSshLink): Promise<boolean> => {
      if (pending) return false
      setPending(`remove:${link.id}`)
      setError(undefined)
      try {
        await deleteSshLink(link.id)
        setLinks((current) => removeSshLink(current ?? [], link.id))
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
    links,
    loading,
    error,
    pending,
    reload: () => void load(),
    create,
    remove,
    open: (link: PanelSshLink) => runLinkAction(`open:${link.id}`, () => openSshLink(link.id)),
    close: (link: PanelSshLink) => runLinkAction(`close:${link.id}`, () => closeSshLink(link.id)),
    refresh: (link: PanelSshLink) =>
      runLinkAction(`refresh:${link.id}`, () => refreshSshLink(link.id)),
    startAdapter: (link: PanelSshLink, harnessId: string) =>
      runLinkAction(`start:${link.id}:${harnessId}`, () => startSshLinkAdapter(link.id, harnessId)),
    stopAdapter: (link: PanelSshLink, harnessId: string) =>
      runLinkAction(`stop:${link.id}:${harnessId}`, () => stopSshLinkAdapter(link.id, harnessId)),
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

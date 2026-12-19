import { useEffect, useMemo, useState } from 'react'
import type { ClaraRunningToolsResponse } from '@clara/api-contract'
import { useClaraConnection } from '@clara/sdk-react'
import { desktopHostname } from '@/lib/desktop-runtime'
import { isDesktop } from '@/lib/runtime'
import { resolveLocalMachine, type LocalMachineState } from './local-machine'

type DesktopHostnameState = {
  settled: boolean
  hostname?: string
}

/**
 * Resolve the machine this client is running on, shared by the Running page
 * and its sidebar badge. The result is stable across refetches and waits for
 * the asynchronous desktop hostname or loopback hub response before settling.
 */
export function useLocalMachine(
  response: ClaraRunningToolsResponse | undefined
): LocalMachineState {
  const { config } = useClaraConnection()
  const [desktop, setDesktop] = useState<DesktopHostnameState>(() => ({
    settled: !isDesktop,
  }))

  useEffect(() => {
    if (!isDesktop) return
    let cancelled = false
    void desktopHostname()
      .then((hostname) => {
        if (!cancelled) setDesktop({ settled: true, ...(hostname ? { hostname } : {}) })
      })
      .catch(() => {
        if (!cancelled) setDesktop({ settled: true })
      })
    return () => {
      cancelled = true
    }
  }, [])

  const hubMachineHostname = response?.hubMachine?.hostname
  const responseLoaded = response !== undefined

  return useMemo(
    () =>
      resolveLocalMachine({
        desktop: isDesktop,
        desktopSettled: desktop.settled,
        ...(desktop.hostname ? { desktopHostname: desktop.hostname } : {}),
        connection: config,
        ...(hubMachineHostname ? { hubMachineHostname } : {}),
        responseLoaded,
      }),
    [config, desktop.hostname, desktop.settled, hubMachineHostname, responseLoaded]
  )
}

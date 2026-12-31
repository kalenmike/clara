import { useEffect, useRef, useState } from 'react'
import { useClaraConnection } from '@clara/sdk-react'
import { CloseWarningDialog } from '@/components/desktop/close-warning-dialog'
import { isDesktop } from '@/lib/runtime'
import { readCloseWarningPreference, saveCloseWarningPreference } from './close-warning-settings'
import {
  createCloseWarningController,
  type CloseWarningController,
  type CloseWarningState,
} from './control-close-warning'
import {
  acknowledgeCloseRequest,
  cancelCloseRequest,
  finishClose,
  subscribeCloseRequests,
} from './desktop-close-bridge'
import { useCloseWarning } from './use-close-warning'

/**
 * Coordinates desktop close requests with the close-warning preference.
 * Mounted once at the app root inside the connected provider.
 */
export function DesktopCloseCoordinator() {
  const { client } = useClaraConnection()
  const clientRef = useRef(client)
  clientRef.current = client
  const [state, setState] = useState<CloseWarningState>(null)
  const controllerRef = useRef<CloseWarningController | null>(null)

  // Lets the hub resume threads that an earlier close ended. An older hub has no
  // route, and a failed report is sent again with the next connection.
  const reportedOpen = useRef(false)
  useEffect(() => {
    if (!client || !isDesktop || reportedOpen.current) return
    client.threadResume.clientOpened().then(
      () => {
        reportedOpen.current = true
      },
      () => undefined
    )
  }, [client])

  // Keeps the shell guard informed at startup and whenever the preference changes.
  useCloseWarning()

  useEffect(() => {
    const controller = createCloseWarningController({
      readPreference: readCloseWarningPreference,
      savePreference: saveCloseWarningPreference,
      getClient: () => clientRef.current,
      onChange: setState,
      acknowledge: acknowledgeCloseRequest,
      cancel: cancelCloseRequest,
      finish: finishClose,
    })
    controllerRef.current = controller
    const unsubscribe = subscribeCloseRequests((requestId) => {
      void controller.handleCloseRequest(requestId)
    })
    return () => {
      unsubscribe()
      controller.dispose()
      if (controllerRef.current === controller) controllerRef.current = null
    }
  }, [])

  if (!state) return null

  return (
    <CloseWarningDialog
      open
      initial={state.initial}
      remaining={state.remaining}
      dontAskAgain={state.dontAskAgain}
      automatic={state.automatic}
      ending={state.ending}
      onDontAskAgainChange={(checked) => controllerRef.current?.setDontAskAgain(checked)}
      onEndAndClose={() => void controllerRef.current?.endThreads()}
      onCloseKeepingRunning={() => controllerRef.current?.closeKeepingRunning()}
      onTryAgain={() => void controllerRef.current?.endThreads()}
      onCloseAnyway={() => controllerRef.current?.closeAnyway()}
      onCloseAdvisory={() => controllerRef.current?.closeAdvisory()}
      onCancel={() => controllerRef.current?.cancel()}
    />
  )
}

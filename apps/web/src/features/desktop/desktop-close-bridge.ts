import { isDesktop } from '@/lib/runtime'

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>
type Unlisten = () => void | Promise<void>
type Listen = (
  event: string,
  handler: (event: { payload: unknown }) => void
) => Promise<Unlisten> | Unlisten

type TauriGlobal = {
  core?: { invoke?: Invoke }
  event?: { listen?: Listen }
}

const CLOSE_REQUESTED_EVENT = 'clara-close-requested'
const SET_CLOSE_GUARD_COMMAND = 'set_close_guard'
const ACKNOWLEDGE_CLOSE_REQUEST_COMMAND = 'acknowledge_close_request'
const CANCEL_CLOSE_REQUEST_COMMAND = 'cancel_close_request'
const FINISH_CLOSE_COMMAND = 'finish_close'
const CLOSE_GUARD_ENABLED_ARG = 'enabled'
const CLOSE_REQUEST_ID_ARG = 'requestId'

function tauri(): TauriGlobal | undefined {
  if (!isDesktop || typeof window === 'undefined') return undefined
  try {
    return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__
  } catch {
    return undefined
  }
}

async function invokeShell(command: string, args: Record<string, unknown>): Promise<boolean> {
  const tauriGlobal = tauri()
  const invoke = tauriGlobal?.core?.invoke
  if (typeof invoke !== 'function') return false
  try {
    await invoke.call(tauriGlobal?.core, command, args)
    return true
  } catch {
    return false
  }
}

/** Tell the shell whether closing the window must ask before terminating. */
export function setCloseGuard(enabled: boolean): Promise<boolean> {
  return invokeShell(SET_CLOSE_GUARD_COMMAND, { [CLOSE_GUARD_ENABLED_ARG]: enabled })
}

export function acknowledgeCloseRequest(requestId: number): Promise<boolean> {
  return invokeShell(ACKNOWLEDGE_CLOSE_REQUEST_COMMAND, { [CLOSE_REQUEST_ID_ARG]: requestId })
}

export function cancelCloseRequest(requestId: number): Promise<boolean> {
  return invokeShell(CANCEL_CLOSE_REQUEST_COMMAND, { [CLOSE_REQUEST_ID_ARG]: requestId })
}

export function finishClose(requestId: number): Promise<boolean> {
  return invokeShell(FINISH_CLOSE_COMMAND, { [CLOSE_REQUEST_ID_ARG]: requestId })
}

export function parseCloseRequestPayload(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const requestId = (payload as { requestId?: unknown }).requestId
  return typeof requestId === 'number' && Number.isFinite(requestId) ? requestId : null
}

/** Listen for shell close requests. Returns a no-op cleanup on web or older shells. */
export function subscribeCloseRequests(handler: (requestId: number) => void): () => void {
  const listen = tauri()?.event?.listen
  if (typeof listen !== 'function') return () => {}

  let disposed = false
  let stop: (() => void) | undefined

  try {
    void Promise.resolve(
      listen(CLOSE_REQUESTED_EVENT, (event) => {
        const requestId = parseCloseRequestPayload(event?.payload)
        if (requestId !== null) handler(requestId)
      })
    )
      .then((unlisten) => {
        const stopListening = () => {
          try {
            void Promise.resolve(unlisten()).catch(() => {})
          } catch {
            // The listener is already gone.
          }
        }
        if (disposed) stopListening()
        else stop = stopListening
      })
      .catch(() => {})
  } catch {
    return () => {}
  }

  return () => {
    disposed = true
    stop?.()
    stop = undefined
  }
}

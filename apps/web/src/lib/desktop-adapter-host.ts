import { parseAdapterInstallKind, parseAdapterInstallLink } from '@clara/shared-types'
import { isDesktop } from './runtime'

type TauriGlobal = {
  core?: {
    invoke?: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
  }
  event?: {
    listen?: <T>(event: string, handler: (event: { payload: T }) => void) => Promise<() => void>
  }
}

function tauri(): TauriGlobal | undefined {
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__
}

export type AdapterHostLink = {
  code: string
  kind?: string
}

function readLink(value: string): AdapterHostLink | undefined {
  const code = parseAdapterInstallLink(value)
  if (!code) return undefined
  const kind = parseAdapterInstallKind(value)
  return { code, ...(kind ? { kind } : {}) }
}

/**
 * The shell stores a `clara://adapter?code=…` link until the webview can ask
 * for it.
 */
export async function takeAdapterHostLink(): Promise<AdapterHostLink | undefined> {
  const invoke = tauri()?.core?.invoke
  if (!isDesktop || !invoke) return undefined
  try {
    const link = await invoke<string | null>('adapter_take_link')
    return link ? readLink(link) : undefined
  } catch {
    return undefined
  }
}

/** Subscribe to links opened while the app is already running. */
export function subscribeAdapterHostLinks(handler: (link: AdapterHostLink) => void): () => void {
  const listen = tauri()?.event?.listen
  if (!isDesktop || !listen) return () => {}
  let disposed = false
  let unlisten: (() => void) | undefined
  void listen<string>('adapter-link', (event) => {
    const link = readLink(event.payload)
    if (link) handler(link)
  }).then((stop) => {
    if (disposed) stop()
    else unlisten = stop
  })
  return () => {
    disposed = true
    unlisten?.()
  }
}

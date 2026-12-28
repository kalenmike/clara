import { isDesktop } from '@/lib/runtime'
import type { AttentionKind } from './attention'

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

type NativeNotificationOptions = {
  title: string
  body?: string
  kind?: AttentionKind
  extra?: Record<string, unknown>
}

type DesktopNotificationAction = {
  url?: string
  threadID?: string
}

const NOTIFICATION_ACTION_EVENT = 'notification-action'

function tauri(): TauriGlobal | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__
}

/** True when this bundle runs in the desktop shell with its notification bridge. */
export function nativeNotificationsAvailable(): boolean {
  return isDesktop && typeof tauri()?.core?.invoke === 'function'
}

/**
 * Show a native banner without a native sound. Clara keeps its distinct Web
 * Audio motifs in the page, so the OS notification stays silent. The shell
 * chooses the icon and urgency from the notification kind.
 */
export async function showNativeNotification(input: NativeNotificationOptions): Promise<boolean> {
  const invoke = tauri()?.core?.invoke
  if (!invoke) return false

  const request: Record<string, unknown> = { title: input.title }
  if (input.body) request.body = input.body
  if (input.kind) request.kind = input.kind
  if (input.extra) request.extra = input.extra

  try {
    await invoke('show_desktop_notification', { request })
    return true
  } catch {
    return false
  }
}

function actionFromPayload(payload: unknown): DesktopNotificationAction | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined
  const extra = payload as Record<string, unknown>
  const url = typeof extra.url === 'string' && extra.url.length > 0 ? extra.url : undefined
  const threadID =
    typeof extra.threadID === 'string' && extra.threadID.length > 0 ? extra.threadID : undefined
  if (!url && !threadID) return undefined
  return {
    ...(url ? { url } : {}),
    ...(threadID ? { threadID } : {}),
  }
}

/** Listen for a click on a native notification. */
export function subscribeNativeNotificationActions(
  handler: (action: DesktopNotificationAction) => void
): () => void {
  const listen = tauri()?.event?.listen
  if (!listen) return () => {}

  let disposed = false
  let stop: (() => void) | undefined

  void Promise.resolve()
    .then(() =>
      listen(NOTIFICATION_ACTION_EVENT, (event) => {
        const action = actionFromPayload(event.payload)
        if (action) handler(action)
      })
    )
    .then((unlisten) => {
      const stopListening = () => {
        void Promise.resolve(unlisten()).catch(() => {})
      }
      if (disposed) stopListening()
      else stop = stopListening
    })
    .catch(() => {})

  return () => {
    disposed = true
    stop?.()
  }
}

/** Bring the desktop window forward after a notification click. */
export async function focusMainWindow(): Promise<void> {
  const invoke = tauri()?.core?.invoke
  if (!invoke) return
  try {
    await invoke('focus_main_window')
  } catch {
    // The window is already gone or the shell is older; navigation still runs.
  }
}

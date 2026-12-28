import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))

import {
  focusMainWindow,
  nativeNotificationsAvailable,
  showNativeNotification,
  subscribeNativeNotificationActions,
} from './native'

type TauriWindow = {
  __TAURI__?: {
    core?: { invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown> }
    event?: {
      listen?: (
        event: string,
        handler: (event: { payload: unknown }) => void
      ) => Promise<{ unlisten: () => Promise<void> } | (() => Promise<void>)>
    }
  }
}

const originalWindow = (globalThis as { window?: unknown }).window

function installWindow(value: TauriWindow | undefined): void {
  ;(globalThis as { window?: unknown }).window =
    value === undefined ? undefined : (value as unknown)
}

beforeEach(() => {
  installWindow(undefined)
})

afterEach(() => {
  installWindow(originalWindow as TauriWindow | undefined)
  vi.restoreAllMocks()
})

describe('native notifications', () => {
  it('is available only with the desktop notification bridge', () => {
    expect(nativeNotificationsAvailable()).toBe(false)

    installWindow({ __TAURI__: { core: {} } })
    expect(nativeNotificationsAvailable()).toBe(false)

    installWindow({ __TAURI__: { core: { invoke: vi.fn() } } })
    expect(nativeNotificationsAvailable()).toBe(true)
  })

  it('sends a title, body, kind, and click payload to the shell', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    installWindow({ __TAURI__: { core: { invoke } } })

    await expect(
      showNativeNotification({
        title: 'Clara · Ready for Review',
        body: 'Agent finished.',
        kind: 'review',
        extra: { url: '/s/project/t/thread', threadID: 'thread' },
      })
    ).resolves.toBe(true)
    expect(invoke).toHaveBeenCalledWith('show_desktop_notification', {
      request: {
        title: 'Clara · Ready for Review',
        body: 'Agent finished.',
        kind: 'review',
        extra: { url: '/s/project/t/thread', threadID: 'thread' },
      },
    })
  })

  it('omits empty body, kind, and extra fields', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    installWindow({ __TAURI__: { core: { invoke } } })

    await expect(showNativeNotification({ title: 'Clara' })).resolves.toBe(true)
    expect(invoke).toHaveBeenCalledWith('show_desktop_notification', {
      request: { title: 'Clara' },
    })
  })

  it('reports a failed native send instead of throwing', async () => {
    const invoke = vi.fn().mockRejectedValue(new Error('notification service unavailable'))
    installWindow({ __TAURI__: { core: { invoke } } })

    await expect(showNativeNotification({ title: 'Clara' })).resolves.toBe(false)
  })

  it('forwards click payloads from the notification event', async () => {
    let callback: ((event: { payload: unknown }) => void) | undefined
    const unlisten = vi.fn().mockResolvedValue(undefined)
    const listen = vi.fn((_event: string, handler: (event: { payload: unknown }) => void) => {
      callback = handler
      return Promise.resolve(unlisten)
    })
    installWindow({ __TAURI__: { core: { invoke: vi.fn() }, event: { listen } } })

    const handler = vi.fn()
    const stop = subscribeNativeNotificationActions(handler)
    await vi.waitFor(() =>
      expect(listen).toHaveBeenCalledWith('notification-action', expect.any(Function))
    )
    await Promise.resolve()

    callback?.({
      payload: { url: '/s/project/t/one', threadID: 'one', kind: 'question' },
    })
    expect(handler).toHaveBeenCalledWith({ url: '/s/project/t/one', threadID: 'one' })

    callback?.({ payload: { kind: 'question' } })
    expect(handler).toHaveBeenCalledTimes(1)

    stop()
    expect(unlisten).toHaveBeenCalledTimes(1)
  })

  it('focuses the main window through the shell command', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    installWindow({ __TAURI__: { core: { invoke } } })

    await focusMainWindow()
    expect(invoke).toHaveBeenCalledWith('focus_main_window')
  })
})

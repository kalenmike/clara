import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))

const playAttentionSound = vi.hoisted(() => vi.fn())

vi.mock('./sounds', () => ({ playAttentionSound }))

import {
  readNotificationPermission,
  requestNotificationPermission,
  showDesktopNotification,
  showLimitResetNotification,
  showTestDesktopNotification,
} from './notifier'
import { DEFAULT_NOTIFICATION_SETTINGS, saveNotificationSettings } from './settings'

const originalWindow = (globalThis as { window?: unknown }).window
const storage = new Map<string, string>()

function installDesktopWindow(
  invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>
): void {
  ;(globalThis as { window?: unknown }).window = {
    __TAURI__: { core: { invoke } },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  }
}

beforeEach(() => {
  storage.clear()
  playAttentionSound.mockClear()
  installDesktopWindow(async () => undefined)
  saveNotificationSettings(DEFAULT_NOTIFICATION_SETTINGS)
})

afterEach(() => {
  ;(globalThis as { window?: unknown }).window = originalWindow
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('desktop notification permission', () => {
  it('is granted by the desktop notification bridge', async () => {
    expect(readNotificationPermission()).toBe('granted')
    await expect(requestNotificationPermission()).resolves.toBe('granted')
  })

  it('sends a test notification through the native API and plays its sound', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    installDesktopWindow(invoke)

    await expect(showTestDesktopNotification()).resolves.toBe(true)
    expect(invoke).toHaveBeenCalledWith('show_desktop_notification', {
      request: {
        title: 'Clara · Test',
        body: 'Desktop notifications are working. Attention alerts will look like this.',
        kind: 'plan',
        extra: { threadID: 'test', kind: 'plan' },
      },
    })
    expect(playAttentionSound).toHaveBeenCalledWith(
      'plan',
      DEFAULT_NOTIFICATION_SETTINGS.volume,
      true
    )
  })

  it('keeps the test sound silent when Attention sounds are muted', async () => {
    saveNotificationSettings({ ...DEFAULT_NOTIFICATION_SETTINGS, sounds: false })
    const invoke = vi.fn().mockResolvedValue(undefined)
    installDesktopWindow(invoke)

    await expect(showTestDesktopNotification()).resolves.toBe(true)
    expect(playAttentionSound).not.toHaveBeenCalled()
  })

  it('sends Attention alerts with the thread URL and kind for routing and severity', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    installDesktopWindow(invoke)

    await showDesktopNotification({
      kind: 'question',
      threadID: 'thread-1',
      body: 'Agent is waiting on you in “Fix login”.',
      url: '/s/project/t/thread-1',
      onOpen: vi.fn(),
    })

    expect(invoke).toHaveBeenCalledWith('show_desktop_notification', {
      request: {
        title: 'Clara · Needs Input',
        body: 'Agent is waiting on you in “Fix login”.',
        kind: 'question',
        extra: {
          url: '/s/project/t/thread-1',
          threadID: 'thread-1',
          kind: 'question',
        },
      },
    })
  })

  it('sends limit-reset alerts with the payload title, body, URL, and kind', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    installDesktopWindow(invoke)
    const onOpen = vi.fn()

    await showLimitResetNotification({
      title: 'Claude limit reset',
      body: 'Your Claude Max weekly limit is available again.',
      url: '/',
      tag: 'clara:limit-reset:anthropic:seven_day',
      onOpen,
    })

    expect(invoke).toHaveBeenCalledWith('show_desktop_notification', {
      request: {
        title: 'Claude limit reset',
        body: 'Your Claude Max weekly limit is available again.',
        extra: { url: '/', kind: 'limit-reset' },
      },
    })
    expect(onOpen).not.toHaveBeenCalled()
  })
})

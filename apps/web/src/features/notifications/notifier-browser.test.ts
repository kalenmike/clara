import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/runtime', () => ({ isDesktop: false }))

const mocks = vi.hoisted(() => ({
  showNotification: vi.fn(),
  getServiceWorkerRegistration: vi.fn(),
}))

vi.mock('@clara/sdk/browser', () => ({
  getServiceWorkerRegistration: mocks.getServiceWorkerRegistration,
}))

import { showDesktopNotification, showLimitResetNotification } from './notifier'

type DirectNotification = {
  title: string
  options: NotificationOptions | undefined
  close: ReturnType<typeof vi.fn>
  onclick: (() => void) | null
}

function installDirectNotification(permission: NotificationPermission): {
  instances: DirectNotification[]
  focus: ReturnType<typeof vi.fn>
} {
  const instances: DirectNotification[] = []
  function FakeNotification(
    this: DirectNotification,
    title: string,
    options?: NotificationOptions
  ): void {
    this.title = title
    this.options = options
    this.close = vi.fn()
    this.onclick = null
    instances.push(this)
  }
  Object.assign(FakeNotification, { permission })
  const focus = vi.fn()
  vi.stubGlobal('Notification', FakeNotification)
  vi.stubGlobal('window', {
    Notification: FakeNotification,
    location: { pathname: '/', search: '' },
    focus,
  })
  return { instances, focus }
}

beforeEach(() => {
  mocks.showNotification.mockReset().mockResolvedValue(undefined)
  mocks.getServiceWorkerRegistration.mockReset().mockResolvedValue({
    showNotification: mocks.showNotification,
  })
  function FakeNotification(): void {
    throw new Error('unexpected direct notification')
  }
  Object.assign(FakeNotification, { permission: 'granted' })
  vi.stubGlobal('Notification', FakeNotification)
  vi.stubGlobal('window', {
    Notification: FakeNotification,
    location: { pathname: '/', search: '' },
    focus: vi.fn(),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('browser notification severity', () => {
  it('asks the system to keep errors and waiting input visible', async () => {
    for (const kind of ['error', 'question'] as const) {
      await showDesktopNotification({
        kind,
        threadID: 'thread-1',
        body: 'Needs attention.',
        url: '/s/project/t/thread-1',
        onOpen: vi.fn(),
      })
    }

    for (const [, options] of mocks.showNotification.mock.calls) {
      expect(options).toMatchObject({
        icon: '/favicon.png',
        badge: '/favicon.png',
        requireInteraction: true,
        silent: true,
      })
    }
  })

  it('lets finished replies dismiss normally', async () => {
    for (const kind of ['plan', 'review'] as const) {
      await showDesktopNotification({
        kind,
        threadID: 'thread-1',
        body: 'Finished.',
        url: '/s/project/t/thread-1',
        onOpen: vi.fn(),
      })
    }

    for (const [, options] of mocks.showNotification.mock.calls) {
      expect(options).toMatchObject({ requireInteraction: false })
    }
  })
})

describe('browser limit-reset notifications', () => {
  it('shows the payload through the service worker with its tag and click data', async () => {
    await showLimitResetNotification({
      title: 'Claude limit reset',
      body: 'Your weekly limit is available again.',
      url: '/',
      tag: 'clara:limit-reset:anthropic:seven_day',
      onOpen: vi.fn(),
    })

    expect(mocks.showNotification).toHaveBeenCalledWith('Claude limit reset', {
      body: 'Your weekly limit is available again.',
      tag: 'clara:limit-reset:anthropic:seven_day',
      icon: '/favicon.png',
      badge: '/favicon.png',
      silent: true,
      data: { url: '/', kind: 'limit-reset' },
    })
  })

  it('falls back to a page notification and routes its click through onOpen', async () => {
    mocks.getServiceWorkerRegistration.mockResolvedValue(null)
    const { instances, focus } = installDirectNotification('granted')
    const onOpen = vi.fn()

    await showLimitResetNotification({
      title: 'Claude limit reset',
      body: 'Your weekly limit is available again.',
      url: '/',
      tag: 'clara:limit-reset:anthropic:seven_day',
      onOpen,
    })

    expect(instances).toHaveLength(1)
    expect(instances[0]?.title).toBe('Claude limit reset')
    expect(instances[0]?.options).toEqual({
      body: 'Your weekly limit is available again.',
      tag: 'clara:limit-reset:anthropic:seven_day',
      icon: '/favicon.png',
      badge: '/favicon.png',
      silent: true,
      data: { url: '/', kind: 'limit-reset' },
    })

    instances[0]?.onclick?.()

    expect(focus).toHaveBeenCalledOnce()
    expect(instances[0]?.close).toHaveBeenCalledOnce()
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('does nothing when notification permission is not granted', async () => {
    installDirectNotification('default')
    const onOpen = vi.fn()

    await showLimitResetNotification({
      title: 'Claude limit reset',
      body: 'Your weekly limit is available again.',
      url: '/',
      tag: 'clara:limit-reset:anthropic:seven_day',
      onOpen,
    })

    expect(mocks.showNotification).not.toHaveBeenCalled()
    expect(onOpen).not.toHaveBeenCalled()
  })
})

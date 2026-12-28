import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/runtime', () => ({ isDesktop: false }))

const mocks = vi.hoisted(() => ({
  showNotification: vi.fn(),
  getServiceWorkerRegistration: vi.fn(),
}))

vi.mock('@clara/sdk/browser', () => ({
  getServiceWorkerRegistration: mocks.getServiceWorkerRegistration,
}))

import { showDesktopNotification } from './notifier'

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

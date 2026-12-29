import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  clearCachedAppData: vi.fn(),
  reloadPage: vi.fn(),
  toast: {
    loading: vi.fn(() => 'clear-cache-toast'),
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/features/pwa/update-store', () => ({
  clearCachedAppData: mocks.clearCachedAppData,
  reloadPage: mocks.reloadPage,
}))

vi.mock('@clara/ui/components/sonner', () => ({ toast: mocks.toast }))

import {
  CLEAR_CACHE_RELOAD_DELAY_MS,
  clearCachedAppDataWithFeedback,
} from './clear-cached-app-data'

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.clearCachedAppData.mockResolvedValue(true)
})

afterEach(() => {
  vi.useRealTimers()
})

async function finishReloadDelay(action: Promise<void>) {
  await vi.advanceTimersByTimeAsync(CLEAR_CACHE_RELOAD_DELAY_MS)
  await action
}

describe('clearCachedAppDataWithFeedback', () => {
  it('shows progress, then a success toast before reloading', async () => {
    const action = clearCachedAppDataWithFeedback()

    expect(mocks.toast.loading).toHaveBeenCalledWith('Clearing cached app data…')

    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.toast.success).toHaveBeenCalledWith('Cached app data cleared', {
      id: 'clear-cache-toast',
      description: 'Reloading Clara to download the current build.',
    })
    expect(mocks.reloadPage).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(CLEAR_CACHE_RELOAD_DELAY_MS - 1)
    expect(mocks.reloadPage).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await action

    expect(mocks.toast.error).not.toHaveBeenCalled()
    expect(mocks.reloadPage).toHaveBeenCalledOnce()
  })

  it('shows an error toast and still reloads when clearing fails', async () => {
    mocks.clearCachedAppData.mockResolvedValue(false)

    const action = clearCachedAppDataWithFeedback()
    await vi.advanceTimersByTimeAsync(0)

    expect(mocks.toast.error).toHaveBeenCalledWith('Could not clear cached app data', {
      id: 'clear-cache-toast',
      description: 'Reloading Clara anyway.',
    })
    expect(mocks.toast.success).not.toHaveBeenCalled()

    await finishReloadDelay(action)
    expect(mocks.reloadPage).toHaveBeenCalledOnce()
  })

  it('reuses the in-flight clear when clicked twice', async () => {
    let resolveClear!: (cleared: boolean) => void
    mocks.clearCachedAppData.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveClear = resolve
      })
    )

    const first = clearCachedAppDataWithFeedback()
    const second = clearCachedAppDataWithFeedback()

    expect(second).toBe(first)
    expect(mocks.clearCachedAppData).toHaveBeenCalledOnce()
    expect(mocks.toast.loading).toHaveBeenCalledOnce()

    resolveClear(true)
    await vi.advanceTimersByTimeAsync(0)
    await finishReloadDelay(first)
    expect(mocks.reloadPage).toHaveBeenCalledOnce()
  })
})

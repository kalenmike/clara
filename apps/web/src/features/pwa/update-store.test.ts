import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearCachedAppData } from './update-store'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('clearCachedAppData', () => {
  it('unregisters the worker and deletes every cache', async () => {
    const unregister = vi.fn().mockResolvedValue(true)
    const getRegistration = vi.fn().mockResolvedValue({ unregister })
    const keys = vi.fn().mockResolvedValue(['shell', 'assets'])
    const deleteCache = vi.fn().mockResolvedValue(true)
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration } })
    vi.stubGlobal('caches', { keys, delete: deleteCache })
    vi.stubGlobal('window', { caches: { keys, delete: deleteCache } })

    await expect(clearCachedAppData()).resolves.toBe(true)

    expect(getRegistration).toHaveBeenCalledOnce()
    expect(unregister).toHaveBeenCalledOnce()
    expect(deleteCache).toHaveBeenCalledWith('shell')
    expect(deleteCache).toHaveBeenCalledWith('assets')
  })

  it('still clears caches when no worker is registered', async () => {
    const keys = vi.fn().mockResolvedValue([])
    const deleteCache = vi.fn().mockResolvedValue(true)
    const getRegistration = vi.fn().mockResolvedValue(null)
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration } })
    vi.stubGlobal('caches', { keys, delete: deleteCache })
    vi.stubGlobal('window', { caches: { keys, delete: deleteCache } })

    await expect(clearCachedAppData()).resolves.toBe(true)

    expect(keys).toHaveBeenCalledOnce()
    expect(deleteCache).not.toHaveBeenCalled()
  })

  it('reports a failure instead of throwing or reloading', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('navigator', {
      serviceWorker: { getRegistration: vi.fn().mockRejectedValue(new Error('blocked')) },
    })
    vi.stubGlobal('window', {})

    await expect(clearCachedAppData()).resolves.toBe(false)
    expect(warn).toHaveBeenCalledOnce()
  })

  it('does not require the Cache API', async () => {
    const getRegistration = vi.fn().mockResolvedValue(null)
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration } })
    vi.stubGlobal('window', {})

    await expect(clearCachedAppData()).resolves.toBe(true)
  })
})

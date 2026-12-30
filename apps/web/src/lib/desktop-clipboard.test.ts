import { afterEach, describe, expect, it, vi } from 'vitest'

import { desktopClipboardImage } from './desktop-clipboard'

function installInvoke(invoke: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('window', { __TAURI__: { core: { invoke } } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('desktopClipboardImage', () => {
  it('does nothing outside the desktop shell', async () => {
    vi.stubGlobal('window', {})
    await expect(desktopClipboardImage()).resolves.toBeNull()
  })

  it('turns a native clipboard image into an unnamed image file', async () => {
    const invoke = vi.fn().mockResolvedValue('data:image/png;base64,AQID')
    installInvoke(invoke)

    const file = await desktopClipboardImage()

    expect(invoke).toHaveBeenCalledWith('clipboard_image')
    expect(file?.name).toBe('')
    expect(file?.type).toBe('image/png')
    expect(Array.from(new Uint8Array(await file!.arrayBuffer()))).toEqual([1, 2, 3])
  })

  it('ignores clipboards without an image', async () => {
    installInvoke(vi.fn().mockResolvedValue(null))
    await expect(desktopClipboardImage()).resolves.toBeNull()
  })

  it('rejects non-image and malformed clipboard responses', async () => {
    installInvoke(vi.fn().mockResolvedValue('data:text/plain;base64,aGVsbG8='))
    await expect(desktopClipboardImage()).resolves.toBeNull()

    installInvoke(vi.fn().mockResolvedValue('data:image/png;base64,***'))
    await expect(desktopClipboardImage()).resolves.toBeNull()
  })

  it('keeps a failed native read non-fatal', async () => {
    installInvoke(vi.fn().mockRejectedValue(new Error('clipboard unavailable')))
    await expect(desktopClipboardImage()).resolves.toBeNull()
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveArtifact } from './artifact-save'

const bytes = new Uint8Array([1, 2, 3])

describe('saveArtifact', () => {
  it('saves complete bytes during the click without fetching again', async () => {
    const saveBlob = vi.fn()
    const pick = vi.fn()
    const load = vi.fn()

    const saved = saveArtifact({ name: 'shot.png', held: bytes, load }, { saveBlob, pick })
    expect(saveBlob).toHaveBeenCalledWith(bytes, 'shot.png')

    await expect(saved).resolves.toEqual({ status: 'saved' })
    expect(pick).not.toHaveBeenCalled()
    expect(load).not.toHaveBeenCalled()
  })
})

describe('choosing a save destination first', () => {
  it('fetches only after the destination is chosen', async () => {
    const order: string[] = []
    const write = vi.fn(async () => {
      order.push('write')
    })
    const load = vi.fn(async () => {
      order.push('load')
      return bytes
    })
    const pick = vi.fn(() => {
      order.push('pick')
      return Promise.resolve({ write })
    })

    await expect(
      saveArtifact({ name: 'report.pdf', load }, { saveBlob: vi.fn(), pick })
    ).resolves.toEqual({ status: 'saved' })
    expect(order).toEqual(['pick', 'load', 'write'])
    expect(write).toHaveBeenCalledWith(bytes)
  })

  it('stops without fetching when the save destination is cancelled', async () => {
    const load = vi.fn(async () => bytes)

    await expect(
      saveArtifact(
        { name: 'report.pdf', load },
        { saveBlob: vi.fn(), pick: async () => 'cancelled' as const }
      )
    ).resolves.toEqual({ status: 'cancelled' })
    expect(load).not.toHaveBeenCalled()
  })
})

describe('cleaning up a chosen destination', () => {
  it('releases it when the transfer fails', async () => {
    const cancel = vi.fn(async () => {})
    const write = vi.fn(async () => {})
    const failure = new Error('disconnected')

    await expect(
      saveArtifact(
        {
          name: 'report.pdf',
          load: async () => {
            throw failure
          },
        },
        { saveBlob: vi.fn(), pick: async () => ({ write, cancel }) }
      )
    ).rejects.toBe(failure)
    expect(cancel).toHaveBeenCalledOnce()
    expect(write).not.toHaveBeenCalled()
  })
})

describe('without a save picker', () => {
  it('keeps fetched bytes ready for an explicit save click', async () => {
    const saveBlob = vi.fn()
    const result = await saveArtifact(
      { name: 'report.pdf', load: async () => bytes },
      { saveBlob, pick: async () => 'unsupported' as const }
    )

    expect(result.status).toBe('ready')
    expect(saveBlob).not.toHaveBeenCalled()
    if (result.status === 'ready') result.save()
    expect(saveBlob).toHaveBeenCalledWith(bytes, 'report.pdf')
  })
})

describe('the browser save picker', () => {
  it('writes to a destination chosen before fetching', async () => {
    const order: string[] = []
    const write = vi.fn(async (_blob: Blob) => {
      order.push('write')
    })
    const close = vi.fn(async () => {})
    const createWritable = vi.fn(async () => ({ write, close }))
    const picker = vi.fn(async () => {
      order.push('pick')
      return { createWritable }
    })
    vi.stubGlobal('window', { showSaveFilePicker: picker })

    await expect(
      saveArtifact({
        name: 'shot.png',
        load: async () => {
          order.push('load')
          return bytes
        },
      })
    ).resolves.toEqual({ status: 'saved' })
    expect(picker).toHaveBeenCalledWith({ suggestedName: 'shot.png' })
    expect(order).toEqual(['pick', 'load', 'write'])
    expect(close).toHaveBeenCalledOnce()
    const saved = await (write.mock.calls[0]?.[0] as Blob).arrayBuffer()
    expect([...new Uint8Array(saved)]).toEqual([1, 2, 3])
  })

  it('treats a dismissed browser save picker as a cancellation', async () => {
    const picker = vi.fn(async () => {
      throw new DOMException('The user aborted a request.', 'AbortError')
    })
    vi.stubGlobal('window', { showSaveFilePicker: picker })
    const load = vi.fn(async () => bytes)

    await expect(saveArtifact({ name: 'shot.png', load })).resolves.toEqual({
      status: 'cancelled',
    })
    expect(load).not.toHaveBeenCalled()
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

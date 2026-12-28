import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveArtifact } from './artifact-save'

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))

const bytes = new Uint8Array([1, 2, 3])

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('desktop artifact saves', () => {
  it('picks a destination, fetches the file, and writes it through the shell', async () => {
    const order: string[] = []
    const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
      order.push(command)
      if (command === 'artifact_save_pick') return 'artifact-1'
      if (command === 'artifact_save_write') {
        expect(args).toEqual({ token: 'artifact-1', data: 'AQID' })
        return undefined
      }
      throw new Error(`Unexpected command: ${command}`)
    })
    vi.stubGlobal('window', { __TAURI__: { core: { invoke } } })

    await expect(
      saveArtifact({
        name: 'shot.png',
        load: async () => {
          order.push('load')
          return bytes
        },
      })
    ).resolves.toEqual({ status: 'saved' })
    expect(order).toEqual(['artifact_save_pick', 'load', 'artifact_save_write'])
  })

  it('does not fetch when the desktop save dialog is cancelled', async () => {
    const invoke = vi.fn(async () => null)
    vi.stubGlobal('window', { __TAURI__: { core: { invoke } } })
    const load = vi.fn(async () => bytes)

    await expect(saveArtifact({ name: 'shot.png', load })).resolves.toEqual({
      status: 'cancelled',
    })
    expect(load).not.toHaveBeenCalled()
  })

  it('falls back to a ready save when an older shell has no save commands', async () => {
    const invoke = vi.fn(async () => {
      throw new Error('command not found')
    })
    vi.stubGlobal('window', { __TAURI__: { core: { invoke } } })

    const result = await saveArtifact({ name: 'shot.png', load: async () => bytes })
    expect(result.status).toBe('ready')
  })
})

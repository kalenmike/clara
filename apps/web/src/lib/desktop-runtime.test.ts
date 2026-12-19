import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))

type TauriWindow = {
  __TAURI__?: {
    core?: { invoke?: (command: string) => Promise<unknown> }
  }
}

const originalWindow = (globalThis as { window?: unknown }).window

function installWindow(value: TauriWindow | undefined): void {
  ;(globalThis as { window?: unknown }).window =
    value === undefined ? undefined : (value as unknown)
}

beforeEach(() => {
  vi.resetModules()
})

afterEach(() => {
  installWindow(originalWindow as TauriWindow | undefined)
  vi.restoreAllMocks()
})

async function loadHostname(): Promise<() => Promise<string | undefined>> {
  const module = await import('./desktop-runtime')
  return module.desktopHostname
}

describe('desktopHostname', () => {
  it('asks the desktop shell once and trims the hostname', async () => {
    const invoke = vi.fn().mockResolvedValue('  jet-laptop  ')
    installWindow({ __TAURI__: { core: { invoke } } })
    const hostname = await loadHostname()

    const [first, second] = await Promise.all([hostname(), hostname()])

    expect(first).toBe('jet-laptop')
    expect(second).toBe('jet-laptop')
    expect(await hostname()).toBe('jet-laptop')
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith('local_hostname')
  })

  it('ignores an empty or non-string answer', async () => {
    installWindow({ __TAURI__: { core: { invoke: vi.fn().mockResolvedValue('   ') } } })
    expect(await (await loadHostname())()).toBeUndefined()

    vi.resetModules()
    installWindow({ __TAURI__: { core: { invoke: vi.fn().mockResolvedValue(42) } } })
    expect(await (await loadHostname())()).toBeUndefined()

    vi.resetModules()
    installWindow({ __TAURI__: { core: { invoke: vi.fn().mockResolvedValue(null) } } })
    expect(await (await loadHostname())()).toBeUndefined()
  })

  it('returns undefined when the bridge is missing or fails, then retries', async () => {
    installWindow(undefined)
    expect(await (await loadHostname())()).toBeUndefined()

    vi.resetModules()
    const invoke = vi
      .fn()
      .mockRejectedValueOnce(new Error('command unavailable'))
      .mockResolvedValueOnce('jet-laptop')
    installWindow({ __TAURI__: { core: { invoke } } })
    const hostname = await loadHostname()

    expect(await hostname()).toBeUndefined()
    expect(await hostname()).toBe('jet-laptop')
    expect(invoke).toHaveBeenCalledTimes(2)
  })
})

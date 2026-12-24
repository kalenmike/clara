import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesktopHost, hubInstallCommand } from './desktop-onboarding'

afterEach(() => vi.unstubAllGlobals())

describe('createDesktopHost', () => {
  it('maps each action to one fixed shell command', async () => {
    const claim = { username: 'kim', login: { token: 'login', remember: true } }
    const invoke = vi.fn(async (command: string) =>
      command === 'onboarding_claim' ? claim : { state: 'needs-owner' }
    )
    vi.stubGlobal('window', { __TAURI__: { core: { invoke } } })
    const host = createDesktopHost()
    const input = { username: 'kim', password: 'a long password', startAtLogin: true }

    expect(await host.status()).toEqual({ state: 'needs-owner' })
    expect(await host.claim(input)).toEqual(claim)
    expect(invoke.mock.calls).toEqual([
      ['onboarding_status', undefined],
      ['onboarding_claim', { input }],
    ])
  })

  it('fails readably without the shell', async () => {
    vi.stubGlobal('window', {})
    await expect(createDesktopHost().status()).rejects.toThrow('could not look for a hub')
  })
})

describe('hubInstallCommand', () => {
  it('installs only the hub, with the command for this system', () => {
    expect(hubInstallCommand('Mozilla/5.0 (Windows NT 10.0)')).toContain('install.ps1 | iex')
    expect(hubInstallCommand('Mozilla/5.0 (X11; Linux x86_64)')).toMatch(/--no-desktop$/)
  })
})

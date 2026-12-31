import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { TerminalOpenError, openTerminal } from '../src/terminal.mjs'

function terminalSpawn({ failing = [] } = {}) {
  const calls = []
  const spawnImpl = (command, args, options) => {
    calls.push({ command, args: [...args], options })
    const child = new EventEmitter()
    child.unref = () => {}
    queueMicrotask(() => {
      if (failing.includes(command)) {
        const error = new Error(`spawn ${command} ENOENT`)
        error.code = 'ENOENT'
        child.emit('error', error)
      } else {
        child.emit('spawn')
      }
    })
    return child
  }
  spawnImpl.calls = calls
  return spawnImpl
}

describe('open terminal', () => {
  it('uses the configured terminal command in the checkout root', async () => {
    const spawnImpl = terminalSpawn()
    const result = await openTerminal({
      root: '/repo',
      env: { TERMINAL: 'my-term --profile dev' },
      platform: 'linux',
      spawnImpl,
    })
    expect(result).toEqual({ command: 'my-term', args: ['--profile', 'dev'], configured: true })
    expect(spawnImpl.calls[0]).toMatchObject({
      command: 'my-term',
      args: ['--profile', 'dev'],
      options: { cwd: '/repo', detached: true, stdio: 'ignore' },
    })
  })

  it('adds the working-directory flag for a configured terminal that needs one', async () => {
    const spawnImpl = terminalSpawn()
    await openTerminal({
      root: '/repo',
      env: { TERMINAL: 'gnome-terminal' },
      platform: 'linux',
      spawnImpl,
    })
    expect(spawnImpl.calls[0].args).toEqual(['--working-directory', '/repo'])
  })

  it('falls back to platform terminals when the first launcher is missing', async () => {
    const spawnImpl = terminalSpawn({ failing: ['x-terminal-emulator'] })
    const result = await openTerminal({
      root: '/repo',
      env: {},
      platform: 'linux',
      spawnImpl,
    })
    expect(result.command).toBe('gnome-terminal')
    expect(result.configured).toBe(false)
    expect(spawnImpl.calls.map((call) => call.command)).toEqual([
      'x-terminal-emulator',
      'gnome-terminal',
    ])
    expect(spawnImpl.calls[1].args).toEqual(['--working-directory', '/repo'])
  })

  it('opens Terminal on macOS in the checkout root', async () => {
    const spawnImpl = terminalSpawn()
    const result = await openTerminal({
      root: '/repo',
      env: {},
      platform: 'darwin',
      spawnImpl,
    })
    expect(result.command).toBe('open')
    expect(spawnImpl.calls[0]).toMatchObject({
      command: 'open',
      args: ['-a', 'Terminal', '/repo'],
      options: { cwd: '/repo' },
    })
  })

  it('reports how to configure a terminal when no launcher works', async () => {
    const spawnImpl = terminalSpawn({
      failing: [
        'x-terminal-emulator',
        'gnome-terminal',
        'konsole',
        'xfce4-terminal',
        'kitty',
        'alacritty',
        'wezterm',
        'foot',
        'xterm',
      ],
    })
    await expect(
      openTerminal({ root: '/repo', env: {}, platform: 'linux', spawnImpl })
    ).rejects.toThrow(TerminalOpenError)
    await expect(
      openTerminal({ root: '/repo', env: {}, platform: 'linux', spawnImpl })
    ).rejects.toThrow(/\$TERMINAL/)
  })
})

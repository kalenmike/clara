import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WakeEvent } from './provider'

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))

import { desktopWakeBackend, parseWakeCapabilities, parseWakeEvent } from './desktop-provider'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

let invoke: ReturnType<typeof vi.fn>
let listen: ReturnType<typeof vi.fn>
let unlisten: ReturnType<typeof vi.fn>
let eventHandler: ((event: { payload: unknown }) => void) | undefined

function respond(command: string, value: unknown) {
  invoke.mockImplementation(async (called: string) => {
    if (called === command) return value
    return undefined
  })
}

beforeEach(() => {
  unlisten = vi.fn()
  eventHandler = undefined
  listen = vi.fn((_event: string, handler: (event: { payload: unknown }) => void) => {
    eventHandler = handler
    return Promise.resolve(unlisten)
  })
  invoke = vi.fn(async () => undefined)
  vi.stubGlobal('window', { __TAURI__: { core: { invoke }, event: { listen } } })
})

afterEach(() => vi.unstubAllGlobals())

const CHECK = {
  backend: 'blab',
  reachable: true,
  available: true,
  requiredModel: true,
  voiceInputReady: true,
  models: [{ id: 'hey_clara', name: 'Hey Clara' }, 'hey_jarvis'],
  default: 'hey_clara',
  threshold: { min: 0.3, max: 0.9, default: 0.6 },
}

describe('desktop wake backend', () => {
  it('checks capabilities and sends only the backend, model, and threshold', async () => {
    respond('wake_check', CHECK)
    const backend = desktopWakeBackend()
    await expect(backend.check('blab')).resolves.toEqual({
      backend: 'blab',
      reachable: true,
      available: true,
      requiredModel: true,
      voiceInputReady: true,
      models: [
        { id: 'hey_clara', name: 'Hey Clara' },
        { id: 'hey_jarvis', name: 'hey_jarvis' },
      ],
      default: 'hey_clara',
      threshold: { min: 0.3, max: 0.9, default: 0.6 },
    })
    expect(invoke).toHaveBeenCalledWith('wake_check', { backend: 'blab' })

    await backend.start('blab', 'hey_clara', 0.65)
    expect(invoke).toHaveBeenLastCalledWith('wake_start', {
      backend: 'blab',
      model: 'hey_clara',
      threshold: 0.65,
    })
    await backend.start('blab', 'hey_clara')
    expect(invoke).toHaveBeenLastCalledWith('wake_start', {
      backend: 'blab',
      model: 'hey_clara',
    })
    await backend.monitor('blab')
    expect(invoke).toHaveBeenLastCalledWith('wake_monitor', { backend: 'blab' })
    await backend.monitor('blab', 1200)
    expect(invoke).toHaveBeenLastCalledWith('wake_monitor', {
      backend: 'blab',
      silenceMs: 1200,
    })
    await backend.pause('blab')
    expect(invoke).toHaveBeenLastCalledWith('wake_pause', { backend: 'blab' })
    await backend.resume('blab')
    expect(invoke).toHaveBeenLastCalledWith('wake_resume', { backend: 'blab' })
    await backend.stop('blab')
    expect(invoke).toHaveBeenLastCalledWith('wake_stop', { backend: 'blab' })
    for (const [, args] of invoke.mock.calls.slice(2)) {
      expect(Object.keys(args as Record<string, unknown>).sort()).toEqual(
        expect.arrayContaining(['backend'])
      )
      expect(Object.keys(args as Record<string, unknown>)).not.toEqual(
        expect.arrayContaining(['url'])
      )
      expect(Object.keys(args as Record<string, unknown>)).not.toContain('token')
      expect(Object.keys(args as Record<string, unknown>)).not.toContain('path')
      expect(Object.keys(args as Record<string, unknown>)).not.toContain('command')
    }
  })

  it('normalizes a numeric threshold fallback and rejects malformed capabilities', () => {
    expect(parseWakeCapabilities({ ...CHECK, threshold: 0.5 })).toMatchObject({
      threshold: { min: 0, max: 1, default: 0.5 },
    })
    expect(
      parseWakeCapabilities({
        ...CHECK,
        default: undefined,
        available: false,
        reason: '  No wake models are installed.  ',
      })
    ).toMatchObject({
      default: null,
      available: false,
      reason: 'No wake models are installed.',
    })
    expect(parseWakeCapabilities({ ...CHECK, reason: '   ' })).not.toHaveProperty('reason')
    expect(() => parseWakeCapabilities({ ...CHECK, threshold: {} })).toThrow('invalid threshold')
    expect(() =>
      parseWakeCapabilities({ ...CHECK, threshold: { min: 0.8, max: 0.2, default: 0.5 } })
    ).toThrow('invalid threshold')
    expect(() => parseWakeCapabilities(null)).toThrow('invalid response')
    expect(parseWakeCapabilities({ ...CHECK, models: 'nope' }).models).toEqual([])
  })

  it('maps shell error codes and preserves the shell message', async () => {
    invoke.mockRejectedValueOnce({ code: 'not-running' })
    const backend = desktopWakeBackend()
    await expect(backend.start('blab', 'hey_clara')).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Blab is not running. Start it and try again.',
    })
    invoke.mockRejectedValueOnce({
      code: 'not-ready',
      message: 'Blab is still starting.',
    })
    await expect(backend.check('blab')).rejects.toMatchObject({
      code: 'service',
      message: 'Blab is still starting.',
    })
  })

  it('subscribes to normalized wake events and cleans up the listener', async () => {
    const backend = desktopWakeBackend()
    const received: WakeEvent[] = []
    const off = await backend.listen((event) => received.push(event))
    expect(listen).toHaveBeenCalledWith('wake-event', expect.any(Function))

    eventHandler?.({ payload: { type: 'listening' } })
    eventHandler?.({ payload: { type: 'paused' } })
    eventHandler?.({ payload: { type: 'resumed' } })
    eventHandler?.({
      payload: { type: 'monitoring', model: 'hey_clara', silenceMs: 1200 },
    })
    eventHandler?.({ payload: { type: 'speech' } })
    eventHandler?.({
      payload: { type: 'silence', reason: 'silence', durationMs: 1450 },
    })
    eventHandler?.({ payload: { type: 'silence', reason: 'no-speech' } })
    eventHandler?.({
      payload: { type: 'wake', model: 'hey_clara', score: 0.91, timestamp: 123 },
    })
    eventHandler?.({ payload: { type: 'error', code: 'connection-lost', message: 'Gone.' } })
    eventHandler?.({ payload: { type: 'unknown' } })
    eventHandler?.({ payload: { type: 'wake', model: ' ' } })
    eventHandler?.({ payload: { type: 'monitoring', model: 'hey_clara' } })
    eventHandler?.({ payload: { type: 'monitoring', model: 'hey_clara', silenceMs: -1 } })
    eventHandler?.({ payload: { type: 'silence', reason: 'future' } })
    eventHandler?.({ payload: { type: 'silence', reason: 'silence', durationMs: 'long' } })

    expect(received).toEqual([
      { type: 'listening' },
      { type: 'paused' },
      { type: 'resumed' },
      { type: 'monitoring', model: 'hey_clara', silenceMs: 1200 },
      { type: 'speech' },
      { type: 'silence', reason: 'silence', durationMs: 1450 },
      { type: 'silence', reason: 'no-speech' },
      { type: 'wake', model: 'hey_clara', score: 0.91, timestamp: 123 },
      { type: 'error', code: 'connection-lost', message: 'Gone.' },
    ])
    expect(parseWakeEvent(null)).toBeUndefined()
    expect(parseWakeEvent({ type: 'error' })).toEqual({
      type: 'error',
      code: 'unknown',
      message: 'Blab reported an error.',
    })

    off()
    await settle()
    expect(unlisten).toHaveBeenCalledOnce()
  })

  it('is unsupported without the shell bridge', async () => {
    vi.stubGlobal('window', {})
    const backend = desktopWakeBackend()
    expect(backend.supported()).toBe(false)
    await expect(backend.check('blab')).rejects.toMatchObject({ code: 'unsupported' })
    await expect(backend.listen(() => {})).rejects.toMatchObject({ code: 'unsupported' })
  })
})

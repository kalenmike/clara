import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SpeechSessionEvent } from './provider'

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))

type DesktopModule = typeof import('./desktop-provider')

let desktopSpeechBackends: DesktopModule['desktopSpeechBackends']
let desktopProvider: DesktopModule['desktopProvider']
let desktopSpeechError: DesktopModule['desktopSpeechError']

let replies: Record<string, (args?: Record<string, unknown>) => Promise<unknown> | unknown>
let invoke: ReturnType<typeof vi.fn>
let listen: ReturnType<typeof vi.fn>
let unlisten: ReturnType<typeof vi.fn>
let eventHandler: ((event: { payload: unknown }) => void) | undefined

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(async () => {
  vi.resetModules()
  const mod = await import('./desktop-provider')
  desktopSpeechBackends = mod.desktopSpeechBackends
  desktopProvider = mod.desktopProvider
  desktopSpeechError = mod.desktopSpeechError
  replies = {}
  eventHandler = undefined
  unlisten = vi.fn()
  listen = vi.fn((_event: string, handler: (event: { payload: unknown }) => void) => {
    eventHandler = handler
    return Promise.resolve(unlisten)
  })
  invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    const reply = replies[command]
    return reply ? await reply(args) : undefined
  })
  vi.stubGlobal('window', { __TAURI__: { core: { invoke }, event: { listen } } })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const capabilities = {
  voices: [{ id: 'voice-1', name: 'Voice One', language: 'en', gender: 'female' }],
  defaultVoice: 'voice-1',
  speed: { min: 0.5, max: 2, default: 1 },
  sampleRate: 24_000,
  outputs: ['local'],
}

function startSession(onEvent = vi.fn()) {
  const provider = desktopProvider('blab')
  if (!provider) throw new Error('desktop provider was not created')
  const session = provider.start({
    utteranceId: 'utterance-1',
    voice: 'voice-1',
    speed: 1.25,
    onEvent,
  })
  return { session, onEvent }
}

function emit(payload: unknown) {
  eventHandler?.({ payload })
}

describe('desktop speech backend', () => {
  it('lists backends and checks capabilities through the shell', async () => {
    replies.speech_backends = async () => [
      { id: 'blab', name: 'Blab', description: 'Local speech service' },
      { nope: true },
    ]
    replies.speech_check = async () => capabilities

    await expect(desktopSpeechBackends()).resolves.toEqual([
      { id: 'blab', name: 'Blab', description: 'Local speech service' },
    ])
    const provider = desktopProvider('blab')
    expect(provider?.supported()).toBe(true)
    await expect(provider?.check()).resolves.toEqual(capabilities)
    expect(invoke).toHaveBeenCalledWith('speech_backends', undefined)
    expect(invoke).toHaveBeenCalledWith('speech_check', { backend: 'blab' })
  })

  it.each([
    ['not-installed', 'unsupported', 'Blab is not installed. Install Blab and try again.'],
    ['not-running', 'unavailable', 'Blab is not running. Start Blab and try again.'],
    ['not-ready', 'service', 'Blab is not ready yet. Try again in a moment.'],
    ['busy', 'busy', 'Blab is busy with other speech. Stop it and try again.'],
    ['unknown', 'unknown', 'Voice output could not start.'],
  ] as const)('maps the %s shell error to %s', async (desktopCode, code, message) => {
    replyError('speech_check', { code: desktopCode })
    const provider = desktopProvider('blab')
    await expect(provider?.check()).rejects.toMatchObject({ code, message })
  })

  it('keeps the shell message when it names the problem', async () => {
    replyError('speech_check', {
      code: 'not-running',
      message: 'Blab is not running. Start Blab and try again.',
    })
    const provider = desktopProvider('blab')
    await expect(provider?.check()).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Blab is not running. Start Blab and try again.',
    })
  })

  it('is unsupported without the shell bridge', async () => {
    vi.stubGlobal('window', {})
    const provider = desktopProvider('blab')
    expect(provider?.supported()).toBe(false)
    await expect(desktopSpeechBackends()).rejects.toMatchObject({ code: 'unsupported' })
    await expect(provider?.check()).rejects.toMatchObject({ code: 'unsupported' })
    expect(desktopSpeechError({ code: 'not-running' }, 'blab')).toMatchObject({
      code: 'unavailable',
      message: 'Blab is not running. Start Blab and try again.',
    })
  })
})

function replyError(command: string, cause: unknown) {
  replies[command] = () => Promise.reject(cause)
}

describe('desktop speech session', () => {
  it('listens before starting and serializes start, append, and end', async () => {
    const calls: string[] = []
    listen.mockImplementation((_event: string, handler: (event: { payload: unknown }) => void) => {
      calls.push('listen')
      eventHandler = handler
      return Promise.resolve(unlisten)
    })
    invoke.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      calls.push(command)
      const reply = replies[command]
      return reply ? await reply(args) : undefined
    })
    const { session, onEvent } = startSession()
    session.append('hello')
    session.end()

    await vi.waitFor(() =>
      expect(calls).toEqual(['listen', 'speech_start', 'speech_append', 'speech_end'])
    )
    expect(listen).toHaveBeenCalledWith('speech-event', expect.any(Function))
    expect(invoke).toHaveBeenCalledWith('speech_start', {
      utteranceId: 'utterance-1',
      backend: 'blab',
      voice: 'voice-1',
      speed: 1.25,
    })
    expect(invoke).toHaveBeenCalledWith('speech_append', {
      utteranceId: 'utterance-1',
      text: 'hello',
    })
    expect(invoke).toHaveBeenCalledWith('speech_end', { utteranceId: 'utterance-1' })

    emit({ utteranceId: 'utterance-1', type: 'started', output: 'local', sampleRate: 24_000 })
    emit({
      utteranceId: 'utterance-1',
      type: 'segment',
      index: 2,
      text: 'hello',
      start: 0,
      duration: 0.5,
      sourceStart: 1,
      sourceEnd: 6,
      words: [{ text: 'hello', start: 0, end: 0.5, startOffset: 1, endOffset: 6 }, { start: 0 }],
    })
    emit({ utteranceId: 'other', type: 'ended' })
    emit({ utteranceId: 'utterance-1', type: 'bogus' })
    emit({ utteranceId: 'utterance-1', type: 'ended' })

    expect(onEvent.mock.calls.map(([event]) => (event as SpeechSessionEvent).type)).toEqual([
      'started',
      'segment',
      'ended',
    ])
    expect(onEvent).toHaveBeenNthCalledWith(1, {
      type: 'started',
      output: 'local',
      sampleRate: 24_000,
    })
    expect(onEvent).toHaveBeenNthCalledWith(2, {
      type: 'segment',
      index: 2,
      text: 'hello',
      start: 0,
      duration: 0.5,
      sourceStart: 1,
      sourceEnd: 6,
      words: [{ text: 'hello', start: 0, end: 0.5, startOffset: 1, endOffset: 6 }],
    })
    expect(onEvent).toHaveBeenNthCalledWith(3, { type: 'ended' })
    await vi.waitFor(() => expect(unlisten).toHaveBeenCalledOnce())
  })

  it('normalizes a server error event and releases the listener', async () => {
    const { session, onEvent } = startSession()
    session.append('hello')
    await settle()
    emit({
      utteranceId: 'utterance-1',
      type: 'error',
      code: 'not-ready',
      message: 'Blab is still starting.',
    })
    const event = onEvent.mock.calls[0]?.[0] as SpeechSessionEvent | undefined
    expect(event).toMatchObject({
      type: 'error',
      error: expect.objectContaining({ code: 'service', message: 'Blab is still starting.' }),
    })
    expect(onEvent).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(unlisten).toHaveBeenCalledOnce())
  })

  it('waits for start before sending stop', async () => {
    let releaseStart = () => {}
    const startPending = new Promise<void>((resolve) => {
      releaseStart = resolve
    })
    replies.speech_start = () => startPending
    const { session } = startSession()
    session.stop()
    await settle()
    expect(invoke.mock.calls.map(([command]) => command)).toEqual(['speech_start'])
    releaseStart()
    await settle()
    await vi.waitFor(() =>
      expect(invoke.mock.calls.map(([command]) => command)).toEqual(['speech_start', 'speech_stop'])
    )
    expect(invoke).toHaveBeenCalledWith('speech_stop', { utteranceId: 'utterance-1' })
    await vi.waitFor(() => expect(unlisten).toHaveBeenCalledOnce())
  })

  it('releases the listener when start fails', async () => {
    replyError('speech_start', { code: 'busy', message: 'Blab is busy.' })
    const { session, onEvent } = startSession()
    await expect(session.append('hello')).rejects.toMatchObject({ code: 'busy' })
    expect(onEvent).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(unlisten).toHaveBeenCalledOnce())
  })
})

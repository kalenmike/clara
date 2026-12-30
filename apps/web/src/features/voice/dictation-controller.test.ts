import { describe, expect, it, vi } from 'vitest'
import {
  createDictationSession,
  getActiveDictationController,
  registerActiveDictation,
  subscribeDictationPhase,
} from './dictation-controller'
import { HOLD_MS } from './press-gesture'
import { VoiceError, type VoiceProvider, type VoiceStartOptions } from './provider'

function fakeProvider() {
  const starts: Array<{
    options: VoiceStartOptions
    stop: ReturnType<typeof vi.fn>
    cancel: ReturnType<typeof vi.fn>
  }> = []
  const provider: VoiceProvider = {
    id: 'fake',
    supported: () => true,
    check: async () => ({ microphoneChoice: false }),
    microphones: async () => ({ items: [] }),
    start: (options) => {
      const session = {
        options,
        stop: vi.fn(),
        cancel: vi.fn(() => 'partial words'),
      }
      starts.push(session)
      return session
    },
  }
  return { provider, starts }
}

function setup(onFinished = vi.fn()) {
  const voice = fakeProvider()
  const onText = vi.fn()
  const onError = vi.fn()
  const onAbandon = vi.fn()
  const session = createDictationSession({
    available: true,
    provider: voice.provider,
    handlers: { onText, onError, onAbandon, onFinished },
  })
  return { voice, session, controller: session.controller, onText, onError, onAbandon, onFinished }
}

describe('shared dictation controller', () => {
  it('runs the same toggle path as the microphone button', () => {
    const { voice, controller, onText, onFinished } = setup()
    const phases: string[] = []
    const unsubscribe = subscribeDictationPhase((phase) => phases.push(phase))

    controller.input({ type: 'toggle' })
    expect(controller.getPhase()).toBe('starting')
    expect(voice.starts).toHaveLength(1)

    const started = voice.starts[0]!
    started.options.onListening()
    expect(controller.getPhase()).toBe('listening')

    controller.input({ type: 'toggle' })
    expect(controller.getPhase()).toBe('finishing')
    expect(started.stop).toHaveBeenCalledOnce()

    started.options.onDone({ text: 'hello there' })
    expect(controller.getPhase()).toBe('idle')
    expect(onText).toHaveBeenCalledWith('hello there')
    expect(onFinished).toHaveBeenCalledWith({
      text: 'hello there',
      origin: 'manual',
      finish: 'manual',
    })
    expect(phases).toEqual(['starting', 'listening', 'finishing', 'idle'])
    unsubscribe()
  })

  it('marks a manual stop caused by releasing a hold, but not a tap stop', () => {
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const held = setup()
    held.controller.input({ type: 'press' })
    held.voice.starts[0]!.options.onListening()
    now = HOLD_MS
    held.controller.input({ type: 'release' })
    clock.mockRestore()
    held.voice.starts[0]!.options.onDone({ text: 'held words' })
    expect(held.onFinished).toHaveBeenCalledWith({
      text: 'held words',
      origin: 'manual',
      finish: 'manual',
      release: 'hold',
    })

    const tapped = setup()
    tapped.controller.input({ type: 'press' })
    tapped.voice.starts[0]!.options.onListening()
    tapped.controller.input({ type: 'release' })
    tapped.controller.input({ type: 'press' })
    tapped.voice.starts[0]!.options.onDone({ text: 'tapped words' })
    expect(tapped.onFinished).toHaveBeenCalledWith({
      text: 'tapped words',
      origin: 'manual',
      finish: 'manual',
    })
  })

  it('remembers wake origin and a silence finish for the completion', () => {
    const { voice, controller, onFinished } = setup()
    controller.input({ type: 'toggle' }, { origin: 'wake' })
    const started = voice.starts[0]!
    started.options.onListening()

    controller.stop('silence')
    started.options.onDone({ text: 'wake words' })

    expect(onFinished).toHaveBeenCalledWith({
      text: 'wake words',
      origin: 'wake',
      finish: 'silence',
    })
  })

  it('keeps the session finishing until an asynchronous follow-up settles', async () => {
    let resolve: (() => void) | undefined
    const onFinished = vi.fn(
      () =>
        new Promise<void>((done) => {
          resolve = done
        })
    )
    const { voice, controller } = setup(onFinished)
    controller.input({ type: 'toggle' }, { origin: 'wake' })
    const started = voice.starts[0]!
    started.options.onListening()
    controller.stop('silence')
    started.options.onDone({ text: 'wake words' })

    expect(controller.getPhase()).toBe('finishing')
    expect(onFinished).toHaveBeenCalledOnce()
    resolve?.()
    await Promise.resolve()
    await Promise.resolve()
    expect(controller.getPhase()).toBe('idle')
  })

  it('reports provider errors and ends the session', () => {
    const { voice, controller, onError } = setup()
    controller.input({ type: 'toggle' })
    const started = voice.starts[0]!
    started.options.onDone({ text: '', error: new VoiceError('service') })
    expect(controller.getPhase()).toBe('idle')
    expect(onError).toHaveBeenCalledOnce()
  })

  it('cancels and announces idle when the composer closes', () => {
    const { voice, session, controller, onAbandon } = setup()
    const phases: string[] = []
    const unsubscribe = subscribeDictationPhase((phase) => phases.push(phase))
    controller.input({ type: 'toggle' })
    voice.starts[0]!.options.onListening()
    phases.length = 0

    session.dispose()
    expect(session.controller.getPhase()).toBe('idle')
    expect(onAbandon).toHaveBeenCalledWith('partial words')
    expect(phases).toEqual(['idle'])
    unsubscribe()
  })

  it('publishes the active dictation controller for a composer', () => {
    const { controller } = setup()
    const dispose = registerActiveDictation(controller)
    expect(getActiveDictationController()).toBe(controller)
    dispose()
    expect(getActiveDictationController()).toBeNull()
  })

  it('ignores input when voice input is unavailable', () => {
    const voice = fakeProvider()
    const session = createDictationSession({
      available: false,
      provider: voice.provider,
      handlers: { onText: vi.fn(), onError: vi.fn(), onAbandon: vi.fn() },
    })
    session.controller.input({ type: 'toggle' })
    expect(voice.starts).toHaveLength(0)
    expect(session.controller.getPhase()).toBe('idle')
  })
})

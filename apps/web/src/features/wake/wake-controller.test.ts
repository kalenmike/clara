import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createDictationSession,
  subscribeDictationPhase,
  type DictationController,
} from '@/features/voice/dictation-controller'
import { VoiceError, type VoiceProvider, type VoiceStartOptions } from '@/features/voice/provider'
import type { WakeBackend, WakeCapabilities, WakeEvent } from './provider'
import { createWakeController, type WakeEnvironment } from './wake-controller'
import { DEFAULT_WAKE_SETTINGS, type WakeSettings } from './wake-settings'

type VoiceResult = Parameters<VoiceStartOptions['onDone']>[0]

const CAPABILITIES: WakeCapabilities = {
  backend: 'blab',
  reachable: true,
  available: true,
  requiredModel: true,
  voiceInputReady: true,
  models: [
    { id: 'hey_clara', name: 'Hey Clara' },
    { id: 'hey_jarvis', name: 'Hey Jarvis' },
  ],
  default: 'hey_clara',
  threshold: { min: 0.3, max: 0.9, default: 0.6 },
}

const settle = async () => {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
})

function setup(initial: Partial<WakeSettings> = {}) {
  let settings: WakeSettings = { ...DEFAULT_WAKE_SETTINGS, ...initial }
  const events: string[] = []
  let capabilities = CAPABILITIES
  let emitEvent: ((event: WakeEvent) => void) | undefined
  const listeners: Array<(event: WakeEvent) => void> = []
  const unlisten = vi.fn()
  const check = vi.fn(async (_backend: string) => {
    events.push('check')
    return capabilities
  })
  const start = vi.fn(async (_backend: string, _model: string, _threshold?: number) => {
    events.push('start')
  })
  const monitor = vi.fn(async (_backend: string, _silenceMs?: number) => {
    events.push('monitor')
  })
  const pause = vi.fn(async (_backend: string) => {
    events.push('pause')
  })
  const resume = vi.fn(async (_backend: string) => {
    events.push('resume')
  })
  const stop = vi.fn(async (_backend: string) => {
    events.push('stop')
  })
  const listen = vi.fn(async (handler: (event: WakeEvent) => void) => {
    events.push('listen')
    emitEvent = handler
    listeners.push(handler)
    return unlisten
  })
  const backend: WakeBackend = {
    supported: () => true,
    check,
    start,
    monitor,
    pause,
    resume,
    stop,
    listen,
  }

  const voiceStarts: Array<{
    options: VoiceStartOptions
    stop: ReturnType<typeof vi.fn>
    cancel: ReturnType<typeof vi.fn>
    finish: (result: VoiceResult) => void
  }> = []
  const provider: VoiceProvider = {
    id: 'fake-dictation',
    supported: () => true,
    check: async () => ({ microphoneChoice: false }),
    microphones: async () => ({ items: [] }),
    start: (options) => {
      events.push('voice.start')
      const stopVoice = vi.fn()
      const cancelVoice = vi.fn(() => 'partial words')
      const record = {
        options,
        stop: stopVoice,
        cancel: cancelVoice,
        finish: (result: VoiceResult) => options.onDone(result),
      }
      voiceStarts.push(record)
      return { stop: stopVoice, cancel: cancelVoice }
    },
  }

  const onText = vi.fn()
  const onError = vi.fn()
  const onAbandon = vi.fn()
  const onFinished = vi.fn()
  const dictation = createDictationSession({
    available: true,
    provider,
    handlers: { onText, onError, onAbandon, onFinished },
  })
  let activeDictation: DictationController | null = dictation.controller
  const notifyError = vi.fn()
  const controller = createWakeController({
    backend,
    readSettings: () => settings,
    saveSettings: (patch) => {
      settings = { ...settings, ...patch }
    },
    subscribeDictationPhase,
    getActiveDictation: () => activeDictation,
    notifyError,
  })
  const detach = controller.attach()
  cleanups.push(() => {
    detach()
    dictation.dispose()
  })

  return {
    controller,
    backend: { check, start, monitor, pause, resume, stop, listen },
    unlisten,
    listeners,
    voiceStarts,
    dictation,
    onText,
    onError,
    onAbandon,
    onFinished,
    notifyError,
    events,
    getSettings: () => settings,
    setSettings: (patch: Partial<WakeSettings>) => {
      settings = { ...settings, ...patch }
    },
    setCapabilities: (next: WakeCapabilities) => {
      capabilities = next
    },
    setActiveDictation: (next: DictationController | null) => {
      activeDictation = next
    },
    emit: (event: WakeEvent) => emitEvent?.(event),
    emitFrom: (index: number, event: WakeEvent) => listeners[index]?.(event),
    sync: (env: Partial<WakeEnvironment> = {}) =>
      controller.sync({ desktop: true, voiceReady: true, connected: true, ...env }),
  }
}

describe('wake controller enable and check', () => {
  it('checks Blab and turns wake on only after the listener starts', async () => {
    const h = setup()
    h.sync()
    await h.controller.enable()

    expect(h.backend.check).toHaveBeenCalledWith('blab')
    expect(h.backend.start).toHaveBeenCalledWith('blab', 'hey_clara', 0.6)
    expect(h.getSettings()).toEqual({
      enabled: true,
      backend: 'blab',
      model: 'hey_clara',
      threshold: 0.6,
      autoSend: false,
    })
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'listening',
      checking: false,
      checkedBackend: 'blab',
    })
    expect(h.controller.getSnapshot().capabilities).toEqual(CAPABILITIES)
    expect(h.controller.getSnapshot().error).toBeUndefined()
    expect(h.notifyError).not.toHaveBeenCalled()
  })

  it.each([
    ['unavailable', { ...CAPABILITIES, available: false }, 'Wake word is not available in Blab.'],
    [
      'missing required model',
      { ...CAPABILITIES, requiredModel: false },
      'Blab is missing the required wake word model.',
    ],
    [
      'voice input not ready',
      { ...CAPABILITIES, voiceInputReady: false },
      'Voice input is not ready. Enable voice input above and try again.',
    ],
  ])('leaves the switch off when the check reports %s', async (_name, caps, message) => {
    const h = setup()
    h.setCapabilities(caps)
    h.sync()
    await h.controller.enable()

    expect(h.backend.start).not.toHaveBeenCalled()
    expect(h.getSettings().enabled).toBe(false)
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'off',
      checking: false,
      retryKind: 'enable',
      error: { message },
    })
  })

  it('offers retry after a check rejection and turns on on success', async () => {
    const h = setup()
    h.sync()
    h.backend.check.mockRejectedValueOnce({
      code: 'not-running',
      message: 'Blab is not running. Start Blab and try again.',
    })
    await h.controller.enable()

    expect(h.getSettings().enabled).toBe(false)
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'off',
      retryKind: 'enable',
      error: { code: 'unavailable', message: 'Blab is not running. Start Blab and try again.' },
    })

    await h.controller.retry()
    expect(h.getSettings().enabled).toBe(true)
    expect(h.controller.getSnapshot().error).toBeUndefined()
    expect(h.controller.getSnapshot().phase).toBe('listening')
  })

  it('leaves the switch off when voice input is not ready locally', async () => {
    const h = setup()
    h.sync({ voiceReady: false })
    await h.controller.enable()

    expect(h.backend.check).not.toHaveBeenCalled()
    expect(h.backend.start).not.toHaveBeenCalled()
    expect(h.getSettings().enabled).toBe(false)
    expect(h.controller.getSnapshot().error?.message).toContain('Voice input is not ready')
  })

  it("shows Blab's reason when wake is unavailable", async () => {
    const h = setup()
    h.setCapabilities({
      ...CAPABILITIES,
      available: false,
      reason: 'No wake models are installed. Add one in Blab.',
    })
    h.sync()
    await h.controller.enable()

    expect(h.getSettings().enabled).toBe(false)
    expect(h.controller.getSnapshot().error).toMatchObject({
      code: 'unavailable',
      message: 'No wake models are installed. Add one in Blab.',
    })
  })

  it('loads capabilities for the settings card and offers retry after a failed check', async () => {
    const h = setup()
    h.sync()
    await h.controller.refresh()
    expect(h.backend.check).toHaveBeenCalledWith('blab')
    expect(h.controller.getSnapshot()).toMatchObject({
      checking: false,
      checkedBackend: 'blab',
    })
    expect(h.controller.getSnapshot().capabilities).toEqual(CAPABILITIES)
    expect(h.controller.getSnapshot().error).toBeUndefined()

    h.setCapabilities({ ...CAPABILITIES, available: false })
    await h.controller.refresh()
    expect(h.controller.getSnapshot()).toMatchObject({
      checking: false,
      retryKind: 'check',
      error: { message: 'Wake word is not available in Blab.' },
    })

    h.setCapabilities(CAPABILITIES)
    await h.controller.retry()
    expect(h.controller.getSnapshot().error).toBeUndefined()
  })
})

describe('wake listener lifecycle', () => {
  it('starts once on sync and does not hot-retry after a listener error', async () => {
    const h = setup({ enabled: true })
    h.sync()
    await settle()
    expect(h.backend.check).toHaveBeenCalledTimes(1)
    expect(h.backend.start).toHaveBeenCalledTimes(1)
    expect(h.controller.getSnapshot().phase).toBe('listening')

    h.sync()
    await settle()
    expect(h.backend.check).toHaveBeenCalledTimes(1)
    expect(h.backend.start).toHaveBeenCalledTimes(1)

    h.emit({ type: 'error', code: 'connection-lost', message: 'The connection to Blab stopped.' })
    expect(h.backend.stop).toHaveBeenCalledWith('blab')
    expect(h.unlisten).toHaveBeenCalledOnce()
    expect(h.getSettings().enabled).toBe(true)
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'error',
      checking: false,
      error: { message: 'The connection to Blab stopped.' },
    })
    expect(h.notifyError).toHaveBeenCalledOnce()

    h.sync()
    await settle()
    expect(h.backend.check).toHaveBeenCalledTimes(1)
    expect(h.backend.start).toHaveBeenCalledTimes(1)

    await h.controller.retry()
    expect(h.backend.check).toHaveBeenCalledTimes(2)
    expect(h.backend.start).toHaveBeenCalledTimes(2)
    expect(h.controller.getSnapshot().phase).toBe('listening')
    expect(h.controller.getSnapshot().error).toBeUndefined()
  })

  it('stops and keeps the setting on when Blab goes away, retrying once on reconnect', async () => {
    const h = setup({ enabled: true })
    h.sync()
    await settle()
    expect(h.controller.getSnapshot().phase).toBe('listening')

    h.sync({ connected: false })
    expect(h.backend.stop).toHaveBeenCalledWith('blab')
    expect(h.getSettings().enabled).toBe(true)
    expect(h.controller.getSnapshot().phase).toBe('off')

    h.sync({ connected: true })
    await settle()
    expect(h.backend.check).toHaveBeenCalledTimes(2)
    expect(h.backend.start).toHaveBeenCalledTimes(2)
    expect(h.controller.getSnapshot().phase).toBe('listening')
  })

  it('stops on disable and turns itself off when voice input goes away', async () => {
    const h = setup()
    h.sync()
    await h.controller.enable()
    expect(h.controller.getSnapshot().phase).toBe('listening')

    h.controller.disable()
    expect(h.backend.stop).toHaveBeenCalledWith('blab')
    expect(h.getSettings().enabled).toBe(false)
    expect(h.controller.getSnapshot()).toMatchObject({ phase: 'off', checking: false })
    expect(h.controller.getSnapshot().error).toBeUndefined()

    await h.controller.enable()
    h.sync({ voiceReady: false })
    expect(h.backend.stop).toHaveBeenCalledTimes(2)
    expect(h.getSettings().enabled).toBe(false)
    expect(h.controller.getSnapshot().phase).toBe('off')
  })

  it('stops on dispose, releases events, and stops a late listener that finishes after dispose', async () => {
    const h = setup({ enabled: true })
    h.sync()
    await settle()
    expect(h.controller.getSnapshot().phase).toBe('listening')
    h.controller.dispose()
    expect(h.backend.stop).toHaveBeenCalledWith('blab')
    expect(h.unlisten).toHaveBeenCalledOnce()

    const late = setup({ enabled: true })
    let finishStart = () => {}
    late.backend.start.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishStart = resolve
        })
    )
    late.sync()
    await settle()
    expect(late.controller.getSnapshot().phase).toBe('starting')
    late.controller.dispose()
    finishStart()
    await settle()
    expect(late.backend.stop).toHaveBeenCalledWith('blab')
  })

  it('shows a start failure with retry and does not hot-retry on repeated sync', async () => {
    const h = setup({ enabled: true })
    h.backend.start.mockRejectedValueOnce({ code: 'busy', message: 'Blab is busy.' })
    h.sync()
    await settle()
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'error',
      error: { message: 'Blab is busy.' },
      retryKind: 'restart',
    })
    expect(h.getSettings().enabled).toBe(true)
    expect(h.notifyError).toHaveBeenCalledOnce()

    h.sync()
    await settle()
    expect(h.backend.start).toHaveBeenCalledTimes(1)

    await h.controller.retry()
    expect(h.backend.start).toHaveBeenCalledTimes(2)
    expect(h.controller.getSnapshot().phase).toBe('listening')
  })
})

describe('wake-triggered and manual dictation', () => {
  it('starts the same dictation controller on wake, omits sends, and ignores repeats', async () => {
    const h = setup()
    h.sync()
    await h.controller.enable()
    h.events.length = 0

    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    expect(h.events).toEqual(['monitor', 'voice.start'])
    expect(h.controller.getSnapshot().phase).toBe('monitoring')
    expect(h.backend.pause).not.toHaveBeenCalled()
    expect(h.backend.monitor).toHaveBeenCalledWith('blab')
    expect(h.voiceStarts).toHaveLength(1)
    expect(h.dictation.controller.getPhase()).toBe('starting')

    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 2 })
    expect(h.events).toEqual(['monitor', 'voice.start'])
    expect(h.voiceStarts).toHaveLength(1)

    const started = h.voiceStarts[0]!
    started.options.onListening()
    expect(h.dictation.controller.getPhase()).toBe('listening')
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 3 })
    expect(h.voiceStarts).toHaveLength(1)

    // The microphone's own stop control ends the wake-started session.
    h.dictation.controller.input({ type: 'toggle' })
    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.dictation.controller.getPhase()).toBe('finishing')
    expect(h.backend.resume).not.toHaveBeenCalled()
    started.options.onDone({ text: 'hello there' })
    await settle()
    expect(h.onText).toHaveBeenCalledWith('hello there')
    expect(h.backend.resume).toHaveBeenCalledWith('blab')
    expect(h.backend.pause).not.toHaveBeenCalled()
    expect(h.controller.getSnapshot().phase).toBe('listening')
    expect(h.dictation.controller.getPhase()).toBe('idle')
  })

  it('ignores a wake event when no composer target exists', async () => {
    const h = setup()
    h.sync()
    await h.controller.enable()
    h.setActiveDictation(null)

    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    expect(h.voiceStarts).toHaveLength(0)
    expect(h.backend.pause).not.toHaveBeenCalled()
    expect(h.backend.monitor).not.toHaveBeenCalled()
    expect(h.controller.getSnapshot().phase).toBe('listening')
  })

  it('pauses wake before starting manual dictation and resumes after stop, error, or cancel', async () => {
    const h = setup()
    h.sync()
    await h.controller.enable()
    h.events.length = 0

    h.dictation.controller.input({ type: 'toggle' })
    expect(h.events).toEqual(['pause', 'voice.start'])
    expect(h.controller.getSnapshot().phase).toBe('paused')

    h.voiceStarts[0]!.finish({ text: 'manual words' })
    expect(h.onText).toHaveBeenCalledWith('manual words')
    expect(h.backend.resume).toHaveBeenCalledTimes(1)
    expect(h.events).toEqual(['pause', 'voice.start', 'resume'])

    h.dictation.controller.input({ type: 'toggle' })
    expect(h.backend.pause).toHaveBeenCalledTimes(2)
    h.voiceStarts[1]!.finish({ text: '', error: new VoiceError('service') })
    expect(h.onError).toHaveBeenCalledOnce()
    expect(h.backend.resume).toHaveBeenCalledTimes(2)

    h.dictation.controller.input({ type: 'toggle' })
    h.voiceStarts[2]!.options.onListening()
    h.dictation.dispose()
    expect(h.onAbandon).toHaveBeenCalledWith('partial words')
    expect(h.backend.resume).toHaveBeenCalledTimes(3)
  })

  it('stops the listener and wake-started dictation on model change, then re-checks and restarts', async () => {
    const h = setup()
    h.sync()
    await h.controller.enable()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    started.options.onListening()
    h.events.length = 0
    h.backend.check.mockClear()
    h.backend.start.mockClear()

    await h.controller.changeModel('hey_jarvis')
    expect(h.backend.stop).toHaveBeenCalled()
    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.getSettings().model).toBe('hey_jarvis')
    expect(h.backend.check).not.toHaveBeenCalled()
    expect(h.backend.start).not.toHaveBeenCalled()

    started.finish({ text: 'changed mid sentence' })
    await settle()
    expect(h.backend.check).toHaveBeenCalledWith('blab')
    expect(h.backend.start).toHaveBeenCalledWith('blab', 'hey_jarvis', 0.6)
    expect(h.controller.getSnapshot().phase).toBe('listening')
  })

  it('stops, re-checks, and restarts when the backend changes', async () => {
    const h = setup()
    h.sync()
    await h.controller.enable()
    h.events.length = 0
    h.backend.check.mockClear()
    h.backend.start.mockClear()

    await h.controller.changeBackend('other')
    expect(h.events.slice(0, 4)).toEqual(['stop', 'listen', 'check', 'start'])
    expect(h.backend.check).toHaveBeenCalledWith('other')
    expect(h.backend.start).toHaveBeenCalledWith('other', 'hey_clara', 0.6)
    expect(h.getSettings()).toMatchObject({ backend: 'other', model: 'hey_clara', threshold: 0.6 })
  })
})

describe('wake endpointing monitor', () => {
  async function enabledWake() {
    const h = setup()
    h.sync()
    await h.controller.enable()
    h.events.length = 0
    return h
  }

  it('monitors wake dictation, stops it on silence, and resumes only after finishing', async () => {
    const h = await enabledWake()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    expect(h.events).toEqual(['monitor', 'voice.start'])
    expect(h.controller.getSnapshot().phase).toBe('monitoring')
    expect(h.backend.pause).not.toHaveBeenCalled()
    expect(h.backend.resume).not.toHaveBeenCalled()

    started.options.onListening()
    h.emit({ type: 'monitoring', model: 'hey_clara', silenceMs: 1200 })
    h.emit({ type: 'speech' })
    expect(h.controller.getSnapshot().phase).toBe('monitoring')
    expect(h.backend.resume).not.toHaveBeenCalled()

    h.emit({ type: 'silence', reason: 'silence', durationMs: 1200 })
    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.dictation.controller.getPhase()).toBe('finishing')
    expect(h.controller.getSnapshot().phase).toBe('monitoring')
    expect(h.backend.resume).not.toHaveBeenCalled()

    // A duplicate terminal event for the same generation is ignored.
    h.emit({ type: 'silence', reason: 'no-speech', durationMs: 100 })
    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.backend.resume).not.toHaveBeenCalled()

    started.options.onDone({ text: 'hello there' })
    await settle()
    expect(h.onText).toHaveBeenCalledWith('hello there')
    expect(h.onText).toHaveBeenCalledOnce()
    expect(h.onFinished).toHaveBeenCalledWith({
      text: 'hello there',
      origin: 'wake',
      finish: 'silence',
    })
    expect(h.backend.resume).toHaveBeenCalledWith('blab')
    expect(h.backend.resume).toHaveBeenCalledOnce()
    expect(h.controller.getSnapshot().phase).toBe('listening')
    expect(h.dictation.controller.getPhase()).toBe('idle')

    // Late events after dictation ended cannot stop another session.
    h.emit({ type: 'silence', reason: 'silence' })
    expect(h.backend.resume).toHaveBeenCalledOnce()
    expect(h.controller.getSnapshot().phase).toBe('listening')
  })

  it('keeps wake latched until an automatic send follow-up settles', async () => {
    const h = await enabledWake()
    let settleSend: (() => void) | undefined
    h.onFinished.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        settleSend = resolve
      })
    )
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    started.options.onListening()
    h.emit({ type: 'silence', reason: 'silence', durationMs: 1200 })
    started.options.onDone({ text: 'hello there' })

    expect(h.dictation.controller.getPhase()).toBe('finishing')
    expect(h.backend.resume).not.toHaveBeenCalled()
    settleSend?.()
    await settle()
    expect(h.backend.resume).toHaveBeenCalledOnce()
    expect(h.controller.getSnapshot().phase).toBe('listening')
  })

  it.each(['no-speech', 'max'] as const)(
    'treats %s silence as a terminal event',
    async (reason) => {
      const h = await enabledWake()
      h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
      const started = h.voiceStarts[0]!
      started.options.onListening()

      h.emit({ type: 'silence', reason })
      expect(started.stop).toHaveBeenCalledOnce()
      expect(h.dictation.controller.getPhase()).toBe('finishing')
      expect(h.backend.resume).not.toHaveBeenCalled()

      started.options.onDone({ text: '' })
      await settle()
      expect(h.onFinished).toHaveBeenCalledWith({ text: '', origin: 'wake', finish: 'manual' })
      expect(h.backend.resume).toHaveBeenCalledOnce()
      expect(h.controller.getSnapshot().phase).toBe('listening')
    }
  )

  it('ignores repeated wake and stale terminal events for the same generation', async () => {
    const h = await enabledWake()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    started.options.onListening()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 2 })
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 3 })
    expect(h.voiceStarts).toHaveLength(1)
    expect(h.backend.monitor).toHaveBeenCalledTimes(1)

    h.emit({ type: 'silence', reason: 'silence' })
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 4 })
    h.emit({ type: 'silence', reason: 'silence' })
    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.voiceStarts).toHaveLength(1)
    expect(h.backend.monitor).toHaveBeenCalledTimes(1)
    expect(h.backend.resume).not.toHaveBeenCalled()

    started.options.onDone({ text: 'done' })
    await settle()
    expect(h.backend.resume).toHaveBeenCalledOnce()
  })

  it('resumes after a manual stop before silence and ignores the later silence', async () => {
    const h = await enabledWake()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    started.options.onListening()

    h.dictation.controller.input({ type: 'toggle' })
    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.dictation.controller.getPhase()).toBe('finishing')
    h.emit({ type: 'silence', reason: 'silence' })
    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.backend.resume).not.toHaveBeenCalled()

    started.options.onDone({ text: 'manual stop words' })
    await settle()
    expect(h.onText).toHaveBeenCalledWith('manual stop words')
    expect(h.backend.resume).toHaveBeenCalledOnce()
    expect(h.controller.getSnapshot().phase).toBe('listening')
  })

  it('waits for an in-flight monitor request before sending resume', async () => {
    const h = await enabledWake()
    let finishMonitor: (() => void) | undefined
    const order: string[] = []
    h.backend.monitor.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          order.push('monitor:start')
          finishMonitor = () => {
            order.push('monitor:done')
            resolve()
          }
        })
    )
    h.backend.resume.mockImplementationOnce(async () => {
      order.push('resume')
    })

    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    started.options.onListening()
    h.dictation.controller.input({ type: 'toggle' })
    started.options.onDone({ text: 'words before a quick stop' })
    await settle()

    expect(h.backend.resume).not.toHaveBeenCalled()
    finishMonitor?.()
    await settle()
    expect(h.backend.resume).toHaveBeenCalledOnce()
    expect(order).toEqual(['monitor:start', 'monitor:done', 'resume'])
  })

  it('resumes once when wake dictation errors', async () => {
    const h = await enabledWake()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    started.options.onListening()

    started.options.onDone({ text: '', error: new VoiceError('service') })
    await settle()
    expect(h.onError).toHaveBeenCalledOnce()
    expect(h.backend.resume).toHaveBeenCalledOnce()
    expect(h.controller.getSnapshot().phase).toBe('listening')
    expect(h.dictation.controller.getPhase()).toBe('idle')
  })

  it('resumes once when wake dictation cancels on dispose, unmount, or thread change', async () => {
    const h = await enabledWake()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    h.voiceStarts[0]!.options.onListening()

    h.dictation.dispose()
    await settle()
    expect(h.onAbandon).toHaveBeenCalledWith('partial words')
    expect(h.backend.resume).toHaveBeenCalledOnce()
    expect(h.controller.getSnapshot().phase).toBe('listening')
    expect(h.dictation.controller.getPhase()).toBe('idle')
  })

  it('stops wake dictation and cleans up on monitor failure, then retries without hot loops', async () => {
    const h = setup()
    h.backend.monitor.mockRejectedValueOnce({
      code: 'not-ready',
      message: 'Blab rejected speech monitoring.',
    })
    h.sync()
    await h.controller.enable()
    h.events.length = 0

    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    await settle()

    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.dictation.controller.getPhase()).toBe('finishing')
    expect(h.backend.stop).toHaveBeenCalledWith('blab')
    expect(h.unlisten).toHaveBeenCalledOnce()
    expect(h.notifyError).toHaveBeenCalledOnce()
    expect(h.getSettings().enabled).toBe(true)
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'error',
      checking: false,
      retryKind: 'restart',
      error: { message: 'Blab rejected speech monitoring.' },
    })

    // Repeated sync must not hot-retry the failed monitor.
    const starts = h.backend.start.mock.calls.length
    h.sync()
    await settle()
    expect(h.backend.start).toHaveBeenCalledTimes(starts)

    started.options.onDone({ text: 'words before failure' })
    expect(h.onText).toHaveBeenCalledWith('words before failure')
    expect(h.backend.resume).not.toHaveBeenCalled()
    await settle()
    expect(h.backend.start).toHaveBeenCalledTimes(starts)

    await h.controller.retry()
    expect(h.backend.start).toHaveBeenCalledTimes(starts + 1)
    expect(h.controller.getSnapshot().phase).toBe('listening')
    expect(h.controller.getSnapshot().error).toBeUndefined()
  })

  it('stops wake dictation when monitor throws synchronously', async () => {
    const h = setup()
    h.backend.monitor.mockImplementationOnce(() => {
      throw { code: 'not-ready', message: 'Blab rejected speech monitoring.' }
    })
    h.sync()
    await h.controller.enable()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!

    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.dictation.controller.getPhase()).toBe('finishing')
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'error',
      error: { message: 'Blab rejected speech monitoring.' },
    })
    started.options.onDone({ text: '' })
    expect(h.backend.resume).not.toHaveBeenCalled()
  })

  it('stops wake dictation and cleans up on listener error without resuming', async () => {
    const h = await enabledWake()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    started.options.onListening()

    h.emit({ type: 'error', code: 'connection-lost', message: 'The connection to Blab stopped.' })
    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.backend.stop).toHaveBeenCalledWith('blab')
    expect(h.unlisten).toHaveBeenCalledOnce()
    expect(h.notifyError).toHaveBeenCalledOnce()
    expect(h.getSettings().enabled).toBe(true)
    expect(h.controller.getSnapshot()).toMatchObject({
      phase: 'error',
      retryKind: 'restart',
      error: { message: 'The connection to Blab stopped.' },
    })

    started.options.onDone({ text: 'partial words' })
    expect(h.onText).toHaveBeenCalledWith('partial words')
    expect(h.backend.resume).not.toHaveBeenCalled()

    await h.controller.retry()
    expect(h.controller.getSnapshot().phase).toBe('listening')
    expect(h.backend.start).toHaveBeenCalledTimes(2)
  })

  it('ignores stale listener events and stale failures after a new session starts', async () => {
    const h = await enabledWake()
    h.controller.disable()
    await h.controller.enable()
    expect(h.listeners).toHaveLength(2)
    h.events.length = 0
    h.voiceStarts.length = 0

    // Events from the released listener cannot start or stop the new session.
    h.emitFrom(0, { type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    expect(h.voiceStarts).toHaveLength(0)
    expect(h.controller.getSnapshot().phase).toBe('listening')

    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 2 })
    const started = h.voiceStarts[0]!
    started.options.onListening()
    h.emitFrom(0, { type: 'silence', reason: 'silence' })
    expect(started.stop).not.toHaveBeenCalled()
    expect(h.controller.getSnapshot().phase).toBe('monitoring')

    h.emit({ type: 'silence', reason: 'silence' })
    expect(started.stop).toHaveBeenCalledOnce()
    started.options.onDone({ text: 'new words' })
    await settle()
    expect(h.onText).toHaveBeenCalledWith('new words')
    expect(h.backend.resume).toHaveBeenCalledOnce()
  })

  it('ignores a late monitor rejection from a stopped session', async () => {
    const h = await enabledWake()
    let rejectMonitor = (_cause: unknown) => {}
    h.backend.monitor.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectMonitor = reject
        })
    )
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const first = h.voiceStarts[0]!
    first.options.onListening()

    await h.controller.changeModel('hey_jarvis')
    first.options.onDone({ text: '' })
    await settle()
    expect(h.controller.getSnapshot().phase).toBe('listening')
    expect(h.backend.start).toHaveBeenCalledTimes(2)

    rejectMonitor({ code: 'not-ready', message: 'Stale monitor failure.' })
    await settle()
    expect(h.controller.getSnapshot().phase).toBe('listening')
    expect(h.controller.getSnapshot().error).toBeUndefined()
    expect(h.notifyError).not.toHaveBeenCalled()
  })

  it('releases the listener and stops wake dictation on dispose while monitoring', async () => {
    const h = await enabledWake()
    h.emit({ type: 'wake', model: 'hey_clara', score: 0.9, timestamp: 1 })
    const started = h.voiceStarts[0]!
    started.options.onListening()

    h.controller.dispose()
    expect(h.backend.stop).toHaveBeenCalledWith('blab')
    expect(h.unlisten).toHaveBeenCalledOnce()
    expect(started.stop).toHaveBeenCalledOnce()
    expect(h.controller.getSnapshot().phase).toBe('off')

    h.emit({ type: 'silence', reason: 'silence' })
    expect(h.backend.resume).not.toHaveBeenCalled()
  })

  it('pauses and resumes manual dictation instead of monitoring it', async () => {
    const h = await enabledWake()
    h.dictation.controller.input({ type: 'toggle' })
    expect(h.events).toEqual(['pause', 'voice.start'])
    expect(h.backend.monitor).not.toHaveBeenCalled()
    expect(h.controller.getSnapshot().phase).toBe('paused')

    h.voiceStarts[0]!.options.onListening()
    h.voiceStarts[0]!.finish({ text: 'manual words' })
    expect(h.onText).toHaveBeenCalledWith('manual words')
    expect(h.backend.resume).toHaveBeenCalledOnce()
    expect(h.controller.getSnapshot().phase).toBe('listening')
  })
})

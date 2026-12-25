import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  SpeechBackendInfo,
  SpeechCapabilities,
  SpeechOutputProvider,
  SpeechSession,
  SpeechStartOptions,
} from './provider'
import { VoiceOutputError } from './provider'
import { speechHighlight, startedSpeechWords } from './speech-highlight'
import { DEFAULT_VOICE_OUTPUT_SETTINGS, saveVoiceOutputSettings } from './voice-output-settings'

const mocks = vi.hoisted(() => ({
  backends: vi.fn(),
  provider: vi.fn(),
}))

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))
vi.mock('./desktop-provider', () => ({
  desktopSpeechBackends: mocks.backends,
  desktopProvider: mocks.provider,
}))

import {
  PREVIEW_PHRASE,
  checkVoiceOutput,
  ensureVoiceOutputChecked,
  getVoiceOutputSnapshot,
  resolveVoiceSelection,
  resetVoiceOutputControllerForTests,
  speakVoiceOutput,
  stopAllVoiceOutput,
  stopVoiceOutput,
  voiceOutputAvailable,
  type VoiceOutputSnapshot,
} from './voice-output-controller'

const CAPS: SpeechCapabilities = {
  voices: [
    { id: 'voice-1', name: 'Voice One', language: 'en' },
    { id: 'voice-2', name: 'Voice Two' },
  ],
  defaultVoice: 'voice-1',
  speed: { min: 0.5, max: 2, default: 1 },
  sampleRate: 24_000,
  outputs: ['local'],
}

const BACKENDS: SpeechBackendInfo[] = [
  { id: 'blab', name: 'Blab', description: 'Local speech' },
  { id: 'other', name: 'Other', description: 'Another service' },
]

type FakeSession = {
  options: SpeechStartOptions
  session: SpeechSession
  append: ReturnType<typeof vi.fn>
  end: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
}

let providers: Map<string, SpeechOutputProvider>
let sessions: FakeSession[]

function fakeProvider(
  options: {
    id?: string
    caps?: SpeechCapabilities
    check?: () => Promise<SpeechCapabilities>
    append?: (text: string) => Promise<void>
  } = {}
): {
  provider: SpeechOutputProvider
  check: ReturnType<typeof vi.fn>
  start: ReturnType<typeof vi.fn>
} {
  const id = options.id ?? 'blab'
  const check = vi.fn(options.check ?? (async () => options.caps ?? CAPS))
  const start = vi.fn((startOptions: SpeechStartOptions) => {
    const append = vi.fn(options.append ?? (async () => {}))
    const end = vi.fn(async () => {})
    const stop = vi.fn(async () => {})
    const session: SpeechSession = { append, end, stop }
    sessions.push({ options: startOptions, session, append, end, stop })
    return session
  })
  const provider: SpeechOutputProvider = {
    id,
    supported: () => true,
    check,
    start,
  }
  return { provider, check, start }
}

function setProvider(backendId: string, provider: SpeechOutputProvider | undefined): void {
  if (provider) providers.set(backendId, provider)
  else providers.delete(backendId)
}

function deferred(): {
  promise: Promise<void>
  resolve: () => void
  reject: (cause: unknown) => void
} {
  let resolve!: () => void
  let reject!: (cause: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  resetVoiceOutputControllerForTests()
  saveVoiceOutputSettings({ ...DEFAULT_VOICE_OUTPUT_SETTINGS, selected: {} })
  providers = new Map()
  sessions = []
  mocks.backends.mockReset()
  mocks.provider.mockReset()
  mocks.backends.mockImplementation(async () => BACKENDS)
  mocks.provider.mockImplementation((id: string) => providers.get(id))
  const storage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  }
  vi.stubGlobal('window', { localStorage: storage })
})

describe('checking voice output', () => {
  it('loads backends and capabilities, then caches by backend', async () => {
    const blab = fakeProvider()
    const other = fakeProvider()
    setProvider('blab', blab.provider)
    setProvider('other', other.provider)
    saveVoiceOutputSettings({ backend: 'blab' })

    const caps = await checkVoiceOutput('blab')
    expect(caps).toBe(CAPS)
    expect(mocks.backends).toHaveBeenCalledOnce()
    expect(blab.check).toHaveBeenCalledOnce()
    expect(mocks.provider).toHaveBeenCalledWith('blab')
    expect(getVoiceOutputSnapshot()).toMatchObject({
      checking: false,
      checkedBackend: 'blab',
      capabilities: CAPS,
      backends: BACKENDS,
      backendsLoaded: true,
    })

    await ensureVoiceOutputChecked('blab')
    expect(blab.check).toHaveBeenCalledOnce()

    saveVoiceOutputSettings({ backend: 'other' })
    await ensureVoiceOutputChecked()
    expect(other.check).toHaveBeenCalledOnce()
    expect(blab.check).toHaveBeenCalledOnce()

    saveVoiceOutputSettings({ backend: 'blab' })
    await ensureVoiceOutputChecked()
    expect(blab.check).toHaveBeenCalledTimes(2)
  })

  it('keeps a check failure cached for the same backend and clears it on retry', async () => {
    const failure = new VoiceOutputError(
      'unavailable',
      'Blab is not running. Start Blab and try again.'
    )
    const check = vi
      .fn<() => Promise<SpeechCapabilities>>()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(CAPS)
    const blab: SpeechOutputProvider = {
      id: 'blab',
      supported: () => true,
      check,
      start: vi.fn(),
    }
    setProvider('blab', blab)
    saveVoiceOutputSettings({ backend: 'blab' })

    await expect(checkVoiceOutput('blab')).rejects.toMatchObject({
      code: 'unavailable',
      message: failure.message,
    })
    expect(getVoiceOutputSnapshot()).toMatchObject({
      checking: false,
      checkedBackend: 'blab',
      checkError: expect.objectContaining({ code: 'unavailable', message: failure.message }),
    })
    expect(getVoiceOutputSnapshot().capabilities).toBeUndefined()

    await expect(ensureVoiceOutputChecked('blab')).rejects.toMatchObject({
      code: 'unavailable',
    })
    expect(check).toHaveBeenCalledOnce()

    await expect(checkVoiceOutput('blab')).resolves.toBe(CAPS)
    expect(check).toHaveBeenCalledTimes(2)
    expect(getVoiceOutputSnapshot().checkError).toBeUndefined()
  })

  it('requires desktop, enabled settings, and a matching successful check', async () => {
    const blab = fakeProvider()
    setProvider('blab', blab.provider)
    const enabled = { ...DEFAULT_VOICE_OUTPUT_SETTINGS, enabled: true, backend: 'blab' }
    let snapshot: VoiceOutputSnapshot = getVoiceOutputSnapshot()
    expect(voiceOutputAvailable(enabled, snapshot, true)).toBe(false)
    expect(voiceOutputAvailable(enabled, snapshot, false)).toBe(false)

    await checkVoiceOutput('blab')
    snapshot = getVoiceOutputSnapshot()
    expect(voiceOutputAvailable(enabled, snapshot, true)).toBe(true)
    expect(voiceOutputAvailable({ ...enabled, enabled: false }, snapshot, true)).toBe(false)
    expect(voiceOutputAvailable({ ...enabled, backend: 'other' }, snapshot, true)).toBe(false)
    expect(voiceOutputAvailable(enabled, snapshot, false)).toBe(false)
  })
})

describe('resolving saved voice selections', () => {
  it('uses a valid saved voice and speed', () => {
    expect(resolveVoiceSelection(CAPS, { voice: 'voice-2', speed: 1.25 })).toEqual({
      voice: 'voice-2',
      speed: 1.25,
      voiceFallback: false,
      speedAdjusted: false,
      speedClamped: false,
    })
  })

  it('uses the defaults when nothing was saved', () => {
    expect(resolveVoiceSelection(CAPS)).toEqual({
      voice: 'voice-1',
      speed: 1,
      voiceFallback: false,
      speedAdjusted: false,
      speedClamped: false,
    })
  })

  it('falls back for a missing voice and clamps a saved speed outside the range', () => {
    expect(resolveVoiceSelection(CAPS, { voice: 'gone', speed: 9 })).toEqual({
      voice: 'voice-1',
      speed: 2,
      voiceFallback: true,
      speedAdjusted: true,
      speedClamped: true,
    })
    expect(resolveVoiceSelection(CAPS, { voice: 'voice-2', speed: 0.1 })).toMatchObject({
      voice: 'voice-2',
      speed: 0.5,
      speedAdjusted: true,
      speedClamped: true,
    })
  })
})

describe('speaking', () => {
  async function ready(provider = fakeProvider()): Promise<ReturnType<typeof fakeProvider>> {
    setProvider('blab', provider.provider)
    saveVoiceOutputSettings({
      enabled: true,
      backend: 'blab',
      selected: { blab: { voice: 'voice-2', speed: 1.5 } },
    })
    await checkVoiceOutput('blab')
    return provider
  }

  it('starts a session, appends the full text, ends it, and tracks events', async () => {
    const provider = await ready()
    const onError = vi.fn()
    speakVoiceOutput('Hello **world**', { messageId: 'm1', onError })

    expect(sessions).toHaveLength(1)
    const current = sessions[0]!
    expect(current.options).toMatchObject({ voice: 'voice-2', speed: 1.5 })
    expect(current.options.utteranceId).toMatch(/^speech-/)
    expect(getVoiceOutputSnapshot().active).toEqual({
      utteranceId: current.options.utteranceId,
      messageId: 'm1',
      kind: 'message',
      status: 'starting',
    })
    expect(current.append).toHaveBeenCalledWith('Hello **world**')

    await settle()
    expect(current.end).toHaveBeenCalledOnce()

    current.options.onEvent({ type: 'started', output: 'local', sampleRate: 24_000 })
    expect(getVoiceOutputSnapshot().active?.status).toBe('speaking')
    current.options.onEvent({
      type: 'segment',
      index: 0,
      text: 'Hello',
      start: 0,
      duration: 0.4,
      sourceStart: 0,
      sourceEnd: 5,
      words: [{ text: 'Hello', start: 0, end: 0.4, startOffset: 0, endOffset: 5 }],
    })
    expect(getVoiceOutputSnapshot().active?.status).toBe('speaking')
    current.options.onEvent({ type: 'ended' })
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
    expect(onError).not.toHaveBeenCalled()
    expect(provider.start).toHaveBeenCalledOnce()
  })

  it('routes message segment timings to word highlighting and clears on stop', async () => {
    await ready()
    speakVoiceOutput('Hello world', { messageId: 'm1' })
    const current = sessions[0]!
    expect(speechHighlight.getSnapshot()).toMatchObject({ messageId: 'm1', elapsed: 0 })

    current.options.onEvent({
      type: 'segment',
      index: 1,
      text: 'Hello world',
      start: 0,
      duration: 1,
      sourceStart: 0,
      sourceEnd: 11,
      words: [
        { text: 'Hello', start: 0, end: 0.4, startOffset: 0, endOffset: 5 },
        { text: 'world', start: 0.5, end: 1, startOffset: 6, endOffset: 11 },
      ],
    })
    const snapshot = speechHighlight.getSnapshot()!
    expect(snapshot.messageId).toBe('m1')
    expect(startedSpeechWords(snapshot).map((word) => word.text)).toEqual(['Hello'])

    stopVoiceOutput()
    expect(speechHighlight.getSnapshot()).toBeNull()
  })

  it('does not create word highlighting for preview speech', async () => {
    await ready()
    speakVoiceOutput(PREVIEW_PHRASE, { kind: 'preview' })
    const current = sessions[0]!
    current.options.onEvent({
      type: 'segment',
      index: 1,
      text: 'Hi',
      start: 0,
      duration: 0.2,
      sourceStart: 0,
      sourceEnd: 2,
      words: [{ text: 'Hi', start: 0, end: 0.2, startOffset: 0, endOffset: 2 }],
    })
    expect(speechHighlight.getSnapshot()).toBeNull()
  })

  it('stops the current session when another speech starts and ignores stale events', async () => {
    await ready()
    const firstError = vi.fn()
    speakVoiceOutput('first', { messageId: 'm1', onError: firstError })
    const first = sessions[0]!
    const firstId = first.options.utteranceId

    speakVoiceOutput('second', { messageId: 'm2' })
    const second = sessions[1]!
    expect(first.stop).toHaveBeenCalledOnce()
    expect(getVoiceOutputSnapshot().active).toEqual({
      utteranceId: second.options.utteranceId,
      messageId: 'm2',
      kind: 'message',
      status: 'starting',
    })
    expect(second.options.utteranceId).not.toBe(firstId)

    first.options.onEvent({ type: 'started', output: 'local', sampleRate: 24_000 })
    first.options.onEvent({ type: 'error', error: new VoiceOutputError('busy', 'busy') })
    expect(firstError).not.toHaveBeenCalled()
    expect(getVoiceOutputSnapshot().active?.utteranceId).toBe(second.options.utteranceId)

    second.options.onEvent({ type: 'ended' })
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
  })

  it('stops while starting, ignores late events, and does not send end', async () => {
    const pendingAppend = deferred()
    await ready(fakeProvider({ append: () => pendingAppend.promise }))
    const onError = vi.fn()
    speakVoiceOutput('hello', { messageId: 'm1', onError })
    const current = sessions[0]!

    stopVoiceOutput()
    expect(current.stop).toHaveBeenCalledOnce()
    expect(getVoiceOutputSnapshot().active).toBeUndefined()

    current.options.onEvent({ type: 'started', output: 'local', sampleRate: 24_000 })
    pendingAppend.resolve()
    await settle()
    current.options.onEvent({ type: 'ended' })
    current.options.onEvent({ type: 'error', error: new VoiceOutputError('busy') })
    expect(current.end).not.toHaveBeenCalled()
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
    expect(onError).not.toHaveBeenCalled()
  })

  it('reports a command failure and clears the active speech', async () => {
    const failure = new VoiceOutputError('service', 'Blab failed')
    await ready(fakeProvider({ append: () => Promise.reject(failure) }))
    const onError = vi.fn()
    speakVoiceOutput('hello', { messageId: 'm1', onError })
    await settle()

    expect(onError).toHaveBeenCalledWith(failure)
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
  })

  it('reports an event error, clears active speech, and supports preview/stopAll', async () => {
    await ready()
    const onError = vi.fn()
    speakVoiceOutput(PREVIEW_PHRASE, { kind: 'preview', onError })
    expect(getVoiceOutputSnapshot().active).toMatchObject({
      kind: 'preview',
      status: 'starting',
    })
    const preview = sessions[0]!
    preview.options.onEvent({
      type: 'error',
      error: new VoiceOutputError('unavailable', 'Blab stopped'),
    })
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'unavailable', message: 'Blab stopped' })
    )
    expect(getVoiceOutputSnapshot().active).toBeUndefined()

    speakVoiceOutput('again', { messageId: 'm1' })
    stopAllVoiceOutput()
    expect(sessions[1]!.stop).toHaveBeenCalledOnce()
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
  })

  it('does not start without a checked backend and reports unavailable', async () => {
    const onError = vi.fn()
    speakVoiceOutput('hello', { onError })
    expect(sessions).toHaveLength(0)
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'unavailable' }))
  })
})

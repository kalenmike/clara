import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ClaraApiError,
  type ClaraClient,
  type VoiceSpeechEvent,
  type VoiceSpeechRequest,
} from '@clara/sdk'
import type { SpeechCapabilities } from './provider'
import { speechHighlight, startedSpeechWords } from './speech-highlight'
import { STREAM_AUDIO_UNSUPPORTED_MESSAGE, closeSharedSpeechAudioContext } from './speech-player'
import { DEFAULT_VOICE_OUTPUT_SETTINGS, saveVoiceOutputSettings } from './voice-output-settings'
import {
  PREVIEW_PHRASE,
  bindVoiceOutputClient,
  checkVoiceOutput,
  ensureVoiceOutputChecked,
  getVoiceOutputSnapshot,
  loadVoiceOutputBackends,
  resetVoiceOutputControllerForTests,
  resolveVoiceOutput,
  resolveVoiceSelection,
  speakVoiceOutput,
  stopAllVoiceOutput,
  stopVoiceOutput,
  voiceOutputAvailable,
  voiceOutputPlaybackError,
  type VoiceOutputSnapshot,
} from './voice-output-controller'

const CAPS: SpeechCapabilities = {
  backend: { id: 'blab', name: 'Blab', description: 'Blab speaks on the hub computer.' },
  voices: [
    { id: 'voice-1', name: 'Voice One', language: 'en' },
    { id: 'voice-2', name: 'Voice Two' },
  ],
  defaultVoice: 'voice-1',
  speed: { min: 0.5, max: 2, default: 1 },
  sampleRate: 24_000,
  outputs: ['device', 'stream'],
}

class FakeAudioBuffer {
  readonly channels: Float32Array[]
  readonly sampleRate: number
  readonly length: number
  readonly duration: number

  constructor(channels: number, length: number, sampleRate: number) {
    this.channels = Array.from({ length: channels }, () => new Float32Array(length))
    this.sampleRate = sampleRate
    this.length = length
    this.duration = length / sampleRate
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel]!
  }
}

class FakeAudioSource {
  buffer: FakeAudioBuffer | null = null
  startedAt: number | undefined
  stopped = false
  disconnected = false
  onended: (() => void) | null = null

  connect(): void {}
  disconnect(): void {
    this.disconnected = true
  }
  start(when = 0): void {
    this.startedAt = when
  }
  stop(): void {
    this.stopped = true
  }
  end(): void {
    this.stopped = true
    this.onended?.()
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  state: AudioContextState = 'running'
  currentTime = 0
  readonly sampleRate = 48_000
  readonly destination = {}
  readonly buffers: FakeAudioBuffer[] = []
  readonly sources: FakeAudioSource[] = []
  readonly resume = vi.fn(async () => {
    this.state = 'running'
  })
  readonly close = vi.fn(async () => {
    this.state = 'closed'
  })

  constructor() {
    FakeAudioContext.instances.push(this)
  }

  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
    const buffer = new FakeAudioBuffer(channels, length, sampleRate)
    this.buffers.push(buffer)
    return buffer as unknown as AudioBuffer
  }

  createBufferSource(): AudioBufferSourceNode {
    const source = new FakeAudioSource()
    this.sources.push(source)
    return source as unknown as AudioBufferSourceNode
  }
}

function encodeFloats(values: readonly number[]): string {
  const bytes = new Uint8Array(values.length * 4)
  const view = new DataView(bytes.buffer)
  values.forEach((value, index) => view.setFloat32(index * 4, value, true))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function createChannel() {
  type Invocation = {
    pending: VoiceSpeechEvent[]
    ended: boolean
    aborted: boolean
    failure: unknown
    wake: (() => void) | undefined
    input?: VoiceSpeechRequest
    signal?: AbortSignal
  }
  let current: Invocation | undefined

  const notify = (state: Invocation) => {
    const resolve = state.wake
    state.wake = undefined
    resolve?.()
  }

  const speech = vi.fn((nextInput: VoiceSpeechRequest, options?: { signal?: AbortSignal }) => {
    const state: Invocation = {
      pending: [],
      ended: false,
      aborted: false,
      failure: undefined,
      wake: undefined,
      input: nextInput,
      signal: options?.signal,
    }
    current = state
    return (async function* () {
      const onAbort = () => {
        state.aborted = true
        notify(state)
      }
      state.signal?.addEventListener('abort', onAbort, { once: true })
      try {
        while (true) {
          if (state.aborted || state.signal?.aborted) return
          if (state.failure !== undefined) {
            const cause = state.failure
            state.failure = undefined
            throw cause
          }
          const event = state.pending.shift()
          if (event) {
            yield event
            continue
          }
          if (state.ended) return
          await new Promise<void>((resolve) => {
            state.wake = resolve
          })
        }
      } finally {
        state.signal?.removeEventListener('abort', onAbort)
        state.ended = true
      }
    })()
  })

  return {
    speech,
    push: (event: VoiceSpeechEvent) => {
      if (!current) throw new Error('speech has not started')
      current.pending.push(event)
      notify(current)
    },
    end: () => {
      if (!current) return
      current.ended = true
      notify(current)
    },
    fail: (cause: unknown) => {
      if (!current) throw new Error('speech has not started')
      current.failure = cause
      notify(current)
    },
    input: () => current?.input,
    signal: () => current?.signal,
  }
}

function setupClient(caps: SpeechCapabilities = CAPS) {
  const channel = createChannel()
  const capabilities = vi.fn(async () => caps)
  const stop = vi.fn(async () => ({ stopped: true }))
  const client = {
    voice: { capabilities, speech: channel.speech, stop },
  } as unknown as ClaraClient
  return { client, capabilities, channel, stop }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  resetVoiceOutputControllerForTests()
  FakeAudioContext.instances = []
  saveVoiceOutputSettings({
    ...DEFAULT_VOICE_OUTPUT_SETTINGS,
    output: 'device',
    selected: {},
  })
  const storage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  }
  vi.stubGlobal('window', { localStorage: storage })
})

afterEach(() => {
  stopAllVoiceOutput()
  resetVoiceOutputControllerForTests()
  closeSharedSpeechAudioContext()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('checking voice output through the hub', () => {
  it('loads capabilities from the active client and caches the check', async () => {
    const fake = setupClient()
    bindVoiceOutputClient(fake.client, 1)
    saveVoiceOutputSettings({ backend: 'blab' })

    const capabilities = await checkVoiceOutput('blab')
    expect(capabilities).toBe(CAPS)
    expect(fake.capabilities).toHaveBeenCalledOnce()
    expect(getVoiceOutputSnapshot()).toMatchObject({
      checking: false,
      checkedBackend: 'blab',
      capabilities: CAPS,
      backends: [CAPS.backend],
      backendsLoaded: true,
    })

    await ensureVoiceOutputChecked('blab')
    expect(fake.capabilities).toHaveBeenCalledOnce()

    await checkVoiceOutput('blab')
    expect(fake.capabilities).toHaveBeenCalledTimes(2)
  })

  it('keeps a hub check failure cached for the same backend and clears it on retry', async () => {
    const fake = setupClient()
    const failure = new ClaraApiError(
      503,
      'voice_unavailable',
      'Blab is not running on the hub computer.'
    )
    fake.capabilities.mockRejectedValueOnce(failure).mockResolvedValueOnce(CAPS)
    bindVoiceOutputClient(fake.client, 1)
    saveVoiceOutputSettings({ backend: 'blab' })

    await expect(checkVoiceOutput('blab')).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Blab is not running on the hub computer.',
    })
    expect(getVoiceOutputSnapshot()).toMatchObject({
      checking: false,
      checkedBackend: 'blab',
      checkError: expect.objectContaining({
        code: 'unavailable',
        message: 'Blab is not running on the hub computer.',
      }),
    })
    expect(getVoiceOutputSnapshot().capabilities).toBeUndefined()

    await expect(ensureVoiceOutputChecked('blab')).rejects.toMatchObject({
      code: 'unavailable',
    })
    expect(fake.capabilities).toHaveBeenCalledOnce()

    await expect(checkVoiceOutput('blab')).resolves.toBe(CAPS)
    expect(fake.capabilities).toHaveBeenCalledTimes(2)
    expect(getVoiceOutputSnapshot().checkError).toBeUndefined()
  })

  it('loads the hub-defined backend for read-only service info', async () => {
    const fake = setupClient()
    bindVoiceOutputClient(fake.client, 1)
    await expect(loadVoiceOutputBackends()).resolves.toEqual([CAPS.backend])
    expect(getVoiceOutputSnapshot()).toMatchObject({
      backends: [CAPS.backend],
      backendsLoaded: true,
      backendsLoading: false,
    })
    await loadVoiceOutputBackends()
    expect(fake.capabilities).toHaveBeenCalledOnce()
  })

  it('explains a missing hub connection', async () => {
    await expect(checkVoiceOutput('blab')).rejects.toMatchObject({
      code: 'unavailable',
      message: expect.stringContaining('not connected to a hub'),
    })
    await expect(loadVoiceOutputBackends()).rejects.toMatchObject({ code: 'unavailable' })
    expect(getVoiceOutputSnapshot().backendsError?.message).toContain('not connected to a hub')
  })

  it('clears check state and stops speech on disconnect or connection generation changes', async () => {
    const fake = setupClient()
    bindVoiceOutputClient(fake.client, 1)
    saveVoiceOutputSettings({ enabled: true, backend: 'blab', output: 'device' })
    await checkVoiceOutput('blab')
    expect(getVoiceOutputSnapshot().capabilities).toBe(CAPS)

    speakVoiceOutput('hello', { messageId: 'm1' })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledOnce())
    const utteranceId = fake.channel.input()!.utteranceId
    await settle()

    bindVoiceOutputClient(null, 2)
    expect(getVoiceOutputSnapshot().backends).toEqual([])
    expect(getVoiceOutputSnapshot().capabilities).toBeUndefined()
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
    expect(speechHighlight.getSnapshot()).toBeNull()
    await vi.waitFor(() => expect(fake.stop).toHaveBeenCalledWith({ utteranceId }))
    expect(fake.channel.signal()?.aborted).toBe(true)

    const other = setupClient()
    bindVoiceOutputClient(other.client, 3)
    await checkVoiceOutput('blab')
    bindVoiceOutputClient(other.client, 4)
    expect(getVoiceOutputSnapshot().capabilities).toBeUndefined()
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

describe('resolving playback output', () => {
  it('uses the saved output when the hub advertises it', () => {
    expect(resolveVoiceOutput('device', CAPS)).toEqual({
      output: 'device',
      outputFallback: false,
    })
    expect(resolveVoiceOutput('stream', CAPS)).toEqual({
      output: 'stream',
      outputFallback: false,
    })
  })

  it('falls back to an advertised output with a note flag', () => {
    expect(resolveVoiceOutput('stream', { ...CAPS, outputs: ['device'] })).toEqual({
      output: 'device',
      outputFallback: true,
    })
    expect(resolveVoiceOutput('device', { ...CAPS, outputs: ['stream'] })).toEqual({
      output: 'stream',
      outputFallback: true,
    })
  })

  it('explains stream playback without Web Audio while allowing device playback', () => {
    vi.stubGlobal('AudioContext', undefined)
    expect(voiceOutputPlaybackError('stream', CAPS)).toMatchObject({
      code: 'unsupported',
      message: STREAM_AUDIO_UNSUPPORTED_MESSAGE,
    })
    expect(voiceOutputPlaybackError('device', CAPS)).toBeUndefined()

    vi.stubGlobal('AudioContext', FakeAudioContext)
    expect(voiceOutputPlaybackError('stream', CAPS)).toBeUndefined()
  })
})

describe('availability', () => {
  it('requires enabled settings and a successful hub check, not a desktop shell', async () => {
    const fake = setupClient()
    bindVoiceOutputClient(fake.client, 1)
    const enabled = {
      ...DEFAULT_VOICE_OUTPUT_SETTINGS,
      enabled: true,
      backend: 'blab',
      output: 'device' as const,
    }
    let snapshot: VoiceOutputSnapshot = getVoiceOutputSnapshot()
    expect(voiceOutputAvailable(enabled, snapshot)).toBe(false)

    await checkVoiceOutput('blab')
    snapshot = getVoiceOutputSnapshot()
    expect(voiceOutputAvailable(enabled, snapshot)).toBe(true)
    expect(voiceOutputAvailable({ ...enabled, enabled: false }, snapshot)).toBe(false)
    expect(voiceOutputAvailable(enabled, { ...snapshot, capabilities: undefined })).toBe(false)
  })

  it('requires Web Audio only for streamed playback', async () => {
    const fake = setupClient()
    bindVoiceOutputClient(fake.client, 1)
    await checkVoiceOutput('blab')
    const snapshot = getVoiceOutputSnapshot()

    vi.stubGlobal('AudioContext', undefined)
    expect(
      voiceOutputAvailable(
        { ...DEFAULT_VOICE_OUTPUT_SETTINGS, enabled: true, output: 'device' },
        snapshot
      )
    ).toBe(true)
    expect(
      voiceOutputAvailable(
        { ...DEFAULT_VOICE_OUTPUT_SETTINGS, enabled: true, output: 'stream' },
        snapshot
      )
    ).toBe(false)

    vi.stubGlobal('AudioContext', FakeAudioContext)
    expect(
      voiceOutputAvailable(
        { ...DEFAULT_VOICE_OUTPUT_SETTINGS, enabled: true, output: 'stream' },
        snapshot
      )
    ).toBe(true)
  })
})

describe('speaking', () => {
  async function ready(
    options: {
      output?: 'device' | 'stream'
      caps?: SpeechCapabilities
    } = {}
  ) {
    const fake = setupClient(options.caps ?? CAPS)
    bindVoiceOutputClient(fake.client, 1)
    saveVoiceOutputSettings({
      ...DEFAULT_VOICE_OUTPUT_SETTINGS,
      enabled: true,
      backend: 'blab',
      output: options.output ?? 'device',
      selected: { blab: { voice: 'voice-2', speed: 1.5 } },
    })
    await checkVoiceOutput('blab')
    return fake
  }

  it('submits the utterance on end and tracks device playback events', async () => {
    const fake = await ready()
    const onError = vi.fn()
    speakVoiceOutput('Hello **world**', { messageId: 'm1', onError })

    expect(getVoiceOutputSnapshot().active).toMatchObject({
      messageId: 'm1',
      kind: 'message',
      status: 'starting',
    })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledOnce())
    const input = fake.channel.input()!
    expect(input).toMatchObject({
      text: 'Hello **world**',
      voice: 'voice-2',
      speed: 1.5,
      output: 'device',
    })
    expect(input.utteranceId).toMatch(/^speech-/)

    fake.channel.push({
      type: 'started',
      utteranceId: input.utteranceId,
      output: 'device',
      sampleRate: 24_000,
      format: 'f32le',
    })
    await vi.waitFor(() => expect(getVoiceOutputSnapshot().active?.status).toBe('speaking'))
    fake.channel.push({
      type: 'segment',
      utteranceId: input.utteranceId,
      index: 0,
      text: 'Hello',
      start: 0,
      duration: 0.4,
      sourceStart: 0,
      sourceEnd: 5,
      words: [{ text: 'Hello', start: 0, end: 0.4, startOffset: 0, endOffset: 5 }],
    })
    fake.channel.push({ type: 'ended', utteranceId: input.utteranceId })
    await vi.waitFor(() => expect(getVoiceOutputSnapshot().active).toBeUndefined())
    expect(onError).not.toHaveBeenCalled()
  })

  it('routes message segment timings to word highlighting and clears on stop', async () => {
    const fake = await ready()
    speakVoiceOutput('Hello world', { messageId: 'm1' })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledOnce())
    const utteranceId = fake.channel.input()!.utteranceId
    expect(speechHighlight.getSnapshot()).toMatchObject({ messageId: 'm1', elapsed: 0 })

    fake.channel.push({
      type: 'segment',
      utteranceId,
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
    await vi.waitFor(() => {
      const snapshot = speechHighlight.getSnapshot()
      expect(snapshot).not.toBeNull()
      expect(startedSpeechWords(snapshot!).map((word) => word.text)).toEqual(['Hello'])
    })

    stopVoiceOutput()
    expect(speechHighlight.getSnapshot()).toBeNull()
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
    await vi.waitFor(() => expect(fake.stop).toHaveBeenCalledWith({ utteranceId }))
    expect(fake.channel.signal()?.aborted).toBe(true)
  })

  it('does not create word highlighting for preview speech', async () => {
    const fake = await ready()
    speakVoiceOutput(PREVIEW_PHRASE, { kind: 'preview' })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledOnce())
    const utteranceId = fake.channel.input()!.utteranceId
    fake.channel.push({
      type: 'segment',
      utteranceId,
      index: 1,
      text: 'Hi',
      start: 0,
      duration: 0.2,
      sourceStart: 0,
      sourceEnd: 2,
      words: [{ text: 'Hi', start: 0, end: 0.2, startOffset: 0, endOffset: 2 }],
    })
    await settle()
    expect(speechHighlight.getSnapshot()).toBeNull()
  })

  it('stops the current session when another speech starts and ignores stale events', async () => {
    const fake = await ready()
    const firstError = vi.fn()
    speakVoiceOutput('first', { messageId: 'm1', onError: firstError })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledTimes(1))
    const first = fake.channel.input()!
    const firstSignal = fake.channel.signal()!

    speakVoiceOutput('second', { messageId: 'm2' })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledTimes(2))
    const second = fake.channel.input()!
    expect(second.utteranceId).not.toBe(first.utteranceId)
    expect(firstSignal.aborted).toBe(true)
    expect(getVoiceOutputSnapshot().active).toEqual({
      utteranceId: second.utteranceId,
      messageId: 'm2',
      kind: 'message',
      status: 'starting',
    })
    expect(fake.stop).toHaveBeenCalledWith({ utteranceId: first.utteranceId })

    fake.channel.push({ type: 'error', utteranceId: first.utteranceId, code: 'busy', message: 'x' })
    fake.channel.push({
      type: 'error',
      utteranceId: second.utteranceId,
      code: 'busy',
      message: 'Busy with other speech.',
    })
    await vi.waitFor(() => expect(getVoiceOutputSnapshot().active).toBeUndefined())
    expect(firstError).not.toHaveBeenCalled()
  })

  it('stops while starting without submitting the utterance and ignores late events', async () => {
    const fake = await ready()
    const onError = vi.fn()
    speakVoiceOutput('hello', { messageId: 'm1', onError })
    const utteranceId = getVoiceOutputSnapshot().active!.utteranceId

    stopVoiceOutput()
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
    await settle()
    expect(fake.channel.speech).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(fake.stop).toHaveBeenCalledWith({ utteranceId }))
    expect(onError).not.toHaveBeenCalled()
  })

  it('reports an API failure and clears active speech', async () => {
    const fake = await ready()
    const onError = vi.fn()
    speakVoiceOutput('hello', { messageId: 'm1', onError })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledOnce())
    fake.channel.fail(
      new ClaraApiError(503, 'voice_not_configured', 'Set up Blab on the hub first.')
    )
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'unavailable',
        message: 'Set up Blab on the hub first.',
      })
    )
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
  })

  it('reports an event error, clears active speech, and supports preview/stopAll', async () => {
    const fake = await ready()
    const onError = vi.fn()
    speakVoiceOutput(PREVIEW_PHRASE, { kind: 'preview', onError })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledOnce())
    const utteranceId = fake.channel.input()!.utteranceId
    expect(getVoiceOutputSnapshot().active).toMatchObject({
      kind: 'preview',
      status: 'starting',
    })
    fake.channel.push({
      type: 'error',
      utteranceId,
      code: 'voice_unavailable',
      message: 'Blab stopped.',
    })
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'unavailable', message: 'Blab stopped.' })
    )
    expect(getVoiceOutputSnapshot().active).toBeUndefined()

    speakVoiceOutput('again', { messageId: 'm1' })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledTimes(2))
    stopAllVoiceOutput()
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
  })

  it('does not start without a checked service and reports unavailable', async () => {
    const fake = setupClient()
    bindVoiceOutputClient(fake.client, 1)
    const onError = vi.fn()
    speakVoiceOutput('hello', { onError })
    expect(fake.channel.speech).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'unavailable' }))
  })

  it('reports unsupported streamed playback without starting speech', async () => {
    vi.stubGlobal('AudioContext', undefined)
    const fake = await ready({ output: 'stream' })
    const onError = vi.fn()
    speakVoiceOutput('hello', { onError })
    expect(fake.channel.speech).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'unsupported',
        message: STREAM_AUDIO_UNSUPPORTED_MESSAGE,
      })
    )
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
  })

  it('waits for client audio playback after hub ended and uses its real clock', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext)
    const fake = await ready({ output: 'stream' })
    const onError = vi.fn()
    speakVoiceOutput('Hello world', { messageId: 'm1', onError })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledOnce())
    const utteranceId = fake.channel.input()!.utteranceId

    fake.channel.push({
      type: 'started',
      utteranceId,
      output: 'stream',
      sampleRate: 10,
      format: 'f32le',
    })
    fake.channel.push({
      type: 'segment',
      utteranceId,
      index: 0,
      text: 'Hello world',
      start: 0,
      duration: 1,
      sourceStart: 0,
      sourceEnd: 11,
      words: [
        { text: 'Hello', start: 0, end: 0.2, startOffset: 0, endOffset: 5 },
        { text: 'world', start: 0.5, end: 0.7, startOffset: 6, endOffset: 11 },
      ],
    })
    const chunkData = encodeFloats([0, 0])
    fake.channel.push({
      type: 'audio',
      utteranceId,
      seq: 0,
      timestamp: 0,
      encoding: 'f32le',
      sampleRate: 10,
      channels: 1,
      data: chunkData,
    })
    fake.channel.push({
      type: 'audio',
      utteranceId,
      seq: 1,
      timestamp: 0.2,
      encoding: 'f32le',
      sampleRate: 10,
      channels: 1,
      data: chunkData,
    })
    fake.channel.push({ type: 'ended', utteranceId })

    const context = FakeAudioContext.instances[0]!
    await vi.waitFor(() => expect(context.sources).toHaveLength(2))
    // Hub ended, but the scheduled audio has not played yet.
    expect(getVoiceOutputSnapshot().active?.status).toBe('speaking')

    context.currentTime = 0.1
    const snapshot = speechHighlight.getSnapshot()!
    // The first source starts at 0.05 s; 0.1 s of context time is 0.05 s of audio.
    expect(snapshot.elapsed).toBeCloseTo(0.05, 6)
    expect(startedSpeechWords(snapshot).map((word) => word.text)).toEqual(['Hello'])

    context.sources[0]!.end()
    expect(getVoiceOutputSnapshot().active).toBeDefined()
    context.sources[1]!.end()
    await vi.waitFor(() => expect(getVoiceOutputSnapshot().active).toBeUndefined())
    expect(speechHighlight.getSnapshot()).toBeNull()
    expect(onError).not.toHaveBeenCalled()
  })

  it('stops streamed audio immediately and aborts the request', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext)
    const fake = await ready({ output: 'stream' })
    speakVoiceOutput('Hello', { messageId: 'm1' })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledOnce())
    const utteranceId = fake.channel.input()!.utteranceId
    fake.channel.push({
      type: 'audio',
      utteranceId,
      seq: 0,
      timestamp: 0,
      encoding: 'f32le',
      sampleRate: 10,
      channels: 1,
      data: encodeFloats([0, 0]),
    })
    const context = FakeAudioContext.instances[0]!
    await vi.waitFor(() => expect(context.sources).toHaveLength(1))

    stopVoiceOutput()
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
    expect(speechHighlight.getSnapshot()).toBeNull()
    expect(context.sources[0]!.stopped).toBe(true)
    expect(context.sources[0]!.disconnected).toBe(true)
    expect(fake.channel.signal()?.aborted).toBe(true)
    await vi.waitFor(() => expect(fake.stop).toHaveBeenCalledWith({ utteranceId }))
  })

  it('reports a client audio decode failure and stops the stream', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext)
    const fake = await ready({ output: 'stream' })
    const onError = vi.fn()
    speakVoiceOutput('Hello', { messageId: 'm1', onError })
    await vi.waitFor(() => expect(fake.channel.speech).toHaveBeenCalledOnce())
    const utteranceId = fake.channel.input()!.utteranceId
    fake.channel.push({
      type: 'audio',
      utteranceId,
      seq: 0,
      timestamp: 0,
      encoding: 'f32le',
      sampleRate: 10,
      channels: 1,
      data: 'not base64!',
    })
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'service', message: expect.stringContaining('audio') })
    )
    expect(getVoiceOutputSnapshot().active).toBeUndefined()
    expect(speechHighlight.getSnapshot()).toBeNull()
    await vi.waitFor(() => expect(fake.stop).toHaveBeenCalledWith({ utteranceId }))
  })
})

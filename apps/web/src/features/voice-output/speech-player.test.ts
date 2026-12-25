import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SpeechAudioChunk } from './provider'
import {
  STREAM_AUDIO_BLOCKED_MESSAGE,
  STREAM_AUDIO_UNSUPPORTED_MESSAGE,
  SpeechAudioPlayer,
  closeSharedSpeechAudioContext,
  isSpeechAudioSupported,
  warmSpeechAudioContext,
} from './speech-player'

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
    const data = this.channels[channel]
    if (!data) throw new Error(`no channel ${channel}`)
    return data
  }
}

class FakeAudioSource {
  buffer: FakeAudioBuffer | null = null
  startedAt: number | undefined
  stopped = false
  disconnected = false
  onended: (() => void) | null = null
  readonly connected: unknown[] = []

  connect(destination: unknown): void {
    this.connected.push(destination)
  }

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
  readonly destination = { name: 'destination' }
  readonly buffers: FakeAudioBuffer[] = []
  readonly sources: FakeAudioSource[] = []
  resumeCalls = 0
  resumeHandler: (() => Promise<void>) | undefined

  constructor() {
    FakeAudioContext.instances.push(this)
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1
    if (this.resumeHandler) await this.resumeHandler()
    else this.state = 'running'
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

  async close(): Promise<void> {
    this.state = 'closed'
  }
}

function createFake() {
  const context = new FakeAudioContext()
  return {
    context,
    createContext: () => context as unknown as AudioContext,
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

function audioChunk(
  values: readonly number[],
  overrides: Partial<SpeechAudioChunk> = {}
): SpeechAudioChunk {
  return {
    seq: 0,
    timestamp: 0,
    encoding: 'f32le',
    sampleRate: 10,
    channels: 1,
    data: encodeFloats(values),
    ...overrides,
  }
}

afterEach(() => {
  FakeAudioContext.instances = []
  closeSharedSpeechAudioContext()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Web Audio streamed speech player', () => {
  it('reports Web Audio support from the global AudioContext', () => {
    vi.stubGlobal('AudioContext', undefined)
    expect(isSpeechAudioSupported()).toBe(false)
    vi.stubGlobal('AudioContext', FakeAudioContext)
    expect(isSpeechAudioSupported()).toBe(true)
  })

  it('creates and resumes the shared context synchronously for a gesture', () => {
    FakeAudioContext.instances = []
    class SuspendedAudioContext extends FakeAudioContext {
      constructor() {
        super()
        this.state = 'suspended'
      }
    }
    vi.stubGlobal('AudioContext', SuspendedAudioContext)
    warmSpeechAudioContext()
    expect(FakeAudioContext.instances).toHaveLength(1)
    expect(FakeAudioContext.instances[0]!.resumeCalls).toBe(1)
    expect(FakeAudioContext.instances[0]!.state).toBe('running')
    warmSpeechAudioContext()
    expect(FakeAudioContext.instances[0]!.resumeCalls).toBe(1)
  })

  it('fails clearly when Web Audio is unavailable', () => {
    const player = new SpeechAudioPlayer({ createContext: () => null })
    expect(() => player.prepare()).toThrowError(
      expect.objectContaining({
        code: 'unsupported',
        message: STREAM_AUDIO_UNSUPPORTED_MESSAGE,
      })
    )
  })

  it('decodes base64 f32le mono and multichannel PCM at the declared sample rate', async () => {
    const { context, createContext } = createFake()
    const player = new SpeechAudioPlayer({ createContext })
    player.prepare()
    player.enqueue(audioChunk([0.25, -0.5], { sampleRate: 24_000, channels: 1 }))
    player.enqueue(
      audioChunk([0.1, 0.2, 0.3, 0.4], {
        seq: 1,
        timestamp: 2 / 24_000,
        sampleRate: 24_000,
        channels: 2,
      })
    )
    await vi.waitFor(() => expect(context.sources).toHaveLength(2))
    const mono = context.buffers[0]!
    expect(mono.sampleRate).toBe(24_000)
    expect(mono.channels).toHaveLength(1)
    expect(Array.from(mono.getChannelData(0))).toEqual([0.25, -0.5])
    const stereo = context.buffers[1]!
    expect(stereo.channels).toHaveLength(2)
    expect(Array.from(stereo.getChannelData(0))).toEqual([
      expect.closeTo(0.1, 6),
      expect.closeTo(0.3, 6),
    ])
    expect(Array.from(stereo.getChannelData(1))).toEqual([
      expect.closeTo(0.2, 6),
      expect.closeTo(0.4, 6),
    ])
  })

  it('schedules chunks ahead of time gaplessly on the cumulative timeline', async () => {
    const { context, createContext } = createFake()
    const player = new SpeechAudioPlayer({ createContext })
    player.prepare()
    // 4 frames at 10 Hz: each chunk lasts 0.4 s.
    const values = [0, 0, 0, 0]
    player.enqueue(audioChunk(values, { seq: 0, timestamp: 0 }))
    player.enqueue(audioChunk(values, { seq: 1, timestamp: 0.4 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(2))
    expect(context.sources[0]!.startedAt).toBeCloseTo(0.05, 6)
    expect(context.sources[1]!.startedAt).toBeCloseTo(0.45, 6)

    context.currentTime = 0.1
    player.enqueue(audioChunk(values, { seq: 2, timestamp: 0.8 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(3))
    expect(context.sources[2]!.startedAt).toBeCloseTo(0.85, 6)
  })

  it('resyncs late chunks after scheduled audio without overlapping or drifting', async () => {
    const { context, createContext } = createFake()
    const player = new SpeechAudioPlayer({ createContext })
    player.prepare()
    const values = [0, 0] // 0.2 s at 10 Hz
    player.enqueue(audioChunk(values, { seq: 0, timestamp: 0 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(1))
    expect(context.sources[0]!.startedAt).toBeCloseTo(0.05, 6)

    // The second chunk arrives after its timeline position passed.
    context.currentTime = 0.4
    player.enqueue(audioChunk(values, { seq: 1, timestamp: 0.2 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(2))
    expect(context.sources[1]!.startedAt).toBeCloseTo(0.41, 6)

    // Its offset was rebased, so the next chunk keeps the same relative spacing.
    player.enqueue(audioChunk(values, { seq: 2, timestamp: 0.4 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(3))
    expect(context.sources[2]!.startedAt).toBeCloseTo(0.61, 6)
    for (let index = 1; index < context.sources.length; index += 1) {
      const previous = context.sources[index - 1]!.startedAt ?? 0
      const current = context.sources[index]!.startedAt ?? 0
      expect(current).toBeGreaterThanOrEqual(previous + 0.2 - 1e-9)
    }
  })

  it('reports the real playback position including gaps between chunks', async () => {
    const { context, createContext } = createFake()
    const player = new SpeechAudioPlayer({ createContext })
    player.prepare()
    expect(player.position()).toBe(0)
    const values = [0, 0] // 0.2 s at 10 Hz
    player.enqueue(audioChunk(values, { seq: 0, timestamp: 0 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(1))
    expect(context.sources[0]!.startedAt).toBeCloseTo(0.05, 6)

    context.currentTime = 0.05
    expect(player.position()).toBeCloseTo(0, 6)
    context.currentTime = 0.15
    expect(player.position()).toBeCloseTo(0.1, 6)
    context.currentTime = 0.25
    expect(player.position()).toBeCloseTo(0.2, 6)

    player.enqueue(audioChunk(values, { seq: 1, timestamp: 0.5 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(2))
    expect(context.sources[1]!.startedAt).toBeCloseTo(0.55, 6)
    context.currentTime = 0.5
    expect(player.position()).toBeCloseTo(0.2, 6)
    context.currentTime = 0.6
    expect(player.position()).toBeCloseTo(0.55, 6)
  })

  it('waits for scheduled client audio to finish after hub ended', async () => {
    const { context, createContext } = createFake()
    const onFinished = vi.fn()
    const player = new SpeechAudioPlayer({ createContext, onFinished })
    player.prepare()
    player.enqueue(audioChunk([0, 0], { seq: 0, timestamp: 0 }))
    player.enqueue(audioChunk([0, 0], { seq: 1, timestamp: 0.2 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(2))

    player.finishInput()
    expect(onFinished).not.toHaveBeenCalled()
    context.sources[0]!.end()
    expect(onFinished).not.toHaveBeenCalled()
    context.sources[1]!.end()
    expect(onFinished).toHaveBeenCalledOnce()
  })

  it('finishes immediately when the hub ended with no audio chunks', () => {
    const { createContext } = createFake()
    const onFinished = vi.fn()
    const player = new SpeechAudioPlayer({ createContext, onFinished })
    player.prepare()
    player.finishInput()
    expect(onFinished).toHaveBeenCalledOnce()
  })

  it('reports malformed audio and unsupported encodings as service errors', async () => {
    const { context, createContext } = createFake()
    const onError = vi.fn()
    const player = new SpeechAudioPlayer({ createContext, onError })
    player.prepare()

    player.enqueue(audioChunk([0, 0], { data: 'not base64!' }))
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'service',
        message: 'The speech service sent audio Clara cannot read.',
      })
    )

    const secondError = vi.fn()
    const second = new SpeechAudioPlayer({ createContext, onError: secondError })
    second.prepare()
    second.enqueue(audioChunk([0, 0], { encoding: 'mp3' }))
    expect(secondError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'service', message: expect.stringContaining('mp3') })
    )

    const thirdError = vi.fn()
    const third = new SpeechAudioPlayer({ createContext, onError: thirdError })
    third.prepare()
    third.enqueue(audioChunk([0, 0], { timestamp: -1 }))
    expect(thirdError).toHaveBeenCalledWith(expect.objectContaining({ code: 'service' }))
    expect(context.sources).toHaveLength(0)
  })

  it('resumes a suspended context under the gesture and schedules once running', async () => {
    const { context, createContext } = createFake()
    context.state = 'suspended'
    context.resumeHandler = async () => {
      context.state = 'running'
    }
    const player = new SpeechAudioPlayer({ createContext })
    player.prepare()
    expect(context.resumeCalls).toBe(1)
    player.enqueue(audioChunk([0, 0], { seq: 0, timestamp: 0 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(1))
  })

  it('reports blocked autoplay when the context stays suspended', async () => {
    const { context, createContext } = createFake()
    context.state = 'suspended'
    context.resumeHandler = async () => {
      throw new Error('NotAllowedError')
    }
    const onError = vi.fn()
    const player = new SpeechAudioPlayer({ createContext, onError })
    player.prepare()
    await vi.waitFor(() => expect(context.resumeCalls).toBe(1))
    player.enqueue(audioChunk([0, 0], { seq: 0, timestamp: 0 }))
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'unavailable', message: STREAM_AUDIO_BLOCKED_MESSAGE })
    )
    expect(context.sources).toHaveLength(0)
  })

  it('times out a suspended context that never resumes', async () => {
    const { context, createContext } = createFake()
    context.state = 'suspended'
    context.resumeHandler = () => new Promise<void>(() => {})
    const onError = vi.fn()
    const player = new SpeechAudioPlayer({ createContext, onError, resumeTimeoutMs: 5 })
    player.prepare()
    player.enqueue(audioChunk([0, 0], { seq: 0, timestamp: 0 }))
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'unavailable', message: STREAM_AUDIO_BLOCKED_MESSAGE })
    )
  })

  it('stops and disconnects sources immediately, ignoring late events', async () => {
    const { context, createContext } = createFake()
    const onFinished = vi.fn()
    const onError = vi.fn()
    const player = new SpeechAudioPlayer({ createContext, onFinished, onError })
    player.prepare()
    player.enqueue(audioChunk([0, 0], { seq: 0, timestamp: 0 }))
    player.enqueue(audioChunk([0, 0], { seq: 1, timestamp: 0.2 }))
    await vi.waitFor(() => expect(context.sources).toHaveLength(2))

    player.stop()
    for (const source of context.sources) {
      expect(source.stopped).toBe(true)
      expect(source.disconnected).toBe(true)
    }
    context.sources[0]!.end()
    player.finishInput()
    player.enqueue(audioChunk([0, 0], { seq: 2, timestamp: 0.4 }))
    expect(context.sources).toHaveLength(2)
    expect(onFinished).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})

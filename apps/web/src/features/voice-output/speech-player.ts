import { VoiceOutputError, toVoiceOutputError, type SpeechAudioChunk } from './provider'

const START_LEAD_SECONDS = 0.05
const MIN_SCHEDULE_LEAD_SECONDS = 0.01
const RESUME_TIMEOUT_MS = 1_500

export const STREAM_AUDIO_UNSUPPORTED_MESSAGE =
  'This browser cannot play streamed speech audio. Choose Speech service device playback for the hub computer.'
export const STREAM_AUDIO_BLOCKED_MESSAGE =
  'The browser blocked audio playback. Press Preview voice or play a reply again to allow sound.'

type AudioContextConstructor = new () => AudioContext

function isRunning(context: AudioContext): boolean {
  return context.state === 'running'
}

function audioContextConstructor(): AudioContextConstructor | undefined {
  const scope = globalThis as typeof globalThis & {
    webkitAudioContext?: AudioContextConstructor
  }
  if (typeof AudioContext !== 'undefined') return AudioContext
  return scope.webkitAudioContext
}

/** True when this browser exposes Web Audio for streamed speech playback. */
export function isSpeechAudioSupported(): boolean {
  return audioContextConstructor() !== undefined
}

let sharedContext: AudioContext | null = null

function acquireSharedAudioContext(): AudioContext | null {
  const Ctor = audioContextConstructor()
  if (!Ctor) return null
  if (!sharedContext || sharedContext.state === 'closed') {
    try {
      sharedContext = new Ctor()
    } catch {
      sharedContext = null
    }
  }
  return sharedContext
}

/**
 * Close the shared speech AudioContext. Normal playback keeps one context so
 * a gesture that unlocked audio also lets later automatic replies play; only
 * tests and teardown need to close it.
 */
/**
 * Create and resume the shared speech AudioContext from a user gesture so a
 * later streamed reply can play even after an async check or reply arrives.
 */
export function warmSpeechAudioContext(): void {
  const context = acquireSharedAudioContext()
  if (!context || context.state === 'running') return
  try {
    void Promise.resolve(context.resume()).catch(() => undefined)
  } catch {
    // Playback will report a clearer blocked-audio error when a reply arrives.
  }
}

export function closeSharedSpeechAudioContext(): void {
  const current = sharedContext
  sharedContext = null
  if (!current) return
  try {
    void Promise.resolve(current.close()).catch(() => undefined)
  } catch {
    // The context was already closed or unavailable.
  }
}

export type SpeechAudioPlayerOptions = {
  /** Test seam; defaults to the shared browser AudioContext. */
  createContext?: () => AudioContext | null
  onFinished?: () => void
  onError?: (error: VoiceOutputError) => void
  resumeTimeoutMs?: number
}

type DecodedChunk = {
  buffer: AudioBuffer
  timestamp: number
  duration: number
}

type ScheduledSegment = {
  source: AudioBufferSourceNode
  timelineStart: number
  duration: number
  contextStart: number
  contextEnd: number
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function decodeChunk(context: AudioContext, chunk: SpeechAudioChunk): DecodedChunk {
  if (chunk.encoding !== 'f32le') {
    throw new VoiceOutputError(
      'service',
      `The speech service sent unsupported audio encoding "${chunk.encoding}".`
    )
  }
  if (
    !Number.isInteger(chunk.channels) ||
    chunk.channels < 1 ||
    !Number.isInteger(chunk.sampleRate) ||
    chunk.sampleRate < 1
  ) {
    throw new VoiceOutputError('service', 'The speech service sent invalid audio format details.')
  }
  if (!Number.isFinite(chunk.timestamp) || chunk.timestamp < 0) {
    throw new VoiceOutputError('service', 'The speech service sent an invalid audio timing.')
  }
  let bytes: Uint8Array
  try {
    bytes = decodeBase64(chunk.data)
  } catch {
    throw new VoiceOutputError('service', 'The speech service sent audio Clara cannot read.')
  }
  const frameBytes = 4 * chunk.channels
  if (bytes.byteLength === 0 || bytes.byteLength % frameBytes !== 0) {
    throw new VoiceOutputError('service', 'The speech service sent audio Clara cannot read.')
  }
  const frames = bytes.byteLength / frameBytes
  const buffer = context.createBuffer(chunk.channels, frames, chunk.sampleRate)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < chunk.channels; channel += 1) {
      const offset = (frame * chunk.channels + channel) * 4
      buffer.getChannelData(channel)[frame] = view.getFloat32(offset, true)
    }
  }
  return {
    buffer,
    timestamp: chunk.timestamp,
    duration: frames / chunk.sampleRate,
  }
}

/**
 * Web Audio playback for one streamed utterance. Chunks are decoded at their
 * declared sample rate (Web Audio resamples them to the context rate) and
 * scheduled gaplessly on the utterance's cumulative timeline. The player also
 * reports the real playback position so word highlighting follows what is
 * actually heard rather than how far ahead the stream synthesized.
 */
export class SpeechAudioPlayer {
  private readonly options: SpeechAudioPlayerOptions
  private context: AudioContext | null = null
  private resumeResult: Promise<VoiceOutputError | undefined> | undefined
  private resumeCleanup: (() => void) | undefined
  private queue: DecodedChunk[] = []
  private segments: ScheduledSegment[] = []
  private liveSources = new Set<AudioBufferSourceNode>()
  private timelineOffset: number | undefined
  private scheduledEndContextTime = 0
  private draining = false
  private stopped = false
  private failed = false
  private inputEnded = false
  private finished = false

  constructor(options: SpeechAudioPlayerOptions = {}) {
    this.options = options
  }

  /**
   * Acquire/resume the AudioContext synchronously from the caller's gesture
   * when possible, before any network audio arrives.
   */
  prepare(): void {
    if (this.stopped || this.failed || this.context) return
    const context = (this.options.createContext ?? acquireSharedAudioContext)()
    if (!context) {
      throw new VoiceOutputError('unsupported', STREAM_AUDIO_UNSUPPORTED_MESSAGE)
    }
    this.context = context
    if (!isRunning(context)) {
      this.resumeResult = this.beginResume(context)
    }
  }

  private beginResume(context: AudioContext): Promise<VoiceOutputError | undefined> {
    const timeoutMs = this.options.resumeTimeoutMs ?? RESUME_TIMEOUT_MS
    return new Promise<VoiceOutputError | undefined>((resolve) => {
      let settled = false
      const timeout: { timer?: ReturnType<typeof setTimeout> } = {}
      const finish = (error?: VoiceOutputError): void => {
        if (settled) return
        settled = true
        if (timeout.timer !== undefined) clearTimeout(timeout.timer)
        this.resumeCleanup = undefined
        resolve(error)
      }
      this.resumeCleanup = () => finish(undefined)
      timeout.timer = setTimeout(() => {
        finish(new VoiceOutputError('unavailable', STREAM_AUDIO_BLOCKED_MESSAGE))
      }, timeoutMs)
      let resumed: Promise<void>
      try {
        // Call resume synchronously so a user gesture still unlocks playback.
        resumed = Promise.resolve(context.resume())
      } catch {
        finish(new VoiceOutputError('unavailable', STREAM_AUDIO_BLOCKED_MESSAGE))
        return
      }
      resumed.then(
        () => {
          if (this.stopped) {
            finish(undefined)
            return
          }
          if (!isRunning(context)) {
            finish(new VoiceOutputError('unavailable', STREAM_AUDIO_BLOCKED_MESSAGE))
            return
          }
          finish(undefined)
        },
        () => {
          finish(new VoiceOutputError('unavailable', STREAM_AUDIO_BLOCKED_MESSAGE))
        }
      )
    })
  }

  private async ensureRunning(): Promise<VoiceOutputError | undefined> {
    const context = this.context
    if (!context) {
      return new VoiceOutputError('unsupported', STREAM_AUDIO_UNSUPPORTED_MESSAGE)
    }
    if (this.resumeResult) {
      const pending = this.resumeResult
      const error = await pending
      if (this.resumeResult === pending) this.resumeResult = undefined
      if (this.stopped) return undefined
      if (error) return error
    }
    if (isRunning(context)) return undefined
    if (!this.resumeResult) this.resumeResult = this.beginResume(context)
    const pending = this.resumeResult
    const error = await pending
    if (this.resumeResult === pending) this.resumeResult = undefined
    if (this.stopped) return undefined
    if (error) return error
    if (!isRunning(context)) {
      return new VoiceOutputError('unavailable', STREAM_AUDIO_BLOCKED_MESSAGE)
    }
    return undefined
  }

  /** Decode and queue one chunk; playback scheduling starts on the first chunk. */
  enqueue(chunk: SpeechAudioChunk): void {
    if (this.stopped || this.failed || this.finished) return
    try {
      if (!this.context) this.prepare()
      if (!this.context) {
        throw new VoiceOutputError('unsupported', STREAM_AUDIO_UNSUPPORTED_MESSAGE)
      }
      this.queue.push(decodeChunk(this.context, chunk))
    } catch (cause) {
      this.fail(cause)
      return
    }
    void this.drain()
  }

  private async drain(): Promise<void> {
    if (this.draining) return
    this.draining = true
    try {
      while (this.queue.length > 0 && !this.stopped && !this.failed && !this.finished) {
        const error = await this.ensureRunning()
        if (this.stopped || this.failed || this.finished) return
        if (error) {
          this.fail(error)
          return
        }
        const context = this.context
        if (!context || !isRunning(context)) {
          this.fail(new VoiceOutputError('unavailable', STREAM_AUDIO_BLOCKED_MESSAGE))
          return
        }
        const next = this.queue.shift()
        if (!next) break
        try {
          this.schedule(next, context)
        } catch (cause) {
          this.fail(cause)
          return
        }
      }
    } finally {
      this.draining = false
      if (this.queue.length > 0 && !this.stopped && !this.failed && !this.finished) {
        void this.drain()
      } else {
        this.checkFinished()
      }
    }
  }

  private schedule(chunk: DecodedChunk, context: AudioContext): void {
    const now = context.currentTime
    let startAt: number
    if (this.timelineOffset === undefined) {
      startAt = now + START_LEAD_SECONDS
      this.timelineOffset = startAt - chunk.timestamp
    } else {
      const desired = chunk.timestamp + this.timelineOffset
      const earliest = now + MIN_SCHEDULE_LEAD_SECONDS
      const previousEnd = this.scheduledEndContextTime
      if (desired < earliest) {
        startAt = Math.max(previousEnd, earliest)
        this.timelineOffset = startAt - chunk.timestamp
      } else if (desired < previousEnd) {
        // Preserve gapless playback when the reported times round slightly back.
        startAt = previousEnd
      } else {
        startAt = desired
      }
    }

    const source = context.createBufferSource()
    source.buffer = chunk.buffer
    source.connect(context.destination)
    const segment: ScheduledSegment = {
      source,
      timelineStart: chunk.timestamp,
      duration: chunk.duration,
      contextStart: startAt,
      contextEnd: startAt + chunk.duration,
    }
    this.segments.push(segment)
    this.liveSources.add(source)
    this.scheduledEndContextTime = segment.contextEnd
    source.onended = () => {
      this.handleSourceEnded(source)
    }
    source.start(startAt)
  }

  private handleSourceEnded(source: AudioBufferSourceNode): void {
    if (!this.liveSources.delete(source)) return
    try {
      source.disconnect()
    } catch {
      // Already disconnected.
    }
    this.checkFinished()
  }

  /** Called when the hub's stream ended; completion waits for client audio. */
  finishInput(): void {
    if (this.stopped || this.failed || this.finished) return
    this.inputEnded = true
    this.checkFinished()
  }

  private checkFinished(): void {
    if (
      this.finished ||
      this.failed ||
      this.stopped ||
      !this.inputEnded ||
      this.draining ||
      this.queue.length > 0 ||
      this.liveSources.size > 0
    ) {
      return
    }
    this.finished = true
    this.cleanupSegments()
    this.options.onFinished?.()
  }

  /** Actual heard position on the utterance's cumulative timeline, in seconds. */
  position(): number {
    const context = this.context
    if (!context) return 0
    const now = context.currentTime
    let previousEnd = 0
    for (const segment of this.segments) {
      if (now < segment.contextStart) return previousEnd
      if (now <= segment.contextEnd) {
        return (
          segment.timelineStart +
          Math.min(segment.duration, Math.max(0, now - segment.contextStart))
        )
      }
      previousEnd = segment.timelineStart + segment.duration
    }
    return previousEnd
  }

  private abortSources(): void {
    for (const source of [...this.liveSources]) {
      source.onended = null
      this.liveSources.delete(source)
      try {
        source.stop(0)
      } catch {
        // The source may not have started or already ended.
      }
      try {
        source.disconnect()
      } catch {
        // Already disconnected.
      }
    }
    this.cleanupSegments()
  }

  private cleanupSegments(): void {
    for (const segment of this.segments) {
      try {
        segment.source.disconnect()
      } catch {
        // Already disconnected.
      }
    }
    this.segments.length = 0
  }

  private fail(cause: unknown): void {
    if (this.stopped || this.failed || this.finished) return
    this.failed = true
    this.queue.length = 0
    this.resumeCleanup?.()
    this.resumeCleanup = undefined
    this.resumeResult = undefined
    this.abortSources()
    this.options.onError?.(toVoiceOutputError(cause))
  }

  /** Stop immediately: abort sources, drop queued audio, and ignore late events. */
  stop(): void {
    if (this.stopped) return
    this.stopped = true
    this.resumeCleanup?.()
    this.resumeCleanup = undefined
    this.resumeResult = undefined
    this.queue.length = 0
    this.abortSources()
  }
}

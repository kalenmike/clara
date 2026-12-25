import type {
  VoiceBackendInfo,
  VoiceCapabilities,
  VoiceSpeechOutput,
  VoiceSpeechWord,
} from '@clara/api-contract'

export type SpeechBackendInfo = VoiceBackendInfo
export type SpeechCapabilities = VoiceCapabilities

export type SpeechErrorCode =
  'unsupported' | 'unavailable' | 'service' | 'network' | 'busy' | 'unknown'

/** Why voice output could not start or continue, in words the user can act on. */
const SPEECH_ERROR_MESSAGES: Record<SpeechErrorCode, string> = {
  unsupported: 'Voice output is not available in this browser.',
  unavailable:
    'The speech service on the hub is not running. Start the speech service on the hub and try again.',
  service: 'The speech service on the hub is not ready. Try again in a moment.',
  network:
    'Could not reach the speech service through the hub. Check your connection and try again.',
  busy: 'The speech service on the hub is busy. Stop the current speech and try again.',
  unknown: 'Voice output could not start.',
}

export class VoiceOutputError extends Error {
  readonly code: SpeechErrorCode

  constructor(code: SpeechErrorCode, message: string = SPEECH_ERROR_MESSAGES[code]) {
    super(message)
    this.name = 'VoiceOutputError'
    this.code = code
  }
}

/** Hub voice error codes and legacy shell codes mapped to user-facing failures. */
const ERROR_CODE_MAP: Record<string, SpeechErrorCode> = {
  unsupported: 'unsupported',
  voice_unsupported_output: 'unsupported',
  'not-installed': 'unsupported',
  unavailable: 'unavailable',
  voice_unavailable: 'unavailable',
  voice_not_configured: 'unavailable',
  'not-running': 'unavailable',
  service: 'service',
  voice_not_ready: 'service',
  voice_unauthorized: 'service',
  voice_unsupported_voice: 'service',
  voice_invalid_speed: 'service',
  'synthesis-failed': 'service',
  'invalid-event': 'service',
  'invalid-audio-frame': 'service',
  'not-ready': 'service',
  network: 'network',
  'connection-lost': 'network',
  busy: 'busy',
  unknown: 'unknown',
}

function speechErrorMessage(code: SpeechErrorCode): string {
  return SPEECH_ERROR_MESSAGES[code]
}

export function toVoiceOutputError(cause: unknown): VoiceOutputError {
  if (cause instanceof VoiceOutputError) return cause
  if (cause && typeof cause === 'object') {
    const { code, message } = cause as Record<string, unknown>
    const mapped = typeof code === 'string' ? ERROR_CODE_MAP[code] : undefined
    if (mapped) {
      return new VoiceOutputError(
        mapped,
        typeof message === 'string' && message.trim() ? message : speechErrorMessage(mapped)
      )
    }
  }
  if (cause instanceof TypeError || (cause instanceof Error && cause.name === 'TypeError')) {
    return new VoiceOutputError('network')
  }
  if (cause instanceof Error && cause.message) {
    return new VoiceOutputError('unknown', cause.message)
  }
  return new VoiceOutputError('unknown')
}

export type SpeechWord = VoiceSpeechWord

type SpeechSegment = {
  index: number
  text: string
  start: number
  duration: number
  sourceStart: number
  sourceEnd: number
  words: SpeechWord[]
}

export type SpeechAudioChunk = {
  seq: number
  /** Start position in seconds on the utterance's cumulative audio timeline. */
  timestamp: number
  encoding: string
  sampleRate: number
  channels: number
  /** Base64-encoded little-endian PCM samples. */
  data: string
}

export type SpeechSessionEvent =
  | {
      type: 'started'
      output: VoiceSpeechOutput
      sampleRate: number
      format?: string
      channels?: number
    }
  | ({ type: 'segment' } & SpeechSegment)
  | ({ type: 'audio' } & SpeechAudioChunk)
  | { type: 'ended' }
  | { type: 'cancelled' }
  | { type: 'error'; error: VoiceOutputError }

export type SpeechStartOptions = {
  utteranceId: string
  voice: string
  speed: number
  output: VoiceSpeechOutput
  onEvent: (event: SpeechSessionEvent) => void
}

export type SpeechSession = {
  append: (text: string) => Promise<void>
  end: () => Promise<void>
  stop: () => Promise<void>
}

/** One way to turn text into speech. The settings and controls know only this. */
export type SpeechOutputProvider = {
  id: string
  supported: () => boolean
  /** Prove the hub's speech service is reachable and describe what it offers. */
  check: () => Promise<SpeechCapabilities>
  start: (options: SpeechStartOptions) => SpeechSession
}

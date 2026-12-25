export type SpeechBackendInfo = {
  id: string
  name: string
  description: string
}

export type SpeechVoice = {
  id: string
  name: string
  language?: string
  gender?: string
}

type SpeechSpeedRange = {
  min: number
  max: number
  default: number
}

export type SpeechCapabilities = {
  voices: SpeechVoice[]
  defaultVoice: string
  speed: SpeechSpeedRange
  sampleRate: number
  outputs: string[]
}

export type SpeechErrorCode =
  'unsupported' | 'unavailable' | 'service' | 'network' | 'busy' | 'unknown'

/** Why voice output could not start or continue, in words the user can act on. */
const SPEECH_ERROR_MESSAGES: Record<SpeechErrorCode, string> = {
  unsupported: 'Voice output is not available on this device.',
  unavailable: 'The speech service is not running. Start it and try again.',
  service: 'The speech service is not ready. Try again in a moment.',
  network: 'The speech service could not be reached.',
  busy: 'The speech service is busy. Stop the current speech and try again.',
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

const ERROR_CODE_MAP: Record<string, SpeechErrorCode> = {
  unsupported: 'unsupported',
  'not-installed': 'unsupported',
  unavailable: 'unavailable',
  'not-running': 'unavailable',
  service: 'service',
  'not-ready': 'service',
  network: 'network',
  busy: 'busy',
  unknown: 'unknown',
}

export function speechErrorMessage(code: SpeechErrorCode): string {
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
        typeof message === 'string' && message.trim() ? message : SPEECH_ERROR_MESSAGES[mapped]
      )
    }
  }
  if (cause instanceof Error && cause.message) {
    return new VoiceOutputError('unknown', cause.message)
  }
  return new VoiceOutputError('unknown')
}

export type SpeechWord = {
  text: string
  start: number
  end: number
  startOffset: number
  endOffset: number
}

export type SpeechSegment = {
  index: number
  text: string
  start: number
  duration: number
  sourceStart: number
  sourceEnd: number
  words: SpeechWord[]
}

export type SpeechSessionEvent =
  | { type: 'started'; output: string; sampleRate: number; format?: string }
  | ({ type: 'segment' } & SpeechSegment)
  | { type: 'ended' }
  | { type: 'cancelled' }
  | { type: 'error'; error: VoiceOutputError }

export type SpeechStartOptions = {
  utteranceId: string
  voice: string
  speed: number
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
  /** Prove the backend is reachable and describe what it offers. */
  check: () => Promise<SpeechCapabilities>
  start: (options: SpeechStartOptions) => SpeechSession
}

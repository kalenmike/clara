export type VoiceErrorCode =
  'unsupported' | 'insecure' | 'permission' | 'no-microphone' | 'service' | 'network' | 'unknown'

/** Why voice input could not start or continue, in words the user can act on. */
const VOICE_ERROR_MESSAGES: Record<VoiceErrorCode, string> = {
  unsupported: 'This browser has no speech recognition.',
  insecure: 'Voice input needs a secure page (HTTPS or localhost).',
  permission: 'Microphone access is blocked. Allow it in the site or system settings.',
  'no-microphone': 'The microphone was not found or is in use by another app.',
  service: "Speech recognition was refused here. Your keyboard's own microphone may still work.",
  network: 'The speech service could not be reached.',
  unknown: 'Speech recognition did not start.',
}

export class VoiceError extends Error {
  readonly code: VoiceErrorCode

  constructor(code: VoiceErrorCode, message: string = VOICE_ERROR_MESSAGES[code]) {
    super(message)
    this.name = 'VoiceError'
    this.code = code
  }
}

export type VoiceMicrophone = { id: string; label: string }

export type VoiceMicrophones = {
  items: VoiceMicrophone[]
  /** Set only by a provider that keeps the choice itself; null is its default. */
  selected?: VoiceMicrophone | null
}

/** What the settings card says about a provider before it is turned on. */
export type VoiceProviderInfo = {
  id: string
  name: string
  installed: boolean
  /** Where the audio goes. */
  privacy: string
  microphoneNote?: string
}

type VoiceResult = {
  /** Everything heard, including words heard before an error. */
  text: string
  error?: VoiceError
}

export type VoiceStartOptions = {
  /** The chosen microphone, or undefined for the system default. */
  microphone?: string
  onListening: () => void
  /** Called once, after `stop` or when the provider ends by itself. */
  onDone: (result: VoiceResult) => void
}

export type VoiceSession = {
  /** Finish listening; the text arrives through `onDone`. */
  stop: () => void
  /** End now without calling `onDone`, returning what was heard so far. */
  cancel: () => string
}

export type VoiceCheck = {
  /** Whether this provider can record from a chosen microphone. */
  microphoneChoice: boolean
}

/** One way to turn speech into text. The button and settings know only this. */
export type VoiceProvider = {
  id: string
  /** A cheap test that decides whether the button can be shown at all. */
  supported: () => boolean
  /** Prove that recognition works here. Rejects with a `VoiceError`. */
  check: () => Promise<VoiceCheck>
  microphones: () => Promise<VoiceMicrophones>
  /** Present when the provider, not Clara, keeps the microphone choice. */
  selectMicrophone?: (microphone: VoiceMicrophone | null) => Promise<void>
  start: (options: VoiceStartOptions) => VoiceSession
}

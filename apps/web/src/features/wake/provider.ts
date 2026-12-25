export type WakeErrorCode =
  'unsupported' | 'unavailable' | 'service' | 'busy' | 'network' | 'unknown'

const WAKE_ERROR_MESSAGES: Record<WakeErrorCode, string> = {
  unsupported: 'Wake word is not supported on this device.',
  unavailable: 'Wake word is unavailable. Check that Blab is running and try again.',
  service: 'Blab is not ready for wake word. Try again in a moment.',
  busy: 'Blab is busy with other audio. Stop it and try again.',
  network: 'The wake service could not be reached.',
  unknown: 'Wake word could not start.',
}

const DESKTOP_ERROR_CODES: Record<string, WakeErrorCode> = {
  'not-installed': 'unsupported',
  'not-running': 'unavailable',
  'not-ready': 'service',
  network: 'network',
  busy: 'busy',
  unsupported: 'unsupported',
  unavailable: 'unavailable',
  service: 'service',
  unknown: 'unknown',
}

const FRIENDLY_MESSAGES: Record<string, string> = {
  'not-installed': 'is not installed. Install it and try again.',
  'not-running': 'is not running. Start it and try again.',
  'not-ready': 'is not ready yet. Try again in a moment.',
}

function backendName(backend: string): string {
  if (!backend) return 'Blab'
  return `${backend.charAt(0).toUpperCase()}${backend.slice(1)}`
}

export class WakeError extends Error {
  readonly code: WakeErrorCode

  constructor(code: WakeErrorCode, message: string = WAKE_ERROR_MESSAGES[code]) {
    super(message)
    this.name = 'WakeError'
    this.code = code
  }
}

/** Normalize a shell rejection `{ code, message }` or any thrown value. */
export function toWakeError(cause: unknown, backend = ''): WakeError {
  if (cause instanceof WakeError) return cause
  const name = backendName(backend)
  if (cause && typeof cause === 'object') {
    const { code, message } = cause as Record<string, unknown>
    const key = typeof code === 'string' ? code : ''
    const mapped = DESKTOP_ERROR_CODES[key] ?? 'unknown'
    const friendly = FRIENDLY_MESSAGES[key]
    const fallback = friendly ? `${name} ${friendly}` : WAKE_ERROR_MESSAGES[mapped]
    return new WakeError(mapped, typeof message === 'string' && message.trim() ? message : fallback)
  }
  if (cause instanceof Error && cause.message) {
    return new WakeError('unknown', cause.message)
  }
  return new WakeError('unknown')
}

export type WakeModel = { id: string; name: string }

/** Selectable wake threshold range and its default. */
export type WakeThreshold = {
  min: number
  max: number
  default: number
}

/** Capabilities and readiness reported by the wake check. */
export type WakeCapabilities = {
  backend: string
  reachable: boolean
  available: boolean
  requiredModel: boolean
  voiceInputReady: boolean
  models: WakeModel[]
  default: string | null
  threshold: WakeThreshold
  /** Human-readable explanation from Blab when wake is not ready. */
  reason?: string
}

type WakeSilenceReason = 'silence' | 'no-speech' | 'max'

export type WakeEvent =
  | { type: 'listening' }
  | { type: 'paused' }
  | { type: 'resumed' }
  | { type: 'monitoring'; model: string; silenceMs: number }
  | { type: 'speech' }
  | { type: 'silence'; reason: WakeSilenceReason; durationMs?: number }
  | { type: 'wake'; model: string; score: number; timestamp: number }
  | { type: 'error'; code: string; message: string }

/** The desktop shell's wake backend. Components never call it directly. */
export type WakeBackend = {
  supported: () => boolean
  check: (backend: string) => Promise<WakeCapabilities>
  start: (backend: string, model: string, threshold?: number) => Promise<void>
  monitor: (backend: string, silenceMs?: number) => Promise<void>
  pause: (backend: string) => Promise<void>
  resume: (backend: string) => Promise<void>
  stop: (backend: string) => Promise<void>
  listen: (handler: (event: WakeEvent) => void) => Promise<() => void>
}

export function validateWakeCapabilities(
  capabilities: WakeCapabilities,
  options: { voiceReady?: boolean; checkVoiceInput?: boolean } = {}
): WakeError | undefined {
  if (!capabilities.reachable) {
    return new WakeError('unavailable', 'Blab is not reachable. Start Blab and try again.')
  }
  if (!capabilities.available) {
    return new WakeError(
      'unavailable',
      capabilities.reason ?? 'Wake word is not available in Blab.'
    )
  }
  if (!capabilities.requiredModel) {
    return new WakeError(
      'service',
      capabilities.reason ?? 'Blab is missing the required wake word model.'
    )
  }
  if (
    options.checkVoiceInput !== false &&
    (options.voiceReady === false || !capabilities.voiceInputReady)
  ) {
    return new WakeError(
      'service',
      capabilities.reason ?? 'Voice input is not ready. Enable voice input above and try again.'
    )
  }
  if (capabilities.models.length === 0) {
    return new WakeError('service', capabilities.reason ?? 'Blab offers no wake word models.')
  }
  return undefined
}

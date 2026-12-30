import { IDLE_PRESS, pressGesture, type PressEvent, type PressState } from './press-gesture'
import {
  VoiceError,
  type VoiceProvider,
  type VoiceSession,
  type VoiceStartOptions,
} from './provider'

export type DictationPhase = 'idle' | 'starting' | 'listening' | 'finishing'

export type DictationInput =
  { type: 'press' } | { type: 'release' } | { type: 'interrupt' } | { type: 'toggle' }

type DictationOrigin = 'manual' | 'wake'

/** How a successful dictation session ended. */
type DictationFinish = 'natural' | 'manual' | 'silence'

type DictationStopReason = Exclude<DictationFinish, 'natural'>

export type DictationCompletion = {
  text: string
  origin: DictationOrigin
  finish: DictationFinish
  /** A manual session ended by releasing a held control, not by a tap. */
  release?: 'hold'
}

export type DictationHandlers = {
  onText: (text: string) => void
  onError: (error: VoiceError) => void
  /** The composer is closing mid-sentence; keep the words heard so far. */
  onAbandon: (text: string) => void
  /**
   * Called after the words are delivered. Returning a promise keeps the
   * session settling until follow-up work such as a send finishes, so wake
   * listening does not restart too early.
   */
  onFinished?: (completion: DictationCompletion) => void | Promise<void>
}

export type DictationOptions = {
  /** Whether voice input is enabled and supported on this device. */
  available: boolean
  provider?: VoiceProvider
  /** The chosen microphone, or undefined for the system default. */
  microphone?: string
  handlers: DictationHandlers
}

/** The part of one composer's dictation that another controller may drive. */
export type DictationController = {
  getPhase: () => DictationPhase
  isAvailable: () => boolean
  /** Use the same input path as the composer's microphone button. */
  input: (input: DictationInput, options?: { origin?: DictationOrigin }) => void
  /**
   * Finish listening and keep the words. Silence is only used when the wake
   * service ended the utterance; a plain stop always means the person did.
   */
  stop: (reason?: DictationStopReason) => void
}

export type DictationSession = {
  controller: DictationController
  update: (options: DictationOptions) => void
  subscribe: (listener: () => void) => () => void
  dispose: () => void
}

type PhaseListener = (phase: DictationPhase, previous: DictationPhase) => void

const phaseListeners = new Set<PhaseListener>()
let activeController: DictationController | null = null

/** Observe every dictation session, including one started by a wake word. */
export function subscribeDictationPhase(listener: PhaseListener): () => void {
  phaseListeners.add(listener)
  return () => {
    phaseListeners.delete(listener)
  }
}

function announcePhase(phase: DictationPhase, previous: DictationPhase): void {
  for (const listener of phaseListeners) {
    try {
      listener(phase, previous)
    } catch {
      // A listener bug must not break dictation.
    }
  }
}

/**
 * The composer currently mounted for the active Thread. Publishing it keeps
 * wake-word dictation on the exact microphone-button path.
 */
export function registerActiveDictation(controller: DictationController): () => void {
  activeController = controller
  return () => {
    if (activeController === controller) activeController = null
  }
}

export function getActiveDictationController(): DictationController | null {
  return activeController
}

export function createDictationSession(initial: DictationOptions): DictationSession {
  let options = initial
  let phase: DictationPhase = 'idle'
  let press: PressState = IDLE_PRESS
  let session: VoiceSession | null = null
  let origin: DictationOrigin = 'manual'
  let finish: DictationFinish = 'natural'
  let releasedHold = false
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) listener()
  }

  const setPhase = (next: DictationPhase) => {
    if (next === phase) return
    const previous = phase
    phase = next
    notify()
    announcePhase(next, previous)
  }

  const stop = (reason: DictationStopReason = 'manual', release?: 'hold') => {
    if (!session || phase === 'finishing') return
    finish = reason
    releasedHold = release === 'hold'
    setPhase('finishing')
    session.stop()
  }

  const start = (startOrigin: DictationOrigin) => {
    if (!options.available || !options.provider || phase === 'finishing') return
    origin = startOrigin
    finish = 'natural'
    releasedHold = false
    setPhase('starting')
    const provider = options.provider
    const microphone = options.microphone
    const startOptions: VoiceStartOptions = {
      ...(microphone ? { microphone } : {}),
      onListening: () => {
        if (phase === 'starting') setPhase('listening')
      },
      onDone: ({ text, error }) => {
        session = null
        press = pressGesture(press, { type: 'ended' }).state
        if (error) {
          setPhase('idle')
          if (text) options.handlers.onText(text)
          options.handlers.onError(error)
          return
        }
        if (text) options.handlers.onText(text)
        let settled: Promise<void> | undefined
        try {
          const followUp = options.handlers.onFinished?.({
            text,
            origin,
            finish,
            ...(releasedHold ? { release: 'hold' as const } : {}),
          })
          if (followUp) settled = Promise.resolve(followUp)
        } catch {
          // A follow-up bug must not leave dictation stuck finishing.
        }
        if (settled) {
          setPhase('finishing')
          void settled.catch(() => {}).then(() => setPhase('idle'))
        } else {
          setPhase('idle')
        }
      },
    }
    try {
      session = provider.start(startOptions)
    } catch (cause) {
      session = null
      press = IDLE_PRESS
      setPhase('idle')
      const error = cause instanceof VoiceError ? cause : new VoiceError('unknown')
      options.handlers.onError(error)
    }
  }

  const input = (event: DictationInput, startOptions?: { origin?: DictationOrigin }) => {
    if (!options.available || !options.provider || phase === 'finishing') return
    const pressEvent: PressEvent =
      event.type === 'toggle'
        ? { type: event.type }
        : event.type === 'press'
          ? { type: event.type, at: performance.now() }
          : { type: event.type, at: performance.now(), listening: phase === 'listening' }
    const result = pressGesture(press, pressEvent)
    press = result.state
    if (result.action === 'start') start(startOptions?.origin ?? 'manual')
    else if (result.action === 'stop-hold') stop('manual', 'hold')
    else if (result.action === 'stop') stop()
    else if (result.action === 'cancel') {
      const current = session
      session = null
      current?.cancel()
      setPhase('idle')
    }
  }

  const controller: DictationController = {
    getPhase: () => phase,
    isAvailable: () =>
      options.available && options.provider !== undefined && options.provider.supported(),
    input,
    stop,
  }

  return {
    controller,
    update: (next) => {
      options = next
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose: () => {
      const current = session
      session = null
      press = IDLE_PRESS
      const text = current?.cancel() ?? ''
      if (phase !== 'idle') {
        const previous = phase
        phase = 'idle'
        announcePhase('idle', previous)
      }
      if (text) options.handlers.onAbandon(text)
    },
  }
}

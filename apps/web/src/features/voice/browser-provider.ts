import { isDesktop } from '@/lib/runtime'
import {
  VoiceError,
  type VoiceErrorCode,
  type VoiceCheck,
  type VoiceMicrophones,
  type VoiceProvider,
  type VoiceProviderInfo,
  type VoiceSession,
  type VoiceStartOptions,
} from './provider'

/** The part of the Web Speech API used here; TypeScript's DOM types omit it. */
type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  start: (track?: MediaStreamTrack) => void
  stop: () => void
  abort: () => void
}

type RecognitionConstructor = new () => Recognition

/** How long a stopped recognizer may take to deliver its last words. */
const FINISH_TIMEOUT_MS = 2_000
/** A refused service can report `start` first, so the check listens briefly. */
const CHECK_SETTLE_MS = 1_200
const CHECK_TIMEOUT_MS = 10_000

function recognitionConstructor(): RecognitionConstructor | undefined {
  if (typeof window === 'undefined') return undefined
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition
}

function createRecognition(): Recognition {
  const Constructor = recognitionConstructor()
  if (!Constructor) throw new VoiceError('unsupported')
  const recognition = new Constructor()
  recognition.lang = navigator.language || 'en-US'
  // Android repeats earlier words as new results in continuous mode. A session
  // restarts after each phrase anyway, so single phrases work there.
  recognition.continuous = !/Android/i.test(navigator.userAgent)
  recognition.interimResults = true
  return recognition
}

function recognitionError(error: string): VoiceError {
  const codes: Record<string, VoiceErrorCode> = {
    'not-allowed': 'permission',
    'service-not-allowed': 'service',
    'language-not-supported': 'service',
    'audio-capture': 'no-microphone',
    network: 'network',
  }
  return new VoiceError(codes[error] ?? 'unknown')
}

/** Silence and our own abort end a session normally. */
function isQuietError(error: string): boolean {
  return error === 'no-speech' || error === 'aborted'
}

function microphoneError(cause: unknown): VoiceError {
  if (cause instanceof VoiceError) return cause
  const name = cause instanceof Error ? cause.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return new VoiceError('permission')
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') {
    return new VoiceError('no-microphone')
  }
  return new VoiceError('unknown')
}

async function openMicrophone(id?: string): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new VoiceError('unsupported')
  return navigator.mediaDevices.getUserMedia({ audio: id ? { deviceId: { exact: id } } : true })
}

function closeMicrophone(stream: MediaStream | undefined): void {
  for (const track of stream?.getTracks() ?? []) track.stop()
}

function joinWords(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ')
}

function start(options: VoiceStartOptions): VoiceSession {
  const phrases: string[] = []
  // Rebuilt from the whole result list on every event, so a browser that
  // revises or repeats a result cannot duplicate words.
  let current = ''
  let ended = false
  let stopping = false
  let listening = false
  let error: VoiceError | undefined
  let recognition: Recognition | undefined
  let stream: MediaStream | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const heard = () => joinWords([...phrases, current])

  const release = () => {
    ended = true
    clearTimeout(timer)
    closeMicrophone(stream)
    if (!recognition) return
    recognition.onstart = null
    recognition.onend = null
    recognition.onerror = null
    recognition.onresult = null
  }

  const finish = () => {
    if (ended) return
    release()
    options.onDone({ text: heard(), ...(error ? { error } : {}) })
  }

  const fail = (cause: unknown) => {
    error = microphoneError(cause)
    finish()
  }

  const listen = () => {
    if (!recognition) return
    const track = stream?.getAudioTracks()[0]
    if (track) recognition.start(track)
    else recognition.start()
  }

  const open = () => {
    recognition = createRecognition()
    recognition.onstart = () => {
      if (listening) return
      listening = true
      options.onListening()
    }
    recognition.onresult = (event) => {
      current = joinWords(Array.from(event.results, (result) => result[0]?.transcript ?? ''))
    }
    recognition.onerror = (event) => {
      if (!isQuietError(event.error)) error = recognitionError(event.error)
    }
    recognition.onend = () => {
      const spoke = current.length > 0
      if (spoke) phrases.push(current)
      current = ''
      // Browsers end after a pause. Carry on after a phrase, but let silence
      // end the session so a forgotten microphone does not stay open.
      if (stopping || error || !spoke) {
        finish()
        return
      }
      try {
        listen()
      } catch {
        finish()
      }
    }
    listen()
  }

  if (options.microphone) {
    openMicrophone(options.microphone).then(
      (opened) => {
        if (ended) {
          closeMicrophone(opened)
          return
        }
        stream = opened
        try {
          open()
        } catch (cause) {
          fail(cause)
        }
      },
      (cause: unknown) => fail(cause)
    )
  } else {
    // Start inside the press so browsers that require a user gesture allow it.
    try {
      open()
    } catch (cause) {
      // Report after the caller has its session.
      queueMicrotask(() => fail(cause))
    }
  }

  return {
    stop: () => {
      if (ended || stopping) return
      stopping = true
      if (!recognition) {
        finish()
        return
      }
      const active = recognition
      timer = setTimeout(() => {
        finish()
        active.abort()
      }, FINISH_TIMEOUT_MS)
      active.stop()
    },
    cancel: () => {
      if (ended) return ''
      const text = heard()
      release()
      recognition?.abort()
      return text
    },
  }
}

/**
 * Start recognition with a value that is not an audio track. Browsers that can
 * record from a chosen microphone reject it; the rest ignore the argument and
 * start normally. There is no other way to detect the feature.
 */
function startDetectingChoice(recognition: Recognition): boolean {
  try {
    recognition.start({} as MediaStreamTrack)
    return false
  } catch (cause) {
    if (!(cause instanceof TypeError)) throw cause
    recognition.start()
    return true
  }
}

async function check(): Promise<VoiceCheck> {
  if (typeof window !== 'undefined' && !window.isSecureContext) throw new VoiceError('insecure')
  if (!recognitionConstructor()) throw new VoiceError('unsupported')

  try {
    closeMicrophone(await openMicrophone())
  } catch (cause) {
    throw microphoneError(cause)
  }

  const recognition = createRecognition()
  return new Promise<VoiceCheck>((resolve, reject) => {
    let microphoneChoice = false
    let started = false
    let settle: ReturnType<typeof setTimeout> | undefined

    const close = () => {
      clearTimeout(settle)
      clearTimeout(timeout)
      recognition.onstart = null
      recognition.onend = null
      recognition.onerror = null
      recognition.abort()
    }
    const pass = () => {
      close()
      resolve({ microphoneChoice })
    }
    const refuse = (error: VoiceError) => {
      close()
      reject(error)
    }
    const timeout = setTimeout(() => refuse(new VoiceError('unknown')), CHECK_TIMEOUT_MS)

    recognition.onstart = () => {
      started = true
      settle = setTimeout(pass, CHECK_SETTLE_MS)
    }
    recognition.onerror = (event) => {
      if (event.error === 'no-speech') pass()
      else refuse(recognitionError(event.error))
    }
    recognition.onend = () => {
      if (started) pass()
      else refuse(new VoiceError('unknown'))
    }

    try {
      microphoneChoice = startDetectingChoice(recognition)
    } catch {
      refuse(new VoiceError('unknown'))
    }
  })
}

async function microphones(): Promise<VoiceMicrophones> {
  const devices = (await navigator.mediaDevices?.enumerateDevices?.()) ?? []
  const items = devices
    .filter(
      (device) =>
        device.kind === 'audioinput' &&
        // Chromium also lists aliases for the system's own choices.
        !['', 'default', 'communications'].includes(device.deviceId)
    )
    .map((device, index) => ({
      id: device.deviceId,
      label: device.label || `Microphone ${index + 1}`,
    }))
  return { items }
}

/** The company whose speech service this browser uses, when it is known. */
export function speechServiceOwner(userAgent: string, touchPoints = 0): string | undefined {
  // Every iOS browser uses WebKit, and iPadOS identifies itself as a Mac.
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'Apple'
  if (/Macintosh/.test(userAgent) && touchPoints > 1) return 'Apple'
  if (/Edg(A|iOS)?\//.test(userAgent)) return 'Microsoft'
  if (/OPR\/|SamsungBrowser\/|Vivaldi\//.test(userAgent)) return undefined
  if (/Chrome\//.test(userAgent)) return 'Google'
  if (/Safari\//.test(userAgent)) return 'Apple'
  return undefined
}

function privacy(): string {
  const owner = speechServiceOwner(navigator.userAgent, navigator.maxTouchPoints)
  return owner
    ? `Your browser may send what you say to ${owner} to turn it into text.`
    : "Your browser may send what you say to its maker's speech service to turn it into text."
}

export function browserProviderInfo(): VoiceProviderInfo {
  return { id: 'browser', name: 'Browser', installed: true, privacy: privacy() }
}

export const browserProvider: VoiceProvider = {
  id: 'browser',
  supported: () =>
    !isDesktop && typeof window !== 'undefined' && window.isSecureContext
      ? recognitionConstructor() !== undefined
      : false,
  check,
  microphones,
  start,
}

import { isDesktop } from '@/lib/runtime'
import {
  VoiceOutputError,
  speechErrorMessage,
  type SpeechBackendInfo,
  type SpeechCapabilities,
  type SpeechErrorCode,
  type SpeechOutputProvider,
  type SpeechSegment,
  type SpeechSession,
  type SpeechSessionEvent,
  type SpeechStartOptions,
  type SpeechVoice,
  type SpeechWord,
} from './provider'

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>
type Unlisten = () => void | Promise<void>
type Listen = (
  event: string,
  handler: (event: { payload: unknown }) => void
) => Promise<Unlisten> | Unlisten

type TauriGlobal = {
  core?: { invoke?: Invoke }
  event?: { listen?: Listen }
}

function tauri(): TauriGlobal | undefined {
  if (!isDesktop || typeof window === 'undefined') return undefined
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__
}

function invokeBridge(): Invoke | undefined {
  return tauri()?.core?.invoke
}

function backendName(backendId: string): string {
  if (!backendId) return 'The speech service'
  return `${backendId.charAt(0).toUpperCase()}${backendId.slice(1)}`
}

const DESKTOP_ERROR_CODES: Record<string, SpeechErrorCode> = {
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

const FRIENDLY_MESSAGES: Record<string, (name: string) => string> = {
  'not-installed': (name) => `${name} is not installed. Install ${name} and try again.`,
  'not-running': (name) => `${name} is not running. Start ${name} and try again.`,
  'not-ready': (name) => `${name} is not ready yet. Try again in a moment.`,
  busy: (name) => `${name} is busy with other speech. Stop it and try again.`,
}

/** The shell rejects with a code and a message that names the backend. */
export function desktopSpeechError(cause: unknown, backendId = ''): VoiceOutputError {
  if (cause instanceof VoiceOutputError) return cause
  const name = backendName(backendId)
  if (cause && typeof cause === 'object') {
    const { code, message } = cause as Record<string, unknown>
    const key = typeof code === 'string' ? code : ''
    const mapped = DESKTOP_ERROR_CODES[key] ?? 'unknown'
    const fallback = FRIENDLY_MESSAGES[key]?.(name) ?? speechErrorMessage(mapped)
    return new VoiceOutputError(
      mapped,
      typeof message === 'string' && message.trim() ? message : fallback
    )
  }
  if (cause instanceof Error && cause.message) {
    return new VoiceOutputError('unknown', cause.message)
  }
  return new VoiceOutputError('unknown')
}

async function call<T>(
  command: string,
  args: Record<string, unknown> | undefined,
  backendId = ''
): Promise<T> {
  const invoke = invokeBridge()
  if (!invoke) throw new VoiceOutputError('unsupported')
  try {
    return await invoke<T>(command, args)
  } catch (cause) {
    throw desktopSpeechError(cause, backendId)
  }
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function parseVoices(raw: unknown): SpeechVoice[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item): SpeechVoice[] => {
    if (!item || typeof item !== 'object') return []
    const record = item as Record<string, unknown>
    if (typeof record.id !== 'string' || !record.id) return []
    const name = typeof record.name === 'string' && record.name.trim() ? record.name : record.id
    const language = optionalString(record.language)
    const gender = optionalString(record.gender)
    return [
      {
        id: record.id,
        name,
        ...(language ? { language } : {}),
        ...(gender ? { gender } : {}),
      },
    ]
  })
}

function normalizeCapabilities(raw: unknown): SpeechCapabilities {
  if (!raw || typeof raw !== 'object') {
    throw new VoiceOutputError('unknown', 'The speech service returned an invalid response.')
  }
  const record = raw as Record<string, unknown>
  const voices = parseVoices(record.voices)
  const speedRecord =
    record.speed && typeof record.speed === 'object'
      ? (record.speed as Record<string, unknown>)
      : {}
  const firstSpeed = finiteNumber(speedRecord.min, 0.5)
  const secondSpeed = finiteNumber(speedRecord.max, 2)
  const min = Math.max(0, Math.min(firstSpeed, secondSpeed))
  const max = Math.max(min, Math.max(firstSpeed, secondSpeed))
  const defaultSpeed = Math.min(max, Math.max(min, finiteNumber(speedRecord.default, 1)))
  const requestedDefault = optionalString(record.defaultVoice) ?? ''
  const defaultVoice = voices.some((voice) => voice.id === requestedDefault)
    ? requestedDefault
    : (voices[0]?.id ?? requestedDefault)
  const outputs = Array.isArray(record.outputs)
    ? record.outputs.filter((output): output is string => typeof output === 'string')
    : []
  return {
    voices,
    defaultVoice,
    speed: { min, max, default: defaultSpeed },
    sampleRate: Math.max(0, finiteNumber(record.sampleRate, 0)),
    outputs,
  }
}

function parseBackends(raw: unknown): SpeechBackendInfo[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item): SpeechBackendInfo[] => {
    if (!item || typeof item !== 'object') return []
    const record = item as Record<string, unknown>
    if (typeof record.id !== 'string' || !record.id) return []
    return [
      {
        id: record.id,
        name: typeof record.name === 'string' && record.name.trim() ? record.name : record.id,
        description: typeof record.description === 'string' ? record.description : '',
      },
    ]
  })
}

/** The speech backends this build of the shell supports on this system. */
export async function desktopSpeechBackends(): Promise<SpeechBackendInfo[]> {
  if (!isDesktop) throw new VoiceOutputError('unsupported')
  const raw = await call<unknown>('speech_backends', undefined, '')
  return parseBackends(raw)
}

function parseWords(raw: unknown): SpeechWord[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item): SpeechWord[] => {
    if (!item || typeof item !== 'object') return []
    const record = item as Record<string, unknown>
    if (typeof record.text !== 'string') return []
    return [
      {
        text: record.text,
        start: finiteNumber(record.start, 0),
        end: finiteNumber(record.end, 0),
        startOffset: finiteNumber(record.startOffset, 0),
        endOffset: finiteNumber(record.endOffset, 0),
      },
    ]
  })
}

function parseSegment(record: Record<string, unknown>): SpeechSegment {
  return {
    index: finiteNumber(record.index, 0),
    text: typeof record.text === 'string' ? record.text : '',
    start: finiteNumber(record.start, 0),
    duration: finiteNumber(record.duration, 0),
    sourceStart: finiteNumber(record.sourceStart, 0),
    sourceEnd: finiteNumber(record.sourceEnd, 0),
    words: parseWords(record.words),
  }
}

function parseSpeechEvent(
  raw: Record<string, unknown>,
  backendId: string
): SpeechSessionEvent | undefined {
  switch (raw.type) {
    case 'started': {
      const format = optionalString(raw.format)
      return {
        type: 'started',
        output: typeof raw.output === 'string' ? raw.output : '',
        sampleRate: Math.max(0, finiteNumber(raw.sampleRate, 0)),
        ...(format ? { format } : {}),
      }
    }
    case 'segment':
      return { type: 'segment', ...parseSegment(raw) }
    case 'ended':
      return { type: 'ended' }
    case 'cancelled':
      return { type: 'cancelled' }
    case 'error': {
      const message = typeof raw.message === 'string' ? raw.message : undefined
      return {
        type: 'error',
        error: desktopSpeechError(
          { code: typeof raw.code === 'string' ? raw.code : undefined, message },
          backendId
        ),
      }
    }
    default:
      return undefined
  }
}

type HandlerEntry = {
  backendId: string
  handler: (event: SpeechSessionEvent) => void
}

const handlers = new Map<string, HandlerEntry>()
type ListenerState = { promise: Promise<void>; unlisten?: Unlisten }
let listenerState: ListenerState | undefined

function safeUnlisten(unlisten: Unlisten): void {
  try {
    void Promise.resolve(unlisten()).catch(() => {})
  } catch {
    // The listener is already gone.
  }
}

function releaseListenerIfIdle(): void {
  const state = listenerState
  if (!state || handlers.size > 0) return
  listenerState = undefined
  if (!state.unlisten) return
  const unlisten = state.unlisten
  state.unlisten = undefined
  safeUnlisten(unlisten)
}

function unregister(utteranceId: string, entry: HandlerEntry): void {
  if (handlers.get(utteranceId) !== entry) return
  handlers.delete(utteranceId)
  releaseListenerIfIdle()
}

function routeSpeechEvent(raw: unknown): void {
  const envelope =
    raw && typeof raw === 'object' && 'payload' in raw ? (raw as { payload: unknown }).payload : raw
  if (!envelope || typeof envelope !== 'object') return
  const record = envelope as Record<string, unknown>
  const utteranceId = optionalString(record.utteranceId)
  if (!utteranceId) return
  const entry = handlers.get(utteranceId)
  if (!entry) return
  const event = parseSpeechEvent(record, entry.backendId)
  if (!event) return
  try {
    entry.handler(event)
  } catch {
    // A listener bug must not break Tauri's event dispatch.
  }
}

function ensureSpeechListener(): Promise<void> {
  if (listenerState) return listenerState.promise
  const listen = tauri()?.event?.listen
  if (!listen) return Promise.reject(new VoiceOutputError('unsupported'))
  const state: ListenerState = { promise: Promise.resolve() }
  listenerState = state
  let pending: Promise<Unlisten> | Unlisten
  try {
    pending = listen('speech-event', (event) => routeSpeechEvent(event))
  } catch (cause) {
    if (listenerState === state) listenerState = undefined
    return Promise.reject(desktopSpeechError(cause))
  }
  const promise = Promise.resolve(pending).then(
    (unlisten) => {
      if (listenerState !== state) {
        if (typeof unlisten === 'function') safeUnlisten(unlisten)
        return
      }
      state.unlisten = typeof unlisten === 'function' ? unlisten : undefined
      releaseListenerIfIdle()
    },
    (cause: unknown) => {
      if (listenerState === state) listenerState = undefined
      throw desktopSpeechError(cause)
    }
  )
  state.promise = promise
  void promise.catch(() => {})
  return promise
}

function startSession(backendId: string, options: SpeechStartOptions): SpeechSession {
  const { utteranceId, onEvent } = options
  let closed = false
  let failure: VoiceOutputError | undefined
  let queue: Promise<unknown> = Promise.resolve()

  const entry: HandlerEntry = {
    backendId,
    handler: (event) => {
      if (closed) return
      if (event.type === 'ended' || event.type === 'cancelled' || event.type === 'error') {
        closed = true
        if (event.type === 'error') failure = event.error
        unregister(utteranceId, entry)
      }
      onEvent(event)
    },
  }
  handlers.set(utteranceId, entry)

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(async () => {
      if (failure) throw failure
      if (closed) return undefined as T
      try {
        return await task()
      } catch (cause) {
        const error = desktopSpeechError(cause, backendId)
        failure ??= error
        closed = true
        unregister(utteranceId, entry)
        throw error
      }
    })
    queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  const started = enqueue(async () => {
    await ensureSpeechListener()
    await call<void>(
      'speech_start',
      { utteranceId, backend: backendId, voice: options.voice, speed: options.speed },
      backendId
    )
  })
  void started.catch(() => {})

  return {
    append: (text) => enqueue(() => call<void>('speech_append', { utteranceId, text }, backendId)),
    end: () => enqueue(() => call<void>('speech_end', { utteranceId }, backendId)),
    stop: () => {
      const run = queue.then(async () => {
        if (failure) throw failure
        if (closed) return
        try {
          await call<void>('speech_stop', { utteranceId }, backendId)
        } finally {
          closed = true
          unregister(utteranceId, entry)
        }
      })
      queue = run.then(
        () => undefined,
        () => undefined
      )
      return run
    },
  }
}

const providers = new Map<string, SpeechOutputProvider>()

/** Drive a speech backend through the desktop shell. */
export function desktopProvider(backendId: string): SpeechOutputProvider | undefined {
  if (!isDesktop) return undefined
  const existing = providers.get(backendId)
  if (existing) return existing
  const provider: SpeechOutputProvider = {
    id: backendId,
    supported: () => invokeBridge() !== undefined,
    check: async () => {
      const raw = await call<unknown>('speech_check', { backend: backendId }, backendId)
      return normalizeCapabilities(raw)
    },
    start: (options) => startSession(backendId, options),
  }
  providers.set(backendId, provider)
  return provider
}

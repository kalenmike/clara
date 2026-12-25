import type { VoiceSpeechOutput } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { hubSpeechProvider } from './hub-provider'
import {
  SpeechAudioPlayer,
  isSpeechAudioSupported,
  STREAM_AUDIO_UNSUPPORTED_MESSAGE,
} from './speech-player'
import {
  VoiceOutputError,
  toVoiceOutputError,
  type SpeechAudioChunk,
  type SpeechBackendInfo,
  type SpeechCapabilities,
  type SpeechOutputProvider,
  type SpeechSession,
  type SpeechSessionEvent,
} from './provider'
import { speechHighlight } from './speech-highlight'
import {
  readVoiceOutputSettings,
  type VoiceOutputSelection,
  type VoiceOutputSettings,
} from './voice-output-settings'

export const PREVIEW_PHRASE = "Hi, I'm Clara, your voice assistant is now active."

type ActiveSpeech = {
  utteranceId: string
  messageId?: string
  kind: 'message' | 'preview'
  status: 'starting' | 'speaking'
}

export type VoiceOutputSnapshot = {
  backends: SpeechBackendInfo[]
  backendsLoaded: boolean
  backendsLoading: boolean
  backendsError?: VoiceOutputError
  checking: boolean
  checkedBackend?: string
  capabilities?: SpeechCapabilities
  checkError?: VoiceOutputError
  active?: ActiveSpeech
}

const INITIAL_STATE: VoiceOutputSnapshot = {
  backends: [],
  backendsLoaded: false,
  backendsLoading: false,
  checking: false,
}

let state: VoiceOutputSnapshot = INITIAL_STATE
const listeners = new Set<() => void>()

export function subscribeVoiceOutput(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getVoiceOutputSnapshot(): VoiceOutputSnapshot {
  return state
}

function setState(next: VoiceOutputSnapshot): void {
  state = next
  for (const listener of listeners) listener()
}

function patchState(patch: Partial<VoiceOutputSnapshot>): void {
  setState({ ...state, ...patch })
}

function notConnectedError(): VoiceOutputError {
  return new VoiceOutputError(
    'unavailable',
    'Clara is not connected to a hub. Connect to a hub to use voice output.'
  )
}

let boundClient: ClaraClient | null = null
let boundGeneration: number | undefined
let backendsPromise: Promise<SpeechBackendInfo[]> | undefined
let checkSerial = 0
let inFlightCheck: { backendId: string; promise: Promise<SpeechCapabilities> } | undefined

function resetCheckState(): void {
  checkSerial += 1
  inFlightCheck = undefined
  backendsPromise = undefined
  stopCurrentSpeech()
  speechHighlight.reset()
  setState({ ...INITIAL_STATE, backends: [] })
}

/**
 * Point the controller at the active Clara connection. Disconnecting or a new
 * connection generation clears check results, backend metadata, and speech.
 */
export function bindVoiceOutputClient(
  client: ClaraClient | null,
  generation: number | undefined = 0
): void {
  if (boundClient === client && boundGeneration === generation) return
  boundClient = client
  boundGeneration = generation
  resetCheckState()
}

export async function loadVoiceOutputBackends(force = false): Promise<SpeechBackendInfo[]> {
  if (!force && state.backendsLoaded) return state.backends
  if (!force && backendsPromise) return backendsPromise
  const client = boundClient
  const provider = hubSpeechProvider(client)
  if (!provider || !client) {
    const error = notConnectedError()
    patchState({ backendsLoading: false, backendsError: error })
    throw error
  }
  patchState({ backendsLoading: true, backendsError: undefined })
  const promise = provider.check().then(
    (capabilities) => {
      const backends = [capabilities.backend]
      if (boundClient === client) {
        patchState({
          backends,
          backendsLoaded: true,
          backendsLoading: false,
          backendsError: undefined,
        })
      }
      return backends
    },
    (cause: unknown) => {
      const error = toVoiceOutputError(cause)
      if (boundClient === client) {
        patchState({ backendsLoading: false, backendsError: error })
      }
      throw error
    }
  )
  backendsPromise = promise
  try {
    return await promise
  } finally {
    if (backendsPromise === promise) backendsPromise = undefined
  }
}

export async function checkVoiceOutput(
  backendId: string = readVoiceOutputSettings().backend
): Promise<SpeechCapabilities> {
  const target = backendId || readVoiceOutputSettings().backend
  const serial = ++checkSerial
  patchState({
    checking: true,
    checkedBackend: target,
    capabilities: undefined,
    checkError: undefined,
  })
  const run = (async () => {
    const provider = hubSpeechProvider(boundClient)
    if (!provider) throw notConnectedError()
    const capabilities = await provider.check()
    if (capabilities.outputs.length === 0) {
      throw new VoiceOutputError(
        'unsupported',
        'The speech service on the hub offers no playback option Clara supports.'
      )
    }
    const backends = [capabilities.backend]
    if (serial === checkSerial) {
      patchState({
        checking: false,
        checkedBackend: target,
        capabilities,
        checkError: undefined,
        backends,
        backendsLoaded: true,
        backendsError: undefined,
      })
    }
    return capabilities
  })()
  inFlightCheck = { backendId: target, promise: run }
  try {
    return await run
  } catch (cause) {
    const error = toVoiceOutputError(cause)
    if (serial === checkSerial) {
      patchState({
        checking: false,
        checkedBackend: target,
        capabilities: undefined,
        checkError: error,
      })
    }
    throw error
  } finally {
    if (inFlightCheck?.promise === run) inFlightCheck = undefined
  }
}

export function ensureVoiceOutputChecked(
  backendId: string = readVoiceOutputSettings().backend
): Promise<SpeechCapabilities> {
  const target = backendId || readVoiceOutputSettings().backend
  if (state.checkedBackend === target) {
    if (state.checking && inFlightCheck?.backendId === target) return inFlightCheck.promise
    if (!state.checking && state.capabilities) return Promise.resolve(state.capabilities)
    if (!state.checking && state.checkError) return Promise.reject(state.checkError)
  }
  if (inFlightCheck?.backendId === target) return inFlightCheck.promise
  return checkVoiceOutput(target)
}

export type VoiceSelectionResolution = {
  voice: string
  speed: number
  /** The saved voice is missing or no longer offered, so the default is used. */
  voiceFallback: boolean
  /** The saved speed is missing or out of range, so it was adjusted. */
  speedAdjusted: boolean
  /** The saved speed was outside the supported range and clamped. */
  speedClamped: boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function resolveVoiceSelection(
  capabilities: SpeechCapabilities,
  saved?: VoiceOutputSelection
): VoiceSelectionResolution {
  const voiceIds = new Set(capabilities.voices.map((voice) => voice.id))
  const defaultVoice = capabilities.defaultVoice || capabilities.voices[0]?.id || ''
  const savedVoice = saved?.voice
  const validVoice = typeof savedVoice === 'string' && voiceIds.has(savedVoice)
  const voice = validVoice ? savedVoice : defaultVoice
  const voiceFallback = typeof savedVoice === 'string' && savedVoice.length > 0 && !validVoice

  const min = Math.min(capabilities.speed.min, capabilities.speed.max)
  const max = Math.max(capabilities.speed.min, capabilities.speed.max)
  const defaultSpeed = clamp(capabilities.speed.default, min, max)
  const savedSpeed = saved?.speed
  let speed = defaultSpeed
  let speedClamped = false
  let speedAdjusted = false
  if (typeof savedSpeed === 'number' && Number.isFinite(savedSpeed)) {
    if (savedSpeed < min) {
      speed = min
      speedAdjusted = true
      speedClamped = true
    } else if (savedSpeed > max) {
      speed = max
      speedAdjusted = true
      speedClamped = true
    } else {
      speed = savedSpeed
    }
  } else if (saved !== undefined) {
    speedAdjusted = true
  }

  return { voice, speed, voiceFallback, speedAdjusted, speedClamped }
}

export type VoicePlaybackResolution = {
  output: VoiceSpeechOutput
  /** The saved playback choice is no longer advertised, so another one is used. */
  outputFallback: boolean
}

export function resolveVoiceOutput(
  savedOutput: VoiceSpeechOutput,
  capabilities: SpeechCapabilities
): VoicePlaybackResolution {
  if (capabilities.outputs.includes(savedOutput) || capabilities.outputs.length === 0) {
    return { output: savedOutput, outputFallback: false }
  }
  const output = capabilities.outputs[0] ?? savedOutput
  return { output, outputFallback: output !== savedOutput }
}

/**
 * Why the selected playback option cannot run in this browser, if anything.
 * Device playback needs no Web Audio; streamed playback does.
 */
export function voiceOutputPlaybackError(
  savedOutput: VoiceSpeechOutput,
  capabilities: SpeechCapabilities
): VoiceOutputError | undefined {
  if (capabilities.outputs.length === 0) {
    return new VoiceOutputError(
      'unsupported',
      'The speech service on the hub offers no playback option Clara supports.'
    )
  }
  const { output } = resolveVoiceOutput(savedOutput, capabilities)
  if (output === 'stream' && !isSpeechAudioSupported()) {
    return new VoiceOutputError('unsupported', STREAM_AUDIO_UNSUPPORTED_MESSAGE)
  }
  return undefined
}

export function voiceOutputAvailable(
  settings: VoiceOutputSettings,
  snapshot: VoiceOutputSnapshot = state
): boolean {
  if (!settings.enabled || snapshot.checking || !snapshot.capabilities) return false
  return voiceOutputPlaybackError(settings.output, snapshot.capabilities) === undefined
}

let utteranceSerial = 0

function nextUtteranceId(): string {
  utteranceSerial += 1
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${utteranceSerial}`
  return `speech-${random}`
}

let currentUtteranceId: string | undefined
let currentSession: SpeechSession | undefined
let currentOnError: ((error: VoiceOutputError) => void) | undefined
let currentPlayer: SpeechAudioPlayer | undefined
let currentOutput: VoiceSpeechOutput = 'stream'

function forgetCurrent(utteranceId: string): SpeechAudioPlayer | undefined {
  if (currentUtteranceId !== utteranceId) return undefined
  const player = currentPlayer
  currentUtteranceId = undefined
  currentSession = undefined
  currentOnError = undefined
  currentPlayer = undefined
  speechHighlight.clear(utteranceId)
  if (state.active) patchState({ active: undefined })
  return player
}

function clearCurrent(utteranceId: string): boolean {
  const player = forgetCurrent(utteranceId)
  if (!player) return false
  try {
    player.stop()
  } catch {
    // Stopping is best effort; the speech is already forgotten.
  }
  return true
}

function failSpeech(utteranceId: string, cause: unknown): void {
  if (currentUtteranceId !== utteranceId) return
  const error = toVoiceOutputError(cause)
  const onError = currentOnError
  const session = currentSession
  clearCurrent(utteranceId)
  if (session) {
    try {
      void session.stop().catch(() => {})
    } catch {
      // Stopping is best effort; the speech is already cleared.
    }
  }
  if (currentUtteranceId !== utteranceId) onError?.(error)
}

function createStreamingPlayer(utteranceId: string): SpeechAudioPlayer {
  const player = new SpeechAudioPlayer({
    onFinished: () => {
      if (currentUtteranceId !== utteranceId) return
      clearCurrent(utteranceId)
    },
    onError: (error) => {
      failSpeech(utteranceId, error)
    },
  })
  try {
    player.prepare()
  } catch (cause) {
    player.stop()
    throw cause
  }
  return player
}

function handleSpeechEvent(utteranceId: string, event: SpeechSessionEvent): void {
  if (currentUtteranceId !== utteranceId) return
  switch (event.type) {
    case 'started': {
      if (state.active?.utteranceId === utteranceId && state.active.status !== 'speaking') {
        patchState({ active: { ...state.active, status: 'speaking' } })
      }
      return
    }
    case 'segment':
      if (state.active?.kind === 'message') {
        speechHighlight.segment(utteranceId, {
          start: event.start,
          duration: event.duration,
          words: event.words,
        })
      }
      return
    case 'audio': {
      if (currentOutput !== 'stream' || !currentPlayer) return
      const chunk: SpeechAudioChunk = {
        seq: event.seq,
        timestamp: event.timestamp,
        encoding: event.encoding,
        sampleRate: event.sampleRate,
        channels: event.channels,
        data: event.data,
      }
      try {
        currentPlayer.enqueue(chunk)
      } catch (cause) {
        failSpeech(utteranceId, cause)
      }
      return
    }
    case 'ended': {
      if (currentOutput === 'stream' && currentPlayer) {
        currentPlayer.finishInput()
        return
      }
      clearCurrent(utteranceId)
      return
    }
    case 'cancelled':
      clearCurrent(utteranceId)
      return
    case 'error':
      failSpeech(utteranceId, event.error)
      return
  }
}

function stopCurrentSpeech(): void {
  const session = currentSession
  const player = currentPlayer
  const utteranceId = currentUtteranceId
  if (utteranceId === undefined && !state.active) return
  currentUtteranceId = undefined
  currentSession = undefined
  currentOnError = undefined
  currentPlayer = undefined
  if (player) {
    try {
      player.stop()
    } catch {
      // Stopping is best effort; the current speech is already forgotten.
    }
  }
  speechHighlight.clear(utteranceId)
  if (state.active) patchState({ active: undefined })
  if (session) {
    try {
      void session.stop().catch(() => {})
    } catch {
      // Stopping is best effort; the current speech is already forgotten.
    }
  }
}

export function stopVoiceOutput(): void {
  stopCurrentSpeech()
}

export function stopAllVoiceOutput(): void {
  stopCurrentSpeech()
}

export type SpeakVoiceOutputOptions = {
  /** The message this speech belongs to, for play/stop controls. */
  messageId?: string
  kind?: 'message' | 'preview'
  onError?: (error: VoiceOutputError) => void
}

export function speakVoiceOutput(text: string, options: SpeakVoiceOutputOptions = {}): void {
  if (!text.trim()) return
  const settings = readVoiceOutputSettings()
  const capabilities = state.checking ? undefined : state.capabilities
  const provider: SpeechOutputProvider | undefined = hubSpeechProvider(boundClient)
  if (!capabilities || !provider || !provider.supported()) {
    options.onError?.(boundClient ? new VoiceOutputError('unavailable') : notConnectedError())
    return
  }
  const playbackError = voiceOutputPlaybackError(settings.output, capabilities)
  if (playbackError) {
    options.onError?.(playbackError)
    return
  }

  stopCurrentSpeech()

  const resolution = resolveVoiceSelection(capabilities, settings.selected[settings.backend])
  const output = resolveVoiceOutput(settings.output, capabilities).output
  const utteranceId = nextUtteranceId()
  const kind = options.kind ?? 'message'
  const active: ActiveSpeech = {
    utteranceId,
    ...(options.messageId ? { messageId: options.messageId } : {}),
    kind,
    status: 'starting',
  }
  currentUtteranceId = utteranceId
  currentOnError = options.onError
  currentOutput = output
  patchState({ active })

  let player: SpeechAudioPlayer | undefined
  if (output === 'stream') {
    try {
      player = createStreamingPlayer(utteranceId)
    } catch (cause) {
      failSpeech(utteranceId, cause)
      return
    }
    currentPlayer = player
  }

  if (kind === 'message' && options.messageId) {
    speechHighlight.begin({
      utteranceId,
      messageId: options.messageId,
      ...(player ? { clock: () => player.position() } : {}),
    })
  }

  let session: SpeechSession
  try {
    session = provider.start({
      utteranceId,
      voice: resolution.voice,
      speed: resolution.speed,
      output,
      onEvent: (event) => handleSpeechEvent(utteranceId, event),
    })
  } catch (cause) {
    failSpeech(utteranceId, cause)
    return
  }

  if (currentUtteranceId !== utteranceId) {
    try {
      void session.stop().catch(() => {})
    } catch {
      // The session already finished before it was returned.
    }
    return
  }
  currentSession = session

  let appendResult: Promise<void>
  try {
    appendResult = session.append(text)
  } catch (cause) {
    failSpeech(utteranceId, cause)
    return
  }
  void appendResult
    .then(() => {
      if (currentUtteranceId !== utteranceId) return
      return session.end()
    })
    .catch((cause: unknown) => {
      failSpeech(utteranceId, cause)
    })
}

export function resetVoiceOutputControllerForTests(): void {
  boundClient = null
  boundGeneration = undefined
  checkSerial = 0
  inFlightCheck = undefined
  backendsPromise = undefined
  utteranceSerial = 0
  currentUtteranceId = undefined
  currentSession = undefined
  currentOnError = undefined
  currentPlayer = undefined
  currentOutput = 'stream'
  speechHighlight.reset()
  setState({ ...INITIAL_STATE, backends: [] })
}

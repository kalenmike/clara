import type { ClientRequest, IncomingMessage } from 'node:http'
import { WebSocket, type RawData } from 'ws'
import {
  voiceCapabilitiesSchema,
  type VoiceCapabilities,
  type VoiceSpeechEvent,
  type VoiceSpeechRequest,
} from '@clara/api-contract'
import { blabSpeechWsUrl, resolveBlabEndpoint, type VoiceEndpoint } from './config.ts'
import { fetchVoiceCapabilities } from './capabilities.ts'
import { VoiceServiceError } from './errors.ts'
import {
  blabAppendFrame,
  blabEndFrame,
  blabStartFrame,
  blabStopFrame,
  decodeBlabAudioFrame,
  normalizeBlabEvent,
  VoiceProtocolError,
  type EventDefaults,
} from './protocol.ts'

const CONNECT_TIMEOUT_MS = 5_000
const SEND_TIMEOUT_MS = 5_000
const STOP_RESPONSE_TIMEOUT_MS = 1_000
const CLOSE_FALLBACK_MS = 500
const MAX_SOCKET_PAYLOAD = 16 * 1024 * 1024
const STREAM_HIGH_WATER_MARK = 8

export type VoiceServiceOptions = {
  env?: NodeJS.ProcessEnv
  fetch?: typeof globalThis.fetch
}

/**
 * Hub-owned voice output service. The client names an utterance, voice, speed,
 * and output; the hub resolves Blab's local address and token, validates its
 * capabilities, opens one Blab WebSocket session per request, and streams
 * normalized NDJSON events back over the encrypted transport.
 */
export class VoiceService {
  private readonly env: NodeJS.ProcessEnv
  private readonly fetchImpl: typeof globalThis.fetch
  private readonly active = new Map<string, VoiceSpeechSession>()

  constructor(options: VoiceServiceOptions = {}) {
    this.env = options.env ?? process.env
    this.fetchImpl = options.fetch ?? fetch
  }

  async capabilities(): Promise<VoiceCapabilities> {
    const endpoint = resolveBlabEndpoint(this.env)
    return voiceCapabilitiesSchema.parse(await fetchVoiceCapabilities(endpoint, this.fetchImpl))
  }

  async speech(request: VoiceSpeechRequest, signal?: AbortSignal): Promise<Response> {
    const endpoint = resolveBlabEndpoint(this.env)
    const capabilities = voiceCapabilitiesSchema.parse(
      await fetchVoiceCapabilities(endpoint, this.fetchImpl)
    )
    const output = request.output ?? 'device'
    if (!capabilities.outputs.includes(output)) {
      throw new VoiceServiceError(
        400,
        'voice_unsupported_output',
        capabilities.outputs.length
          ? `Blab does not offer ${output} output. Available outputs: ${capabilities.outputs.join(', ')}.`
          : `Blab does not offer ${output} output.`
      )
    }
    const voice = request.voice ?? capabilities.defaultVoice
    if (!capabilities.voices.some((entry) => entry.id === voice)) {
      throw new VoiceServiceError(
        400,
        'voice_unsupported_voice',
        `Blab does not offer the voice "${voice}".`
      )
    }
    const speed = request.speed ?? capabilities.speed.default
    if (
      !Number.isFinite(speed) ||
      speed < capabilities.speed.min ||
      speed > capabilities.speed.max
    ) {
      throw new VoiceServiceError(
        400,
        'voice_invalid_speed',
        `Speed must be between ${capabilities.speed.min} and ${capabilities.speed.max}.`
      )
    }

    const previous = this.active.get(request.utteranceId)
    if (previous) previous.abort()

    const socket = await openBlabSocket(endpoint, blabSpeechWsUrl(endpoint.url), signal)
    const defaults: EventDefaults = {
      output,
      sampleRate: capabilities.sampleRate,
      format: capabilities.audioFormat?.encoding ?? 'f32le',
      channels: capabilities.audioFormat?.channels ?? 1,
    }
    const session: VoiceSpeechSession = new VoiceSpeechSession({
      socket,
      utteranceId: request.utteranceId,
      output,
      defaults,
      signal,
      onDone: () => {
        if (this.active.get(request.utteranceId) === session) {
          this.active.delete(request.utteranceId)
        }
      },
    })
    this.active.set(request.utteranceId, session)
    session.start()
    try {
      await sendFrame(socket, blabStartFrame(request.utteranceId, voice, speed, output))
      await sendFrame(socket, blabAppendFrame(request.utteranceId, request.text))
      await sendFrame(socket, blabEndFrame(request.utteranceId))
    } catch {
      session.discard()
      if (this.active.get(request.utteranceId) === session) {
        this.active.delete(request.utteranceId)
      }
      throw new VoiceServiceError(
        503,
        'voice_not_ready',
        'Blab did not accept the speech request. Try again.'
      )
    }

    return new Response(session.stream, {
      status: 200,
      headers: {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'cache-control': 'no-store',
        'x-accel-buffering': 'no',
      },
    })
  }

  /** Ask the active Blab utterance for this id to stop. */
  stop(utteranceId: string): boolean {
    const session = this.active.get(utteranceId)
    if (!session) return false
    session.requestStop()
    return true
  }

  /** Close every active utterance, such as on hub shutdown. */
  close(): void {
    for (const session of [...this.active.values()]) session.abort()
    this.active.clear()
  }
}

function openBlabSocket(
  endpoint: VoiceEndpoint,
  wsUrl: string,
  signal?: AbortSignal
): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl, {
      headers: { authorization: `Bearer ${endpoint.token}` },
      handshakeTimeout: CONNECT_TIMEOUT_MS,
      maxPayload: MAX_SOCKET_PAYLOAD,
    })
    let settled = false
    const finish = (cause?: VoiceServiceError): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.off('open', onOpen)
      socket.off('error', onError)
      socket.off('unexpected-response', onUnexpected)
      socket.off('close', onClose)
      if (signal) signal.removeEventListener('abort', onAbort)
      if (cause) {
        socket.on('error', () => undefined)
        try {
          socket.terminate()
        } catch {
          // Already closed.
        }
        reject(cause)
      } else {
        resolve(socket)
      }
    }
    const onOpen = (): void => finish()
    const onAbort = (): void =>
      finish(
        new VoiceServiceError(
          503,
          'voice_unavailable',
          'The speech request was cancelled before Blab answered.'
        )
      )
    const onError = (): void =>
      finish(
        new VoiceServiceError(
          503,
          'voice_unavailable',
          'Blab is not running or refused the speech connection. Start Blab and try again.'
        )
      )
    const onUnexpected = (_request: ClientRequest, response: IncomingMessage): void => {
      const status = response.statusCode ?? 0
      response.resume()
      if (status === 401 || status === 403) {
        finish(
          new VoiceServiceError(
            502,
            'voice_unauthorized',
            'Blab refused the speech connection. Check its token configuration.'
          )
        )
        return
      }
      finish(
        new VoiceServiceError(
          503,
          'voice_not_ready',
          `Blab refused the speech connection with HTTP ${status}.`
        )
      )
    }
    const onClose = (): void =>
      finish(
        new VoiceServiceError(
          503,
          'voice_unavailable',
          'Blab closed the speech connection before speech started.'
        )
      )
    const timer = setTimeout(
      () =>
        finish(
          new VoiceServiceError(
            503,
            'voice_unavailable',
            'Blab did not answer the speech connection.'
          )
        ),
      CONNECT_TIMEOUT_MS
    )
    timer.unref?.()
    socket.once('open', onOpen)
    socket.once('error', onError)
    socket.once('unexpected-response', onUnexpected)
    socket.once('close', onClose)
    if (signal) {
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }
  })
}

function sendFrame(socket: WebSocket, payload: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (socket.readyState !== WebSocket.OPEN) {
      reject(new Error('speech socket is not open'))
      return
    }
    let settled = false
    const finish = (cause?: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.off('error', onError)
      if (cause) reject(cause)
      else resolve()
    }
    const onError = (cause: Error): void => finish(cause)
    const timer = setTimeout(
      () => finish(new Error('speech frame send timed out')),
      SEND_TIMEOUT_MS
    )
    timer.unref?.()
    socket.once('error', onError)
    socket.send(payload, (cause?: Error) => finish(cause))
  })
}

type SessionOptions = {
  socket: WebSocket
  utteranceId: string
  output: 'device' | 'stream'
  defaults: EventDefaults
  signal?: AbortSignal
  onDone: () => void
}

type IncomingFrame = { data: Buffer; binary: boolean }

class VoiceSpeechSession {
  readonly stream: ReadableStream<Uint8Array>
  private readonly socket: WebSocket
  private readonly utteranceId: string
  private readonly output: 'device' | 'stream'
  private readonly defaults: EventDefaults
  private readonly signal?: AbortSignal
  private readonly onDone: () => void
  private readonly encoder = new TextEncoder()
  private controller!: ReadableStreamDefaultController<Uint8Array>
  private wake: (() => void) | undefined
  private incoming: IncomingFrame[] = []
  private draining = false
  private started = false
  private finished = false
  private terminalizing = false
  private clientGone = false
  private streamClosed = false
  private socketClosed = false
  private stopRequested = false
  private stopTimer: NodeJS.Timeout | undefined
  private closeTimer: NodeJS.Timeout | undefined
  private readonly onAbort = (): void => this.abort()

  constructor(options: SessionOptions) {
    this.socket = options.socket
    this.utteranceId = options.utteranceId
    this.output = options.output
    this.defaults = options.defaults
    this.signal = options.signal
    this.onDone = options.onDone
    this.stream = new ReadableStream<Uint8Array>(
      {
        start: (controller) => {
          this.controller = controller
        },
        pull: () => this.notifyDemand(),
        cancel: () => this.abort(),
      },
      new CountQueuingStrategy({ highWaterMark: STREAM_HIGH_WATER_MARK })
    )
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.socket.on('message', this.onMessage)
    this.socket.on('close', this.onClose)
    this.socket.on('error', this.onError)
    if (this.signal) {
      if (this.signal.aborted) this.abort()
      else this.signal.addEventListener('abort', this.onAbort, { once: true })
    }
  }

  requestStop(): void {
    if (this.finished || this.clientGone || this.stopRequested) return
    this.stopRequested = true
    try {
      if (this.socket.readyState === WebSocket.OPEN) {
        this.socket.send(blabStopFrame(this.utteranceId))
      }
    } catch {
      // The close handler reports a terminated connection.
    }
    this.stopTimer = setTimeout(() => {
      void this.terminalError('connection-lost', 'Blab did not answer the stop request.')
    }, STOP_RESPONSE_TIMEOUT_MS)
    this.stopTimer.unref?.()
  }

  /** Client aborted or cancelled: tell Blab stop and close its socket promptly. */
  abort(): void {
    if (this.finished || this.clientGone) return
    this.clientGone = true
    this.finished = true
    this.cleanupAbort()
    this.onDone()
    this.closeStream()
    this.notifyDemand()
    this.stopAndClose()
  }

  /** Discard a session whose initial frames could not be sent. */
  discard(): void {
    if (this.finished) return
    this.clientGone = true
    this.finished = true
    this.cleanupAbort()
    this.onDone()
    this.closeStream()
    this.closeSocket()
  }

  private onMessage = (data: RawData, isBinary: boolean): void => {
    if (this.finished || this.clientGone) return
    this.incoming.push({ data: toBuffer(data), binary: isBinary })
    if (this.incoming.length >= 2 && !this.socket.isPaused) this.socket.pause()
    void this.drain()
  }

  private onError = (): void => {
    void this.terminalError('connection-lost', 'The connection to Blab was interrupted.')
  }

  private onClose = (): void => {
    if (this.finished || this.clientGone) return
    if (this.stopRequested) {
      void this.terminalEvent({ type: 'cancelled', utteranceId: this.utteranceId })
      return
    }
    void this.terminalError('connection-lost', 'Blab closed the connection before speech finished.')
  }

  private async drain(): Promise<void> {
    if (this.draining) return
    this.draining = true
    try {
      while (this.incoming.length > 0 && !this.finished && !this.clientGone) {
        const frame = this.incoming.shift()
        if (!frame) break
        if (this.incoming.length < 2 && this.socket.isPaused) this.socket.resume()
        await this.handleFrame(frame)
      }
    } finally {
      this.draining = false
      if (this.incoming.length > 0 && !this.finished && !this.clientGone) {
        void this.drain()
      }
    }
  }

  private async handleFrame(frame: IncomingFrame): Promise<void> {
    if (frame.binary) {
      if (this.output !== 'stream') return
      try {
        const event = decodeBlabAudioFrame(frame.data, this.utteranceId)
        await this.emit(event)
      } catch (cause) {
        await this.protocolFailure(cause)
      }
      return
    }
    let event: VoiceSpeechEvent | undefined
    try {
      event = normalizeBlabEvent(this.utteranceId, frame.data.toString('utf8'), this.defaults)
    } catch (cause) {
      await this.protocolFailure(cause)
      return
    }
    if (!event) return
    if (event.type === 'ended' || event.type === 'cancelled' || event.type === 'error') {
      this.terminalizing = true
      await this.emit(event)
      this.finish()
      return
    }
    await this.emit(event)
  }

  private async protocolFailure(cause: unknown): Promise<void> {
    if (cause instanceof VoiceProtocolError) {
      await this.terminalError(cause.code, cause.message)
      return
    }
    await this.terminalError('invalid-event', 'Blab sent an event Clara cannot read.')
  }

  private async terminalError(code: string, message: string): Promise<void> {
    await this.terminalEvent({ type: 'error', utteranceId: this.utteranceId, code, message })
  }

  private async terminalEvent(event: VoiceSpeechEvent): Promise<void> {
    if (this.finished || this.clientGone || this.terminalizing) return
    this.terminalizing = true
    await this.emit(event)
    this.finish()
  }

  private async emit(event: VoiceSpeechEvent): Promise<void> {
    if (this.clientGone || this.streamClosed) return
    let desired = this.controller.desiredSize
    while (!this.clientGone && !this.streamClosed && desired !== null && desired <= 0) {
      await new Promise<void>((resolve) => {
        this.wake = resolve
      })
      if (!this.clientGone && !this.streamClosed) desired = this.controller.desiredSize
    }
    if (this.clientGone || this.streamClosed || desired === null) return
    try {
      this.controller.enqueue(this.encoder.encode(`${JSON.stringify(event)}\n`))
    } catch {
      this.abort()
    }
  }

  private notifyDemand(): void {
    const wake = this.wake
    this.wake = undefined
    wake?.()
  }

  private finish(): void {
    if (this.finished) return
    this.finished = true
    this.cleanup()
    this.onDone()
    this.closeStream()
    this.closeSocket()
  }

  private cleanup(): void {
    this.cleanupAbort()
    if (this.stopTimer) {
      clearTimeout(this.stopTimer)
      this.stopTimer = undefined
    }
  }

  private cleanupAbort(): void {
    if (this.signal) this.signal.removeEventListener('abort', this.onAbort)
  }

  private closeStream(): void {
    if (this.streamClosed) return
    this.streamClosed = true
    this.notifyDemand()
    try {
      this.controller.close()
    } catch {
      // The stream was already cancelled by the consumer.
    }
  }

  private stopAndClose(): void {
    if (this.socketClosed) return
    this.socketClosed = true
    this.cleanup()
    const socket = this.socket
    socket.off('message', this.onMessage)
    socket.off('error', this.onError)
    socket.off('close', this.onClose)
    const close = (): void => {
      try {
        if (socket.readyState === WebSocket.OPEN) socket.close(1000)
        else if (socket.readyState !== WebSocket.CLOSED) socket.terminate()
      } catch {
        // Already closed.
      }
    }
    if (socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(blabStopFrame(this.utteranceId), () => close())
      } catch {
        close()
      }
    } else {
      close()
    }
    const timer = setTimeout(() => {
      try {
        socket.terminate()
      } catch {
        // Already closed.
      }
    }, CLOSE_FALLBACK_MS)
    timer.unref?.()
    this.closeTimer = timer
    socket.once('close', () => {
      if (this.closeTimer) {
        clearTimeout(this.closeTimer)
        this.closeTimer = undefined
      }
    })
  }

  private closeSocket(): void {
    if (this.socketClosed) return
    this.socketClosed = true
    this.cleanupAbort()
    const socket = this.socket
    socket.off('message', this.onMessage)
    socket.off('error', this.onError)
    socket.off('close', this.onClose)
    try {
      if (socket.readyState === WebSocket.OPEN) socket.close(1000)
      else if (socket.readyState !== WebSocket.CLOSED) socket.terminate()
    } catch {
      // Already closed.
    }
    this.closeTimer = setTimeout(() => {
      try {
        socket.terminate()
      } catch {
        // Already closed.
      }
    }, CLOSE_FALLBACK_MS)
    this.closeTimer.unref?.()
    socket.once('close', () => {
      if (this.closeTimer) {
        clearTimeout(this.closeTimer)
        this.closeTimer = undefined
      }
    })
  }
}

function toBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data
  if (Array.isArray(data)) return Buffer.concat(data)
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  return Buffer.from(data)
}

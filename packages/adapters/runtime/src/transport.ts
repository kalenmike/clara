import { WebSocket } from 'ws'
import type { AdapterDisconnect, AdapterIdentity, AdapterLog, AdapterLogLevel } from './types.ts'
import { REINSTALL_GRANT_MESSAGE } from './config.ts'
import { describeError } from './errors.ts'
import { TokenBucket } from './pacer.ts'
import {
  ReplayGuard,
  base64UrlToBytes,
  bytesToBase64Url,
  deriveV4SessionKeys,
  generateEphemeralKeyPair,
  open,
  randomBytes,
  seal,
  utf8,
  verifyV4HelloMac,
  type V4SessionKeys,
  type V4EphemeralKeyPair,
} from '@clara/crypto'
import {
  PROTOCOL_VERSION,
  RELAY_AUTH_PREFIX,
  RELAY_ROLE_PREFIX,
  RELAY_SUBPROTOCOL,
  isErrorFrame,
  isHubHelloFrameV4,
  isSealedFrame,
  type AdapterAction,
  type AdapterHostIdentity,
  type AdapterRequestAction,
  type AdapterResponseState,
  type AgentInfo,
  type ClaraAction,
  type ClaraState,
  type EngineRequestAction,
  type RelayGrantState,
  type WireFrame,
} from '@clara/shared-types'

const RECONNECT_MAX_MS = 30_000
const HEARTBEAT_MS = 20_000
const STALL_MS = 45_000
const HANDSHAKE_TIMEOUT_MS = 10_000
/**
 * The hub charges one adapter identity 1,200 frames a second and 8 MiB a
 * second, with a 1,200-frame and 16 MiB burst, and ends the session on the
 * first frame above it. A relay-connected hub has a tighter 600 frames and
 * 4 MiB a second budget. Pace below both so a harness response waits locally
 * instead of taking the whole connection down.
 */
const LOCAL_FRAME_RATE = 600
const LOCAL_FRAME_BURST = 600
const LOCAL_BYTE_RATE = 6 * 1024 * 1024
const LOCAL_BYTE_BURST = 12 * 1024 * 1024
const RELAY_FRAME_RATE = 300
const RELAY_FRAME_BURST = 300
const RELAY_BYTE_RATE = 3 * 1024 * 1024
const RELAY_BYTE_BURST = 6 * 1024 * 1024
/** A throttled connection halves its rate down to these floors. */
const MIN_FRAME_RATE = 20
const MIN_BYTE_RATE = 512 * 1024
/** Volume close codes share one code; the close reason names the limit. */
const THROTTLE_CLOSE_CODES = new Set([4008, 4009])
const THROTTLE_CLOSE_CODE = 4008
const FRAME_TOO_LARGE_CLOSE_CODE = 4009
const THROTTLE_RECONNECT_MS = 5_000
/** A connection must hold this long before a throttled rate climbs back. */
const THROTTLE_STABLE_MS = 45_000
/**
 * Keep each chunk under the relay's 128 KiB frame cap after base64 and JSON
 * overhead. A raw read is often the whole response body, which can be much
 * larger than one relay frame.
 */
const MAX_CHUNK_BYTES = 64 * 1024

export type AdapterTransportInfo = {
  adapterVersion: string
  protocolVersion: number
  harnessVersion?: string
  capabilities: Record<string, unknown>
  /** Refreshed on every authenticated connection so an upgrade needs no re-pair. */
  host?: AdapterHostIdentity
}

export type AdapterTransportStatus = {
  status: 'connecting' | 'connected' | 'authenticated' | 'offline' | 'stopped'
  connected: boolean
  authenticated: boolean
  lastFrameAt?: number
  lastError?: string
  lastDisconnect?: AdapterDisconnect
}

export type AdapterTransportOptions = {
  wsUrl: string
  /** Relay grant from the config. Absent in local mode. */
  grant?: string
  identity: AdapterIdentity
  kind: string
  label: string
  info: AdapterTransportInfo
  handler: (request: Request) => Promise<Response>
  /** Persist a refreshed grant after an authenticated `ready`. */
  onRelayGrant?: (grant: RelayGrantState) => void
  /** Keep the hub's description so local status can show its endpoints. */
  onHubInfo?: (info: AgentInfo) => void
  log?: AdapterLog
}

type Pending = {
  controller: ReadableStreamDefaultController<Uint8Array>
  stream: ReadableStream<Uint8Array>
  resolve: (response: Response) => void
  reject: (cause: unknown) => void
  started: boolean
}

type QueuedSend = {
  payload: unknown
  /** Control frames jump the data queue; data frames must stay in order. */
  control: boolean
  socket: WebSocket | null
  sid: string
  resolve: () => void
  reject: (cause: unknown) => void
}

export class AdapterTransport {
  private readonly options: AdapterTransportOptions
  private socket: WebSocket | null = null
  private keys: V4SessionKeys | null = null
  private sid = ''
  private sendSeq = 0
  private readonly controlQueue: QueuedSend[] = []
  private readonly dataQueue: QueuedSend[] = []
  private pumping = false
  private readonly frameBaseRate: number
  private readonly frameBaseBurst: number
  private readonly byteBaseRate: number
  private readonly byteBaseBurst: number
  private frameRate: number
  private byteRate: number
  private readonly framePacer: TokenBucket
  private readonly bytePacer: TokenBucket
  /** Minimum reconnect delay after a volume refusal. */
  private throttleDelayMs = 0
  private rateRecoveryTimer: NodeJS.Timeout | null = null
  private receive = new ReplayGuard()
  private pending = new Map<string, Pending>()
  /** In-flight engine requests this adapter asked the hub to proxy. */
  private readonly enginePending = new Map<string, Pending>()
  /** In-flight requests the hub sent to this adapter, keyed by request id. */
  private readonly inbound = new Map<string, AbortController>()
  private stopped = true
  private retry = 0
  private reconnectTimer: NodeJS.Timeout | null = null
  private heartbeatTimer: NodeJS.Timeout | null = null
  private handshakeTimer: NodeJS.Timeout | null = null
  private lastSeen = 0
  /** Last frame that belonged to this connection, not another broadcast connection. */
  private lastHubFrameAt = 0
  private connected = false
  private authenticated = false
  private lastError: string | undefined
  /** Most recent remote close, kept across reconnects for diagnostics. */
  private lastDisconnect: AdapterDisconnect | undefined
  private messageChain: Promise<void> = Promise.resolve()
  /** Relay grant in memory; refreshed by `ready` and persisted by the CLI. */
  private grant: string
  private ephemeral: V4EphemeralKeyPair | null = null
  private handshakeNonce = ''
  private handshakeEph = ''
  private preserveError = false

  constructor(options: AdapterTransportOptions) {
    this.options = options
    this.grant = options.grant ?? ''
    // A relay connection is metered by the room's tighter adapter budget;
    // a local connection only meets the hub's own limit.
    const metered = this.grant !== ''
    this.frameBaseRate = metered ? RELAY_FRAME_RATE : LOCAL_FRAME_RATE
    this.frameBaseBurst = metered ? RELAY_FRAME_BURST : LOCAL_FRAME_BURST
    this.byteBaseRate = metered ? RELAY_BYTE_RATE : LOCAL_BYTE_RATE
    this.byteBaseBurst = metered ? RELAY_BYTE_BURST : LOCAL_BYTE_BURST
    this.frameRate = this.frameBaseRate
    this.byteRate = this.byteBaseRate
    this.framePacer = new TokenBucket({
      capacity: this.frameBaseBurst,
      rate: this.frameBaseRate,
    })
    this.bytePacer = new TokenBucket({
      capacity: this.byteBaseBurst,
      rate: this.byteBaseRate,
    })
  }

  private log(level: AdapterLogLevel, message: string, detail?: unknown): void {
    this.options.log?.(message, detail, level)
  }

  get online(): boolean {
    return this.connected
  }

  get status(): AdapterTransportStatus {
    const status: AdapterTransportStatus['status'] = this.stopped
      ? 'stopped'
      : this.authenticated
        ? 'authenticated'
        : this.connected
          ? 'connected'
          : this.socket
            ? 'connecting'
            : 'offline'
    return {
      status,
      connected: this.connected,
      authenticated: this.authenticated,
      ...(this.lastHubFrameAt > 0 ? { lastFrameAt: this.lastHubFrameAt } : {}),
      ...(this.lastError ? { lastError: this.lastError } : {}),
      ...(this.lastDisconnect ? { lastDisconnect: this.lastDisconnect } : {}),
    }
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.connect()
  }

  close(): void {
    this.stopped = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer)
    if (this.rateRecoveryTimer) clearTimeout(this.rateRecoveryTimer)
    this.reconnectTimer = null
    this.heartbeatTimer = null
    this.handshakeTimer = null
    this.rateRecoveryTimer = null
    this.socket?.close(1000, 'adapter shutting down')
    this.socket = null
    this.keys = null
    this.ephemeral = null
    this.settleSends()
    this.framePacer.release()
    this.bytePacer.release()
    this.connected = false
    this.authenticated = false
    this.lastHubFrameAt = 0
    this.abortInbound()
    this.rejectAll(new Error('Adapter connection closed'))
  }

  async fetch(request: Request): Promise<Response> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN || !this.keys) {
      throw new Error('The harness adapter is offline')
    }
    const url = new URL(request.url)
    const id = bytesToBase64Url(randomBytes(12))
    const body = request.body ? await request.text() : undefined
    const action: AdapterRequestAction = {
      type: 'adapter.request',
      id,
      method: request.method as AdapterRequestAction['method'],
      path: url.pathname,
      ...(url.search ? { search: url.search } : {}),
      headers: Object.fromEntries(request.headers.entries()),
      ...(body === undefined ? {} : { body }),
    }

    let controller!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value
      },
    })
    const response = observed(
      new Promise<Response>((resolve, reject) => {
        this.pending.set(id, { controller, stream, resolve, reject, started: false })
      })
    )
    try {
      await this.send(action)
    } catch (cause) {
      this.pending.delete(id)
      try {
        controller.error(cause)
      } catch {
        // The stream may already be closed.
      }
      throw cause
    }
    return response
  }

  /**
   * Send one engine request over the sealed adapter connection. The hub attaches
   * the engine token and streams the response back, so a proxy-mode adapter
   * never needs the engine credential.
   */
  async fetchEngine(request: Request): Promise<Response> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN || !this.keys) {
      throw new Error('The harness adapter is offline')
    }
    const url = new URL(request.url)
    const id = bytesToBase64Url(randomBytes(12))
    const body = request.body ? await request.text() : undefined
    const action: EngineRequestAction = {
      type: 'engine.request',
      id,
      method: request.method as EngineRequestAction['method'],
      path: url.pathname,
      ...(url.search ? { search: url.search } : {}),
      headers: Object.fromEntries(request.headers.entries()),
      ...(body === undefined ? {} : { body }),
    }

    let controller!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value
      },
    })
    const signal = request.signal
    const response = observed(
      new Promise<Response>((resolve, reject) => {
        const onAbort = () => {
          const pending = this.enginePending.get(id)
          if (!pending) return
          this.enginePending.delete(id)
          try {
            if (pending.started) pending.controller.error(new Error('Request aborted'))
            else pending.reject(new Error('Request aborted'))
          } catch {
            // The stream may already be closed.
          }
          void this.send({ type: 'engine.abort', id }).catch(() => {})
        }
        signal.addEventListener('abort', onAbort, { once: true })
        this.enginePending.set(id, {
          controller,
          stream,
          resolve,
          reject,
          started: false,
        })
      })
    )
    try {
      await this.send(action)
    } catch (cause) {
      this.enginePending.delete(id)
      try {
        controller.error(cause)
      } catch {
        // The stream may already be closed.
      }
      throw cause
    }
    return response
  }

  private connect(): void {
    if (this.stopped) return
    this.authenticated = false
    const protocols = this.subprotocols()
    const socket = new WebSocket(this.options.wsUrl, protocols)
    this.socket = socket

    socket.on('unexpected-response', (request, response) => {
      response.resume()
      if (this.socket !== socket) {
        request.destroy()
        return
      }
      if (response.statusCode === 401) {
        // The relay verifies the grant before the upgrade. A 401 means this
        // grant is expired or unknown, which only a new pairing code fixes.
        this.stopForGrant()
        request.destroy()
        return
      }
      this.lastError = `The relay refused the connection (${response.statusCode})`
      this.log('error', this.lastError)
      request.destroy()
      // A proxy or a relay restart can answer without upgrading; retry with
      // backoff instead of leaving the adapter stuck without a socket.
      this.socket = null
      this.scheduleReconnect()
    })

    socket.on('open', () => {
      if (this.socket !== socket) return
      this.lastSeen = Date.now()
      this.lastHubFrameAt = Date.now()
      this.lastError = undefined
      this.startHeartbeat(socket)
      this.startHandshakeTimer(socket)
      void this.handshake(socket).catch((cause) => {
        this.log('error', 'adapter handshake setup failed', cause)
        this.failHandshake('The v4 handshake could not start')
      })
    })

    socket.on('pong', () => {
      this.lastSeen = Date.now()
    })

    socket.on('message', (data) => {
      this.lastSeen = Date.now()
      const text = data.toString()
      this.messageChain = this.messageChain
        .then(() => this.handleMessage(text))
        .catch((cause) => this.log('error', 'adapter frame error', cause))
    })

    socket.on('error', (cause) => {
      if (this.socket !== socket) return
      this.lastError = describeError(cause)
      this.log('error', 'adapter socket error', cause)
    })
    socket.on('close', (code, reason) => {
      if (this.socket !== socket) return
      const detail = reason.toString() || 'no reason'
      if (!this.stopped) {
        this.lastDisconnect = { code, reason: detail, at: Date.now() }
        if (!this.preserveError) this.lastError = `Disconnected (${code} ${detail})`
        // Keep the close code visible. Without this the adapter log only shows
        // the next handshake and the refusal that caused the reconnect is lost.
        this.log('warn', `adapter disconnected (${code} ${detail})`)
        if (THROTTLE_CLOSE_CODES.has(code)) this.throttle()
      }
      this.preserveError = false
      this.socket = null
      this.keys = null
      this.ephemeral = null
      this.connected = false
      this.authenticated = false
      this.lastHubFrameAt = 0
      this.settleSends()
      this.framePacer.release()
      this.bytePacer.release()
      this.stopHeartbeat()
      this.stopHandshakeTimer()
      this.abortInbound()
      this.rejectAll(new Error(`Adapter disconnected (${code} ${detail})`))
      this.scheduleReconnect()
    })
  }

  /**
   * Relay subprotocols carry the grant. Local mode has no grant and keeps the
   * bare socket, which is what the hub's local listener expects.
   */
  private subprotocols(): string[] | undefined {
    if (!this.grant) return undefined
    return [RELAY_SUBPROTOCOL, `${RELAY_ROLE_PREFIX}client`, `${RELAY_AUTH_PREFIX}${this.grant}`]
  }

  private async handshake(socket: WebSocket): Promise<void> {
    this.sid = bytesToBase64Url(randomBytes(16))
    const clientNonce = bytesToBase64Url(randomBytes(16))
    this.handshakeNonce = clientNonce
    // A fresh ephemeral pair per connection is what gives v4 forward secrecy.
    const ephemeral = await generateEphemeralKeyPair()
    if (this.socket !== socket) return
    this.ephemeral = ephemeral
    this.handshakeEph = ephemeral.publicKey
    socket.send(
      JSON.stringify({
        t: 'hello',
        v: PROTOCOL_VERSION,
        sid: this.sid,
        nonce: clientNonce,
        role: 'client',
        eph: ephemeral.publicKey,
        adapter: true,
        adapterId: this.options.identity.adapterId,
      })
    )
  }

  private async handleMessage(text: string): Promise<void> {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return
    }

    if (isHubHelloFrameV4(parsed)) {
      if (parsed.sid !== this.sid) return
      // A duplicate hello cannot replace an established connection's keys.
      if (this.keys) return
      if (!this.ephemeral) {
        this.failHandshake('The hub did not send a v4 handshake')
        return
      }
      const input = {
        staticKey: this.options.identity.key,
        sid: this.sid,
        nonceC: this.handshakeNonce,
        nonceS: parsed.nonce,
        ephC: this.handshakeEph,
        ephS: parsed.eph,
        privateKey: this.ephemeral.privateKey,
        peerPublicKey: parsed.eph,
      }
      // Verify the hub's MAC before adopting any derived key. A hub without the
      // adapter credential cannot produce it, so this proves the peer.
      if (!(await verifyV4HelloMac({ ...input, mac: parsed.mac }))) {
        this.failHandshake('The hub hello MAC did not verify')
        return
      }
      const material = await deriveV4SessionKeys(input)
      this.keys = material.keys
      this.ephemeral = null
      this.receive = new ReplayGuard()
      this.sendSeq = 0
      this.connected = true
      this.lastHubFrameAt = Date.now()
      this.lastError = undefined
      this.log('info', 'adapter handshake complete')
      return
    }

    if (isErrorFrame(parsed)) {
      // Error frames are broadcast to every socket, so ignore another connection's.
      if (parsed.sid !== this.sid) return
      this.lastError = `${parsed.code}: ${parsed.message}`
      this.log('error', `adapter connection error: ${parsed.code} ${parsed.message}`)
      // A volume refusal is throttling, not a dead credential: close with the
      // code the relay uses so the close handler halves the pacer and waits.
      const code =
        parsed.code === 'frame_too_large'
          ? FRAME_TOO_LARGE_CLOSE_CODE
          : parsed.code === 'rate_limited'
            ? THROTTLE_CLOSE_CODE
            : 1000
      this.socket?.close(code, parsed.code)
      return
    }

    // Sealed frames are broadcast too. Trying to open a frame for another
    // connection fails the replay/decrypt step and would tear down this adapter.
    if (!isSealedFrame(parsed) || parsed.sid !== this.sid || !this.keys) return
    this.lastHubFrameAt = Date.now()
    try {
      this.receive.check(parsed.seq)
      const plaintext = await open(
        this.keys.s2c,
        { sid: parsed.sid, direction: 's2c', seq: parsed.seq },
        { iv: parsed.iv, ct: parsed.ct }
      )
      const payload = JSON.parse(new TextDecoder().decode(plaintext)) as
        ClaraAction | ClaraState | AdapterAction | AdapterResponseState
      await this.handlePayload(payload)
      if (!this.authenticated) {
        this.authenticated = true
        // Only a working connection earns a fresh backoff. Resetting on TCP open
        // turns a relay that accepts and immediately closes into a 1s flap loop.
        this.retry = 0
        this.lastError = undefined
        this.stopHandshakeTimer()
        this.scheduleRateRecovery()
        this.log('info', 'adapter authenticated')
      }
    } catch (cause) {
      this.lastError = describeError(cause)
      this.log('error', 'adapter could not open a frame', cause)
      this.socket?.close(1000, 'bad frame')
    }
  }

  private async handlePayload(
    payload: ClaraAction | ClaraState | AdapterAction | AdapterResponseState
  ): Promise<void> {
    switch (payload.type) {
      case 'adapter.request':
        void this.runRequest(payload)
        return
      case 'adapter.abort': {
        const pending = this.pending.get(payload.id)
        if (pending) pending.controller.error(new Error('Request aborted'))
        this.pending.delete(payload.id)
        this.inbound.get(payload.id)?.abort()
        return
      }
      case 'adapter.response':
      case 'adapter.chunk':
      case 'adapter.end':
      case 'adapter.error':
        this.handleResponse(payload)
        return
      case 'engine.response':
      case 'engine.chunk':
      case 'engine.end':
      case 'engine.error':
        this.handleEngineResponse(payload)
        return
      case 'ping':
        await this.send({ type: 'pong', at: payload.at }, { control: true })
        return
      case 'ready': {
        // The hub refreshes the adapter grant on every accepted connect. Keep
        // the new one in memory for reconnects and persist it for restarts.
        if (payload.relayGrant) {
          this.grant = payload.relayGrant.grant
          try {
            this.options.onRelayGrant?.(payload.relayGrant)
          } catch (cause) {
            this.log('error', 'could not persist the refreshed relay grant', cause)
          }
        }
        this.rememberHubInfo(payload.agent)
        await this.send(
          {
            type: 'ready.ack',
            agent: payload.agent,
            ...(this.options.info.host ? { host: this.options.info.host } : {}),
          },
          { control: true }
        )
        return
      }
      case 'agent.status':
        if (payload.agent) this.rememberHubInfo(payload.agent)
        return
      default:
        return
    }
  }

  private rememberHubInfo(info: AgentInfo): void {
    try {
      this.options.onHubInfo?.(info)
    } catch (cause) {
      this.log('error', 'could not persist the hub info', cause)
    }
  }

  private async runRequest(action: AdapterRequestAction): Promise<void> {
    const controller = new AbortController()
    this.inbound.set(action.id, controller)
    try {
      const url = new URL(`http://adapter${action.path}${action.search ?? ''}`)
      const headers = new Headers(action.headers)
      const response = await this.options.handler(
        new Request(url, {
          method: action.method,
          headers,
          ...(action.body === undefined ? {} : { body: action.body }),
          signal: controller.signal,
        })
      )
      if (controller.signal.aborted) return
      await this.send({
        type: 'adapter.response',
        id: action.id,
        status: response.status,
        statusText: response.statusText,
        headers: Object.fromEntries(response.headers.entries()),
      })
      if (response.body) {
        const reader = response.body.getReader()
        try {
          while (!controller.signal.aborted) {
            const { done, value } = await reader.read()
            if (done) break
            if (value) {
              for (let offset = 0; offset < value.byteLength; offset += MAX_CHUNK_BYTES) {
                if (controller.signal.aborted) break
                const end = Math.min(offset + MAX_CHUNK_BYTES, value.byteLength)
                await this.send({
                  type: 'adapter.chunk',
                  id: action.id,
                  data: bytesToBase64Url(value.subarray(offset, end)),
                })
              }
            }
          }
        } finally {
          reader.releaseLock()
        }
      }
      if (!controller.signal.aborted) {
        await this.send({ type: 'adapter.end', id: action.id })
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        await this.send({
          type: 'adapter.error',
          id: action.id,
          code: 'adapter_error',
          message: describeError(cause),
        }).catch(() => {})
      }
    } finally {
      this.inbound.delete(action.id)
    }
  }

  private handleEngineResponse(
    payload: Extract<
      ClaraState,
      { type: 'engine.response' | 'engine.chunk' | 'engine.end' | 'engine.error' }
    >
  ): void {
    const pending = this.enginePending.get(payload.id)
    if (!pending) return
    switch (payload.type) {
      case 'engine.response':
        pending.started = true
        pending.resolve(
          new Response(pending.stream, {
            status: payload.status,
            statusText: payload.statusText,
            headers: payload.headers,
          })
        )
        return
      case 'engine.chunk':
        pending.controller.enqueue(base64UrlToBytes(payload.data))
        return
      case 'engine.end':
        pending.controller.close()
        this.enginePending.delete(payload.id)
        return
      case 'engine.error':
        if (pending.started) pending.controller.error(new Error(payload.message))
        else pending.reject(new Error(payload.message))
        this.enginePending.delete(payload.id)
        return
    }
  }

  private handleResponse(payload: AdapterResponseState): void {
    const pending = this.pending.get(payload.id)
    if (!pending) return
    switch (payload.type) {
      case 'adapter.response':
        pending.started = true
        pending.resolve(
          new Response(pending.stream, {
            status: payload.status,
            statusText: payload.statusText,
            headers: payload.headers,
          })
        )
        return
      case 'adapter.chunk':
        pending.controller.enqueue(base64UrlToBytes(payload.data))
        return
      case 'adapter.end':
        pending.controller.close()
        this.pending.delete(payload.id)
        return
      case 'adapter.error':
        if (pending.started) pending.controller.error(new Error(payload.message))
        else pending.reject(new Error(payload.message))
        this.pending.delete(payload.id)
        return
    }
  }

  private send(payload: unknown, options: { control?: boolean } = {}): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const job: QueuedSend = {
        payload,
        control: options.control === true,
        socket: this.socket,
        sid: this.sid,
        resolve,
        reject,
      }
      if (job.control) this.controlQueue.push(job)
      else this.dataQueue.push(job)
      void this.pump()
    })
  }

  /**
   * Send queued frames one at a time, control frames first. Every frame waits
   * for its share of the adapter budget, so a harness response cannot outrun
   * the hub and take the whole connection down.
   */
  private async pump(): Promise<void> {
    if (this.pumping) return
    this.pumping = true
    try {
      for (;;) {
        const job = this.controlQueue.shift() ?? this.dataQueue.shift()
        if (!job) break
        // A frame queued for an old connection must not consume a sequence
        // number, or block the caller, in the connection that replaced it.
        if (this.socket !== job.socket || this.sid !== job.sid) {
          job.resolve()
          continue
        }
        const socket = this.socket
        const keys = this.keys
        if (!socket || socket.readyState !== WebSocket.OPEN || !keys) {
          job.reject(new Error('The harness adapter is offline'))
          continue
        }
        try {
          await this.framePacer.take(1)
          if (this.socket !== job.socket || this.sid !== job.sid) {
            job.resolve()
            continue
          }
          const seq = this.sendSeq
          this.sendSeq += 1
          const box = await seal(
            keys.c2s,
            { sid: job.sid, direction: 'c2s', seq },
            utf8(JSON.stringify(job.payload))
          )
          const frame: WireFrame = {
            t: 'sealed',
            v: PROTOCOL_VERSION,
            sid: job.sid,
            seq,
            iv: box.iv,
            ct: box.ct,
          }
          const text = JSON.stringify(frame)
          await this.bytePacer.take(Buffer.byteLength(text))
          if (this.socket !== job.socket || this.sid !== job.sid) {
            job.resolve()
            continue
          }
          socket.send(text)
          job.resolve()
        } catch (cause) {
          job.reject(cause)
        }
      }
    } finally {
      this.pumping = false
    }
  }

  /** Settle every queued frame so a close does not leave a caller waiting. */
  private settleSends(): void {
    for (const job of [...this.controlQueue.splice(0), ...this.dataQueue.splice(0)]) {
      job.resolve()
    }
  }

  /**
   * The hub or relay refused this connection for volume. Wait long enough for
   * the bucket to refill, and halve the pacer so the next burst converges
   * instead of tripping the same limit forever.
   */
  private throttle(): void {
    this.frameRate = Math.max(MIN_FRAME_RATE, Math.floor(this.frameRate / 2))
    this.byteRate = Math.max(MIN_BYTE_RATE, Math.floor(this.byteRate / 2))
    this.framePacer.setRate(this.frameRate)
    this.bytePacer.setRate(this.byteRate)
    this.framePacer.drain()
    this.bytePacer.drain()
    this.throttleDelayMs = Math.max(this.throttleDelayMs, THROTTLE_RECONNECT_MS)
    this.log(
      'warn',
      `adapter throttled; pacing at ${this.frameRate} frames/s and ` +
        `${Math.round(this.byteRate / 1024)} KiB/s`
    )
  }

  /** One stable connection lets a throttled rate climb back to its budget. */
  private scheduleRateRecovery(): void {
    if (this.frameRate >= this.frameBaseRate && this.byteRate >= this.byteBaseRate) return
    if (this.rateRecoveryTimer) clearTimeout(this.rateRecoveryTimer)
    this.rateRecoveryTimer = setTimeout(() => {
      this.rateRecoveryTimer = null
      this.frameRate = this.frameBaseRate
      this.byteRate = this.byteBaseRate
      this.framePacer.setRate(this.frameRate)
      this.bytePacer.setRate(this.byteRate)
      this.log('info', 'adapter throttle recovered')
    }, THROTTLE_STABLE_MS)
    this.rateRecoveryTimer.unref()
  }

  private abortInbound(): void {
    for (const controller of this.inbound.values()) controller.abort()
    this.inbound.clear()
  }

  private rejectAll(cause: unknown): void {
    for (const pending of [...this.pending.values(), ...this.enginePending.values()]) {
      try {
        if (pending.started) pending.controller.error(cause)
        else pending.reject(cause)
      } catch {
        // The stream may already be closed.
      }
    }
    this.pending.clear()
    this.enginePending.clear()
  }

  private scheduleReconnect(): void {
    if (this.stopped) return
    const base = Math.min(1_000 * 2 ** Math.min(this.retry, 5), RECONNECT_MAX_MS)
    const delay = Math.max(Math.round(base * (0.8 + Math.random() * 0.4)), this.throttleDelayMs)
    this.throttleDelayMs = 0
    this.retry += 1
    // A closed socket references nothing. Keep this timer referenced or the
    // process can exit during backoff and never attempt the reconnect.
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, delay)
  }

  private startHeartbeat(socket: WebSocket): void {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      if (this.socket !== socket || socket.readyState !== WebSocket.OPEN) return
      if (Date.now() - this.lastSeen > STALL_MS) {
        socket.terminate()
        return
      }
      // The hub broadcasts frames for every connection, so socket-level traffic is
      // not proof that this adapter's connection is still registered. Require a
      // frame or pong for this connection and reconnect when it goes quiet.
      if (this.authenticated && Date.now() - this.lastHubFrameAt > STALL_MS) {
        this.lastError = 'The hub stopped answering this adapter connection'
        this.log('error', 'adapter heartbeat timed out')
        socket.terminate()
        return
      }
      if (this.authenticated) {
        void this.send({ type: 'ping', at: Date.now() }, { control: true }).catch(() => {})
      }
      socket.ping()
    }, HEARTBEAT_MS)
    this.heartbeatTimer.unref()
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = null
  }

  private startHandshakeTimer(socket: WebSocket): void {
    this.stopHandshakeTimer()
    this.handshakeTimer = setTimeout(() => {
      if (this.socket !== socket || this.authenticated) return
      this.lastError = 'The hub did not finish the E2EE handshake'
      this.log('error', 'adapter handshake timed out')
      socket.terminate()
    }, HANDSHAKE_TIMEOUT_MS)
    this.handshakeTimer.unref()
  }

  private stopHandshakeTimer(): void {
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer)
    this.handshakeTimer = null
  }

  /**
   * A v4 handshake that fails before any frame is sealed is transient: close
   * the socket and let the usual backoff retry. Nothing has been encrypted
   * with the failed key material, so there is no recovery step.
   */
  private failHandshake(reason: string): void {
    this.lastError = reason
    this.preserveError = true
    this.ephemeral = null
    this.keys = null
    this.log('error', `adapter handshake failed: ${reason}`)
    this.socket?.close(1000, 'bad handshake')
  }

  /**
   * The relay rejected the grant before the upgrade, so retrying with the same
   * config cannot succeed. Stop reconnecting and report the reinstall message.
   */
  private stopForGrant(): void {
    this.close()
    this.lastError = REINSTALL_GRANT_MESSAGE
    this.log('error', REINSTALL_GRANT_MESSAGE)
  }
}

/**
 * Keep a silent observer attached from the moment a response promise exists. A
 * disconnect can reject it while the request frame is still queued, before the
 * caller gets the promise back; Bun treats that gap as an unhandled rejection
 * and exits. The caller still observes the rejection when it awaits the promise.
 */
function observed<T>(promise: Promise<T>): Promise<T> {
  void promise.catch(() => {})
  return promise
}

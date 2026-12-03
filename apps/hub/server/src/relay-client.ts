import { WebSocket } from 'ws'
import {
  RELAY_AUTH_PREFIX,
  RELAY_ROLE_PREFIX,
  RELAY_SUBPROTOCOL,
  RELAY_WIRE_VERSION,
  isRouteFrameV3,
  type WireFrame,
} from '@clara/shared-types'
import { base64UrlToBytes } from '@clara/crypto'
import type { Agent } from './agent.ts'
import type { Connection } from './access/types.ts'

const MAX_BACKOFF_MS = 30_000
const HEARTBEAT_MS = 20_000
const STALL_MS = 45_000
/** The DO closes the previous hub socket when another hub takes the room. */
const REPLACED_CLOSE_CODE = 4002
/**
 * Two hubs that share a token evict each other on every connect. A longer pause
 * keeps the replacement out of a tight loop while an operator fixes the token.
 */
const REPLACED_BACKOFF_MS = 30_000
const REPLACED_MESSAGE =
  'Another hub connected to this room. Check for a second hub using the same token, or rotate the hub token.'
/**
 * The route envelope v3 adds the verified grant id (`i`) and the handshake v4
 * cutover depends on it. A v2 relay cannot bind a hello to its credential.
 * Sharing the constant with the Worker and the deploy check keeps them
 * aligned.
 */
const MIN_RELAY_VERSION = RELAY_WIRE_VERSION
const OUTDATED_RELAY = 'The relay is outdated; redeploy the Worker'

export type RelayStatus = 'connecting' | 'online' | 'reconnecting' | 'offline'

export type RelaySnapshot = {
  status: RelayStatus
  connectedSince?: number
  lastChangedAt: number
  reconnectAttempts: number
  lastError?: string
  /** When another hub last took the room. */
  replacedAt?: number
}

export type RelayClientOptions = {
  url: string
  room: string
  agentToken: string
  agent: Agent
  log?: (message: string, detail?: unknown) => void
  onStatus?: (status: RelayStatus) => void
}

export class RelayClient {
  private socket: WebSocket | null = null
  private stopped = true
  private retry = 0
  private status: RelayStatus = 'offline'
  private statusChangedAt = Date.now()
  private connectedSince: number | undefined
  private lastError: string | undefined
  private replacedAt: number | undefined
  private reconnectTimer: NodeJS.Timeout | null = null
  private heartbeatTimer: NodeJS.Timeout | null = null
  private lastPong = 0
  private warnedUnwrapped = false
  private readonly options: RelayClientOptions

  constructor(options: RelayClientOptions) {
    this.options = options
    // Relay frames always carry the sender's peer id and verified grant id, so
    // the hub builds sessions from the route envelope instead of trusting the
    // payload's sid. The same credentials sign the grants it hands back.
    options.agent.setEnvelope('relay')
    options.agent.setGrantIssuer({ room: options.room, agentToken: options.agentToken })
  }

  getSnapshot(): RelaySnapshot {
    return {
      status: this.status,
      ...(this.connectedSince !== undefined ? { connectedSince: this.connectedSince } : {}),
      lastChangedAt: this.statusChangedAt,
      reconnectAttempts: this.retry,
      ...(this.lastError ? { lastError: this.lastError } : {}),
      ...(this.replacedAt !== undefined ? { replacedAt: this.replacedAt } : {}),
    }
  }

  get isRunning(): boolean {
    return !this.stopped
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.retry = 0
    this.connect()
  }

  send(frame: WireFrame): void {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify(frame))
  }

  close(): void {
    this.stopped = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    this.reconnectTimer = null
    this.heartbeatTimer = null
    this.socket?.close(1000, 'server shutting down')
    this.socket = null
    this.connectedSince = undefined
    this.setStatus('offline')
    this.options.agent.reset()
  }

  private connect(): void {
    if (this.stopped) return
    this.setStatus(this.retry === 0 ? 'connecting' : 'reconnecting')

    const url = relayUrl(this.options.url, this.options.room)
    const socket = new WebSocket(url, [
      RELAY_SUBPROTOCOL,
      `${RELAY_ROLE_PREFIX}agent`,
      `${RELAY_AUTH_PREFIX}${this.options.agentToken}`,
    ])
    this.socket = socket

    let relayVersion = 0
    socket.on('upgrade', (response) => {
      if (this.socket !== socket) return
      const value = Number(response.headers['x-clara-relay-version'])
      relayVersion = Number.isFinite(value) ? value : 0
    })

    socket.on('open', () => {
      if (this.socket !== socket) return
      if (relayVersion < MIN_RELAY_VERSION) {
        // An older Worker forwards client frames without a peer id, which
        // makes every session spoofable. Close instead of serving that room.
        this.lastError = OUTDATED_RELAY
        this.options.log?.(OUTDATED_RELAY)
        socket.close(1002, 'relay outdated')
        return
      }
      this.retry = 0
      this.lastPong = Date.now()
      this.connectedSince = Date.now()
      this.lastError = undefined
      this.options.agent.reset()
      this.options.log?.(`relay connected (${url})`)
      this.setStatus('online')
      this.startHeartbeat(socket)
    })

    socket.on('pong', () => {
      this.lastPong = Date.now()
    })

    socket.on('message', (data) => {
      this.lastPong = Date.now()
      this.handleMessage(data.toString())
    })

    socket.on('unexpected-response', (_request, response) => {
      this.lastError = `Relay rejected the connection (${response.statusCode})`
      this.options.log?.(this.lastError)
    })

    socket.on('error', (cause) => {
      this.lastError = clip(errorMessage(cause), 240)
      this.options.log?.('relay socket error', cause)
    })

    socket.on('close', (code, reason) => {
      if (this.socket !== socket) return
      this.socket = null
      this.connectedSince = undefined
      this.stopHeartbeat()
      this.options.agent.reset()
      this.options.log?.(`relay disconnected (${code} ${reason.toString() || 'no reason'})`)
      if (code === REPLACED_CLOSE_CODE) {
        // A second hub claimed the room. Reconnecting right away would evict
        // it and start a replacement loop, so report the cause and back off.
        this.replacedAt = Date.now()
        this.lastError = REPLACED_MESSAGE
        this.options.log?.(REPLACED_MESSAGE)
        this.scheduleReconnect(REPLACED_BACKOFF_MS)
        return
      }
      this.scheduleReconnect()
    })
  }

  /**
   * The relay wraps every client frame in a route envelope. Unwrap it here so
   * the agent sees a bare frame plus the transport-owned connection that sent
   * it. The grant id is a hint for consistency checks, never identity proof.
   */
  private handleMessage(raw: string): void {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return
    }
    if (!isRouteFrameV3(parsed)) {
      if (!this.warnedUnwrapped) {
        this.warnedUnwrapped = true
        this.options.log?.('ignored an unwrapped relay frame; the relay is outdated')
      }
      return
    }

    let text: string
    try {
      text = parsed.b ? new TextDecoder().decode(base64UrlToBytes(parsed.m)) : parsed.m
    } catch {
      return
    }
    const connection = new RelayConnection(parsed.p, parsed.i, this)
    this.options.agent.handleMessage(text, connection)
  }

  private scheduleReconnect(minimumDelay = 0): void {
    if (this.stopped) return
    this.setStatus('reconnecting')
    const base = Math.min(1_000 * 2 ** Math.min(this.retry, 5), MAX_BACKOFF_MS)
    const delay = Math.max(Math.round(base * (0.8 + Math.random() * 0.4)), minimumDelay)
    this.retry += 1
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, delay)
    this.reconnectTimer.unref()
  }

  private setStatus(status: RelayStatus): void {
    if (this.status !== status) {
      this.status = status
      this.statusChangedAt = Date.now()
    }
    this.options.onStatus?.(status)
  }

  private startHeartbeat(socket: WebSocket): void {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      if (this.socket !== socket || socket.readyState !== WebSocket.OPEN) return
      if (Date.now() - this.lastPong > STALL_MS) {
        socket.terminate()
        return
      }
      socket.ping()
    }, HEARTBEAT_MS)
    this.heartbeatTimer.unref()
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = null
  }
}

/**
 * One relay peer. The relay assigns the id and verifies the grant before the
 * frame reaches the hub; both are hints for the hub's own gate.
 */
class RelayConnection implements Connection {
  readonly id: string
  readonly transport = 'relay' as const
  readonly hints: Connection['hints']
  private readonly client: RelayClient

  constructor(id: string, grantId: string, client: RelayClient) {
    this.id = id
    this.client = client
    this.hints = { role: 'client', grantId, peerId: id }
  }

  send(frame: WireFrame): void {
    this.client.send(frame)
  }

  close(_code: number, _reason: string): void {
    // The relay owns the remote client socket. The hub ends a session by
    // sending an error frame; the relay decides when to close the transport.
  }
}

function relayUrl(value: string, room: string): string {
  const url = new URL(value)
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/room/${encodeURIComponent(room)}`
  url.search = ''
  url.hash = ''
  return url.toString()
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

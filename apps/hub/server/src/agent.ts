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
  type V4SessionKeys,
} from '@clara/crypto'
import {
  DEVICE_GRANT_TTL_SECONDS,
  PROTOCOL_VERSION,
  createRelayGrant,
  isClientHelloFrameV4,
  isRouteFrameV3,
  isSealedFrame,
  parseWireFrame,
  type AdapterAction,
  type AdapterEnrollAction,
  type AdapterHostIdentity,
  type AdapterState,
  type AgentEngineInfo,
  type AgentInfo,
  type ClaraAction,
  type ClaraPayload,
  type ClaraState,
  type EngineRequestAction,
  type ClientHelloFrameV4,
  type DeviceClass,
  type DeviceEnrollAction,
  type DeviceErrorCode,
  type HubHelloFrameV4,
  type PanelTransport,
  type PushSubscribeAction,
  type PushTestAction,
  type PushUnsubscribeAction,
  type RelayGrantKind,
  type RelayGrantState,
  type SyncCheckAction,
  type SyncPullAction,
  type SyncPushAction,
  type WireFrame,
} from '@clara/shared-types'
import { TRUSTED_API_HEADER, type ApiApp } from './api/context.ts'
import { responseHeaders, type HttpRequestAction } from './http.ts'
import { AdapterConnectionBridge } from './harness/adapter-connection.ts'
import type { PushService } from './push/service.ts'
import type { ClientStorageStore, SyncCheckResult, SyncResult } from './store/client-storage.ts'
import type { DeviceRegistry } from './store/devices.ts'
import { DeviceStoreError } from './store/devices.ts'
import type { TrafficMeter } from './traffic.ts'
import { HubAccessGate } from './access/gate.ts'
import { DEFAULT_ACCESS_LIMITS, type AccessLimits } from './access/limits.ts'
import {
  AccessError,
  type AccessGate,
  type Connection,
  type PeerCredential,
  type PeerIdentity,
  type PeerSessionKind,
} from './access/types.ts'

const MAX_REQUESTS_PER_SESSION = 64
const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024
const CHUNK_BYTES = 32 * 1024
const SWEEP_MS = 30_000
const PRESENCE_TTL_MS = 60_000

/**
 * Live E2EE sessions per transport. A typical install has a phone, a desktop,
 * a PWA, and one or two adapters; 64 leaves generous room for all of them while
 * keeping the cost of a stolen relay grant bounded. Existing sessions are
 * never evicted to admit a new one, because that would kick a working client.
 */
export const MAX_SESSIONS = DEFAULT_ACCESS_LIMITS.maxSessions

/** Handshakes in flight. Keeping this at the session cap bounds database work. */
const MAX_PENDING_PEERS = 64

/** Ten hellos per ten seconds per peer; the gate owns the actual window. */
export const MAX_HELLOS_PER_WINDOW = DEFAULT_ACCESS_LIMITS.maxHellosPerWindow

type SessionPresence = {
  at: number
  deviceClass: DeviceClass
  holdPhone: boolean
}

type SessionKind = PeerSessionKind

/** Whether frames arrive bare or wrapped in the relay's route envelope. */
type AgentEnvelope = 'plain' | 'relay'

type Session = {
  sid: string
  kind: SessionKind
  /** The authenticated peer and the transport connection that owns it. */
  identity: PeerIdentity
  connection: Connection
  /** Verified grant id from the relay envelope; audit metadata only. */
  grantId?: string
  deviceId?: string
  deviceLabel?: string
  enrollId?: string
  pairToken?: string
  adapterId?: string
  harnessId?: string
  adapterBridge?: AdapterConnectionBridge
  adapterFetch?: (request: Request) => Promise<Response>
  isAdapter?: boolean
  keys: V4SessionKeys
  sendSeq: number
  receive: ReplayGuard
  connectedAt: number
  lastSeen: number
  presence?: SessionPresence
  sendChain: Promise<void>
  receiveChain: Promise<void>
  requests: Map<string, AbortController>
  /** Engine requests an adapter asked the hub to proxy. */
  engineRequests: Map<string, AbortController>
  /** Traffic counters, frozen while monitoring is off. */
  bytesIn: number
  bytesOut: number
  requestsTotal: number
}

export type AgentSessionInfo = {
  sid: string
  kind: SessionKind
  deviceId?: string
  deviceLabel?: string
  adapterId?: string
  harnessId?: string
  connectedAt: number
  lastSeen: number
  requests: number
  bytesIn: number
  bytesOut: number
  requestsTotal: number
  deviceClass?: DeviceClass
  presenceAt?: number
  holdPhone: boolean
}

export type AdapterSessionHandler = {
  pairingToken: (id: string) => Promise<string | undefined>
  credential: (
    adapterId: string
  ) => Promise<{ adapterId: string; harnessId: string; key: string } | undefined>
  /** True while the adapter credential is not revoked. Production supplies it. */
  isActive?: (adapterId: string) => boolean
  enroll: (
    action: AdapterEnrollAction,
    pairToken: string,
    transport: PanelTransport
  ) => Promise<{
    connection: { id: string; harnessId: string; label: string }
    reconnected: boolean
  }>
  setLive: (
    harnessId: string,
    fetch: (request: Request) => Promise<Response>,
    transport: PanelTransport
  ) => Promise<void>
  clearLive: (harnessId: string, fetch?: (request: Request) => Promise<Response>) => Promise<void>
  /**
   * Keep the machine or container an adapter reports. Optional so tests and
   * older embeddings can omit host tracking without breaking a session.
   */
  setHost?: (harnessId: string, host: AdapterHostIdentity) => Promise<void> | void
}

/**
 * Signs the relay grants a paired client presents on its next connection. The
 * relay transport supplies it from the same credentials the hub socket uses;
 * the local transport has none, so local sessions need no grant.
 */
export type AgentRelayGrants = {
  room: string
  agentToken: string
}

export type AgentPolicy = {
  /** Gate push actions while keeping stored subscriptions intact. */
  canPush?: () => boolean
  /** Gate client settings sync without deleting the stored namespace. */
  canSync?: () => boolean
}

export type AgentOptions = {
  /** The Clara API. Every browser request is routed through it. */
  api: ApiApp
  devices: DeviceRegistry
  info: AgentInfo
  send: (frame: WireFrame) => void
  push?: PushService
  sync?: ClientStorageStore
  policy?: AgentPolicy
  /** Shared traffic counters for the panel; absent in tests. */
  traffic?: TrafficMeter
  adapters?: AdapterSessionHandler
  /**
   * The engine bridge. `info` describes direct candidates and proxy support to
   * an adapter; `url` and `token` are the hub's own loopback access.
   */
  engine?: {
    info: () => AgentEngineInfo
    url: () => string
    token: () => string
  }
  /** Which transport this hub service serves, for the per-transport split. */
  transport?: PanelTransport
  /** The shared access authority; one instance serves every transport. */
  access?: AccessGate
  /** Per-transport limits when this agent creates its own gate. */
  limits?: AccessLimits
  log?: (message: string, detail?: unknown) => void
}

/**
 * One `Agent` instance serves every client attached to a single transport (the local WS
 * listener or the relay). Sessions are independent and keyed by the client's
 * random sid. The access gate owns identity, authorization, session binding,
 * revocation, and limits; this class only drives the E2EE session.
 */
export class Agent {
  private readonly sessions = new Map<string, Session>()
  /** Sid to connection id for a handshake that is still being established. */
  private readonly pendingPeers = new Map<string, string>()
  private readonly warnedHelloLimits = new Set<string>()
  private readonly sweepTimer: NodeJS.Timeout
  private readonly options: AgentOptions
  private readonly access: AccessGate
  private readonly defaultConnection: Connection
  private readonly unsubscribeRevoked: () => void
  private envelopeMode: AgentEnvelope = 'plain'
  private grantIssuer: AgentRelayGrants | undefined
  private warnedUnwrapped = false

  constructor(options: AgentOptions) {
    this.options = options
    this.access =
      options.access ??
      new HubAccessGate({
        devices: options.devices,
        ...(options.adapters ? { adapters: options.adapters } : {}),
        ...(options.limits ? { limits: options.limits } : {}),
        ...(options.log ? { log: options.log } : {}),
        ...(options.traffic ? { onLimited: () => options.traffic?.recordError('limited') } : {}),
      })
    const transport = options.transport ?? 'local'
    this.defaultConnection = {
      id: 'local-default',
      transport,
      hints: {},
      send: (frame) => options.send(frame),
      close: () => undefined,
    }
    this.unsubscribeRevoked = this.access.onRevoked((kind, id) => this.abortIdentity(kind, id))
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_MS)
    this.sweepTimer.unref()
  }

  /**
   * Select the wire envelope. The relay wraps every client frame in a route
   * frame that names the sending socket, so sessions can be bound to a peer.
   * The local transport keeps speaking bare frames.
   */
  setEnvelope(mode: AgentEnvelope): void {
    this.envelopeMode = mode
  }

  /**
   * Supply the relay credentials used to sign device and adapter grants. The
   * relay client calls this with the room and agent token it connects with.
   */
  setGrantIssuer(issuer: AgentRelayGrants | undefined): void {
    this.grantIssuer = issuer
  }

  /**
   * Handle one frame from a transport connection. A transport may pass the
   * connection explicitly; the relay path also keeps a compatibility fallback
   * for tests and older embeddings that hand the agent a route envelope.
   */
  handleMessage(raw: string | Uint8Array | ArrayBuffer, connection?: Connection): void {
    let text: string
    try {
      text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw)
    } catch {
      return
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      this.options.traffic?.recordError('dropped')
      return
    }

    let source = connection
    if (!source) {
      if (this.envelopeMode === 'relay') {
        if (!isRouteFrameV3(parsed)) {
          // A route frame without the verified grant id is a protocol error:
          // an older Worker cannot prove who opened the socket. Anything else
          // is an unwrapped frame from an outdated relay.
          if (isRouteShaped(parsed)) {
            this.options.traffic?.recordError('dropped')
            return
          }
          if (!this.warnedUnwrapped) {
            this.warnedUnwrapped = true
            this.options.log?.('ignored an unwrapped relay frame; the relay is outdated')
          }
          return
        }
        const route = parsed
        try {
          text = route.b ? new TextDecoder().decode(base64UrlToBytes(route.m)) : route.m
          parsed = JSON.parse(text)
        } catch {
          this.options.traffic?.recordError('dropped')
          return
        }
        source = this.connectionForRelay(route.p, route.i)
      } else {
        source = this.defaultConnection
      }
    }

    const bytes = Buffer.byteLength(text)

    if (isClientHelloFrameV4(parsed)) {
      this.options.traffic?.recordInbound(bytes, this.transport)
      const hello = parsed
      void this.handleHello(hello, source).catch((cause) => {
        this.options.log?.('handshake failed', cause)
        this.sendError(source, hello.sid, 'invalid_device', 'Could not start the session')
      })
      return
    }

    const frame = parseWireFrame(parsed)
    if (!frame) {
      this.options.traffic?.recordError('dropped')
      return
    }

    this.options.traffic?.recordInbound(bytes, this.transport)

    if (frame.t === 'hello') {
      // The hub speaks handshake v4 only; a v3-style hello has no ephemeral
      // point to derive a forward-secret session from.
      this.options.traffic?.recordError('dropped')
      return
    }
    if (isSealedFrame(frame)) {
      const session = this.sessions.get(frame.sid)
      if (!session) {
        // A sealed frame for a session this instance does not hold is either a
        // stale client or someone probing with a guessed session id.
        this.options.traffic?.recordError('orphan')
        return
      }
      try {
        this.access.assertSessionOwner(source, frame.sid)
      } catch {
        // The relay or a local socket told us who sent this frame. Serving it
        // would let any peer replay garbage into another peer's session.
        this.options.traffic?.recordError('misrouted')
        this.options.log?.(
          'dropped a frame from another connection',
          `sid=${frame.sid} grant=${session.grantId ?? 'none'}`
        )
        return
      }
      const admission = this.access.admitFrame(source, session.identity, bytes)
      if (!admission.ok) {
        this.options.log?.(
          'refused a frame above the access limit',
          `sid=${session.sid} kind=${session.kind} transport=${this.transport} size=${bytes} ` +
            `reason=${admission.reason} frames=${Math.floor(admission.frames)} ` +
            `available_bytes=${Math.floor(admission.availableBytes)}`
        )
        if (admission.reason === 'size') {
          this.failSession(
            session,
            'frame_too_large',
            'The hub refused a frame above the frame size limit'
          )
        } else {
          this.failSession(session, 'rate_limited', 'The hub rate limit refused this frame')
        }
        return
      }
      if (this.monitoring) session.bytesIn += bytes
      // AES-GCM is asynchronous, so decryption can finish out of order. Keep
      // every frame in arrival order for this session; otherwise an adapter's
      // `end` can overtake its `response` and leave the request pending.
      session.receiveChain = session.receiveChain
        .then(() => this.handleSealed(session, frame))
        .catch((cause) => {
          this.options.log?.('could not process a client frame', cause)
        })
    }
  }

  reset(): void {
    // Go through closeSession so adapter sessions also clear their live fetch.
    // Leaving a stale fetch behind makes every later harness request hang.
    for (const session of [...this.sessions.values()]) this.closeSession(session)
    this.pendingPeers.clear()
  }

  /**
   * Drop one session when its transport socket closes. The local listener owns
   * one client per socket, so this clears the adapter's online state promptly
   * instead of waiting for the idle sweep.
   */
  disconnect(sid: string): void {
    const session = this.sessions.get(sid)
    if (session) this.closeSession(session)
  }

  /** Release every session owned by a closed transport connection. */
  releaseConnection(connection: Connection): void {
    for (const session of [...this.sessions.values()]) {
      if (session.connection.id === connection.id) this.closeSession(session)
    }
    for (const [sid, connectionId] of this.pendingPeers) {
      if (connectionId === connection.id) this.pendingPeers.delete(sid)
    }
    this.access.releaseConnection(connection)
  }

  close(): void {
    clearInterval(this.sweepTimer)
    this.unsubscribeRevoked()
    this.reset()
  }

  get sessionCount(): number {
    return this.sessions.size
  }

  /**
   * Read-only view of the live E2EE sessions. Keys and replay state stay inside
   * the instance; only display metadata is exposed to the local panel.
   */
  getSnapshot(now = Date.now()): AgentSessionInfo[] {
    const sessions: AgentSessionInfo[] = []
    for (const session of this.sessions.values()) {
      const presence = session.presence
      const presenceActive = presence !== undefined && now - presence.at <= PRESENCE_TTL_MS
      sessions.push({
        sid: session.sid,
        kind: session.kind,
        ...(session.deviceId ? { deviceId: session.deviceId } : {}),
        ...(session.deviceLabel ? { deviceLabel: session.deviceLabel } : {}),
        ...(session.adapterId ? { adapterId: session.adapterId } : {}),
        ...(session.harnessId ? { harnessId: session.harnessId } : {}),
        connectedAt: session.connectedAt,
        lastSeen: session.lastSeen,
        requests: session.requests.size,
        bytesIn: session.bytesIn,
        bytesOut: session.bytesOut,
        requestsTotal: session.requestsTotal,
        ...(presence?.deviceClass ? { deviceClass: presence.deviceClass } : {}),
        ...(presence ? { presenceAt: presence.at } : {}),
        holdPhone: presenceActive && presence.holdPhone,
      })
    }
    return sessions.sort((left, right) => left.connectedAt - right.connectedAt)
  }

  private get transport(): PanelTransport {
    return this.options.transport ?? 'local'
  }

  private get monitoring(): boolean {
    return this.options.traffic?.enabled ?? false
  }

  /**
   * True while a desktop client reports that it is visible and recently used.
   * Mobile pushes are held during that window so a desk user is not alerted on
   * both devices.
   */
  deskHoldActive(now = Date.now()): boolean {
    for (const session of this.sessions.values()) {
      const presence = session.presence
      if (!presence || presence.deviceClass !== 'desktop' || !presence.holdPhone) continue
      if (now - presence.at > PRESENCE_TTL_MS) continue
      return true
    }
    return false
  }

  private async handleHello(frame: ClientHelloFrameV4, connection: Connection): Promise<void> {
    const { sid } = frame

    if (!this.access.admitHello(connection)) {
      if (!this.warnedHelloLimits.has(connection.id)) {
        this.warnedHelloLimits.add(connection.id)
        this.options.log?.(
          'dropped hellos above the connection limit',
          `connection=${connection.id}`
        )
      }
      this.sendError(connection, sid, 'not_allowed', 'Too many handshake attempts; retry shortly')
      return
    }

    const existing = this.sessions.get(sid)
    if (existing) {
      try {
        this.access.assertSessionOwner(connection, sid)
      } catch {
        // A hello that reuses another connection's sid is an attempted
        // takeover. Drop the hello and leave the live session untouched.
        this.options.log?.(
          'dropped a hello from another connection',
          `sid=${sid} grant=${connection.hints.grantId ?? 'none'}`
        )
        return
      }
      this.closeSession(existing)
    } else {
      // In-flight handshakes are reservations: counting them here stops two
      // racing hellos from both passing the cap and creating the 65th session.
      if (this.pendingPeers.size >= MAX_PENDING_PEERS && !this.pendingPeers.has(sid)) {
        this.options.log?.('refused a hello at the pending handshake limit', `sid=${sid}`)
        return
      }
      if (this.sessions.size + this.pendingPeers.size >= this.access.limits.maxSessions) {
        // `device_limit` is a credential-dead code (the device registry is
        // full), so a transient hub capacity refusal must use `not_allowed`
        // to let the browser reconnect with backoff.
        this.sendError(
          connection,
          sid,
          'not_allowed',
          'The hub is at its session limit; retry shortly'
        )
        return
      }
      // Refuse a different connection while the first handshake is in flight.
      const pending = this.pendingPeers.get(sid)
      if (pending !== undefined && pending !== connection.id) {
        this.options.log?.(
          'dropped a hello from another connection',
          `sid=${sid} grant=${connection.hints.grantId ?? 'none'}`
        )
        return
      }
    }

    this.pendingPeers.set(sid, connection.id)
    try {
      await this.establishSession(frame, connection)
    } finally {
      this.pendingPeers.delete(sid)
    }
  }

  private async establishSession(frame: ClientHelloFrameV4, connection: Connection): Promise<void> {
    const { sid, nonce: clientNonce, eph } = frame

    let credential: PeerCredential
    try {
      credential = await this.access.authenticate(connection, frame)
    } catch (cause) {
      if (cause instanceof AccessError) {
        this.sendError(connection, sid, cause.code, cause.message)
        return
      }
      throw cause
    }
    if (!this.access.admitIdentityHello(credential.identity)) {
      this.options.log?.('dropped hellos above the identity limit', `id=${credential.identity.id}`)
      this.sendError(connection, sid, 'not_allowed', 'Too many handshake attempts; retry shortly')
      return
    }

    const isAdapter = credential.identity.kind === 'adapter'
    const kind = credential.identity.session
    const identity = credential.identity
    const baseKey = credential.staticKey
    const deviceId = kind === 'device' ? identity.id : undefined
    const deviceLabel = credential.deviceLabel
    const enrollId = credential.enrollId
    const pairToken = credential.pairToken
    const adapterId = credential.adapterId
    const harnessId = credential.harnessId

    const agentNonce = bytesToBase64Url(randomBytes(16))
    let keys: V4SessionKeys
    let mac: string
    let agentEphemeral: string
    try {
      const ephemeral = await generateEphemeralKeyPair()
      agentEphemeral = ephemeral.publicKey
      const material = await deriveV4SessionKeys({
        staticKey: baseKey,
        sid,
        nonceC: clientNonce,
        nonceS: agentNonce,
        ephC: eph,
        ephS: ephemeral.publicKey,
        privateKey: ephemeral.privateKey,
        peerPublicKey: eph,
      })
      keys = material.keys
      mac = material.mac
    } catch (cause) {
      this.options.traffic?.recordError('handshake')
      this.options.log?.('handshake failed', cause)
      return
    }

    try {
      this.access.bindSession(identity, connection, sid)
    } catch (cause) {
      if (cause instanceof AccessError) {
        this.sendError(connection, sid, cause.code, cause.message)
        return
      }
      throw cause
    }

    const session: Session = {
      sid,
      kind,
      identity,
      connection,
      ...(connection.hints.grantId ? { grantId: connection.hints.grantId } : {}),
      ...(deviceId ? { deviceId } : {}),
      ...(deviceLabel ? { deviceLabel } : {}),
      ...(enrollId ? { enrollId } : {}),
      ...(pairToken ? { pairToken } : {}),
      ...(adapterId ? { adapterId } : {}),
      ...(harnessId ? { harnessId } : {}),
      ...(isAdapter ? { isAdapter: true } : {}),
      keys,
      sendSeq: 0,
      receive: new ReplayGuard(),
      connectedAt: Date.now(),
      lastSeen: Date.now(),
      sendChain: Promise.resolve(),
      receiveChain: Promise.resolve(),
      requests: new Map(),
      engineRequests: new Map(),
      bytesIn: 0,
      bytesOut: 0,
      requestsTotal: 0,
    }
    this.sessions.set(sid, session)
    this.options.traffic?.recordSessionOpened()

    if (deviceId) this.options.devices.touchDevice(deviceId, { transport: this.transport })

    if (kind === 'adapter' && harnessId) {
      session.adapterBridge = new AdapterConnectionBridge((payload) =>
        this.enqueue(session, payload)
      )
    }

    const hubHello: HubHelloFrameV4 = {
      t: 'hello',
      v: PROTOCOL_VERSION,
      sid,
      nonce: agentNonce,
      role: 'agent',
      eph: agentEphemeral,
      mac,
    }
    this.transmit(undefined, hubHello, connection)

    // An enrollment session has no device or adapter identity yet, so its
    // `ready` carries no grant; the enrollment response delivers the first one.
    const relayGrant =
      kind === 'enroll'
        ? undefined
        : await this.issueRelayGrant(identity.id, kind === 'adapter' ? 'adapter' : 'device')
    this.enqueue(session, {
      type: 'ready',
      agent: this.agentInfoFor(session),
      ...(relayGrant ? { relayGrant } : {}),
    })
    if (kind === 'adapter' && harnessId && session.adapterBridge) {
      const fetch = (request: Request) => session.adapterBridge!.fetch(request)
      session.adapterFetch = fetch
      await this.options.adapters?.setLive(harnessId, fetch, this.transport)
    }
    if (kind === 'adapter' && adapterId) this.closeStaleAdapterSessions(sid, adapterId)
  }

  private async handleSealed(
    session: Session,
    frame: Extract<WireFrame, { t: 'sealed' }>
  ): Promise<void> {
    // A queued frame can outlive a session that an earlier frame closed.
    if (this.sessions.get(session.sid) !== session) return
    session.lastSeen = Date.now()

    try {
      session.receive.check(frame.seq)
    } catch (cause) {
      this.options.traffic?.recordError('crypto')
      this.options.log?.('rejected an out-of-order frame', cause)
      // Tell the adapter to reconnect instead of leaving its socket open with
      // a session the hub already dropped.
      this.failSession(session, 'protocol_error', 'The adapter frame sequence was invalid')
      return
    }

    let plaintext: Uint8Array<ArrayBuffer>
    try {
      plaintext = await open(
        session.keys.c2s,
        { sid: session.sid, direction: 'c2s', seq: frame.seq },
        frame
      )
    } catch (cause) {
      this.options.traffic?.recordError('crypto')
      this.options.log?.('could not decrypt a client frame', cause)
      this.failSession(session, 'protocol_error', 'The adapter frame could not be decrypted')
      return
    }

    if (plaintext.byteLength > MAX_PAYLOAD_BYTES) {
      this.options.traffic?.recordError('dropped')
      this.failSession(session, 'protocol_error', 'The adapter frame was too large')
      return
    }

    let payload: unknown
    try {
      payload = JSON.parse(new TextDecoder().decode(plaintext))
    } catch {
      this.options.traffic?.recordError('dropped')
      return
    }
    if (!isClaraPayload(payload)) {
      this.options.traffic?.recordError('dropped')
      return
    }
    this.handlePayload(session, payload)
  }

  private handlePayload(session: Session, payload: ClaraPayload): void {
    const decision = this.access.authorize(session.identity, payload.type)
    if (!decision.ok) {
      this.rejectSession(session, decision.code, decision.message)
      return
    }

    if (session.kind === 'adapter') {
      switch (payload.type) {
        case 'adapter.response':
        case 'adapter.chunk':
        case 'adapter.end':
        case 'adapter.error':
          session.adapterBridge?.handleState(payload)
          return
        case 'engine.request':
          this.startEngineRequest(session, payload)
          return
        case 'engine.abort':
          session.engineRequests.get(payload.id)?.abort()
          return
        case 'ready.ack': {
          const setHost = this.options.adapters?.setHost
          if (session.harnessId && payload.host && setHost) {
            Promise.resolve(setHost(session.harnessId, payload.host)).catch((cause) => {
              this.options.log?.('could not store the adapter host report', cause)
            })
          }
          return
        }
        case 'pong':
          return
        case 'ping':
          this.enqueue(session, { type: 'pong', at: payload.at })
          return
        default:
          this.rejectSession(
            session,
            'not_allowed',
            'Adapter sessions cannot issue browser actions'
          )
          return
      }
    }

    if (session.kind === 'enroll') {
      switch (payload.type) {
        case 'ready.ack':
        case 'pong':
          return
        case 'ping':
          this.recordPresence(session, payload.presence)
          this.enqueue(session, { type: 'pong', at: payload.at })
          return
        case 'device.enroll':
          void this.handleDeviceEnroll(session, payload)
          return
        case 'adapter.enroll':
          if (session.isAdapter) void this.handleAdapterEnroll(session, payload)
          else this.rejectSession(session, 'not_allowed', 'This is a browser pairing code')
          return
        default:
          this.rejectSession(session, 'not_allowed', 'Enrollment sessions cannot issue requests')
          return
      }
    }

    switch (payload.type) {
      case 'device.enroll':
        this.rejectSession(session, 'not_allowed', 'This device is already enrolled')
        return
      case 'adapter.enroll':
        this.rejectSession(session, 'not_allowed', 'This session is already enrolled')
        return
      case 'ready.ack':
        return
      case 'ping':
        this.recordPresence(session, payload.presence)
        this.enqueue(session, { type: 'pong', at: payload.at })
        return
      case 'pong':
        return
      case 'http.abort':
        session.requests.get(payload.id)?.abort()
        return
      case 'engine.abort':
      case 'engine.request':
        this.rejectSession(
          session,
          'not_allowed',
          'Only a harness adapter can use the engine bridge'
        )
        return
      case 'http.request':
        this.startRequest(session, payload)
        return
      case 'push.subscribe':
        void this.handlePushSubscribe(session, payload)
        return
      case 'push.unsubscribe':
        void this.handlePushUnsubscribe(session, payload)
        return
      case 'push.test':
        void this.handlePushTest(session, payload)
        return
      case 'sync.check':
        void this.handleSyncCheck(session, payload)
        return
      case 'sync.pull':
        void this.handleSyncPull(session, payload)
        return
      case 'sync.push':
        void this.handleSyncPush(session, payload)
        return
      default:
        return
    }
  }

  private async handleAdapterEnroll(session: Session, action: AdapterEnrollAction): Promise<void> {
    if (!session.enrollId || !this.options.adapters) {
      this.rejectSession(session, 'not_allowed', 'This session cannot enroll an adapter')
      return
    }
    try {
      const result = await this.options.adapters.enroll(
        action,
        session.pairToken ?? '',
        this.transport
      )
      // The adapter must reconnect under its stable credential id, so the first
      // adapter grant is signed for that id and delivered here.
      const relayGrant = await this.issueRelayGrant(action.credentialId, 'adapter')
      this.enqueue(session, {
        type: 'adapter.enrolled',
        connectionId: result.connection.id,
        harnessId: result.connection.harnessId,
        label: result.connection.label,
        reconnected: result.reconnected,
        ...(relayGrant ? { relayGrant } : {}),
      })
      this.closeAfterSend(session)
    } catch (cause) {
      this.sendError(
        session.connection,
        session.sid,
        'invalid_device',
        cause instanceof Error ? cause.message : 'Could not enroll this adapter'
      )
      this.closeSession(session)
    }
  }

  private async handleDeviceEnroll(session: Session, action: DeviceEnrollAction): Promise<void> {
    if (!session.enrollId) {
      this.rejectSession(session, 'not_allowed', 'This session cannot enroll a device')
      return
    }

    try {
      const device = await this.options.devices.enrollDevice({
        pairingTokenId: session.enrollId,
        deviceId: action.deviceId,
        key: action.key,
        label: action.label ?? 'Unnamed device',
        transport: this.transport,
        ...(session.presence?.deviceClass ? { deviceClass: session.presence.deviceClass } : {}),
      })
      // The browser reconnects as this device id, which no longer matches the
      // enrollment grant, so hand it the first device grant before closing.
      const relayGrant = await this.issueRelayGrant(device.id)
      this.enqueue(session, {
        type: 'device.enrolled',
        deviceId: device.id,
        fingerprint: device.fingerprint,
        label: device.label,
        ...(relayGrant ? { relayGrant } : {}),
      })
      // The enrollment session exists only to deliver this response. Retire it
      // once the frame is flushed so the panel never reports it as a live client.
      this.closeAfterSend(session)
    } catch (cause) {
      if (cause instanceof DeviceStoreError) {
        this.sendError(
          session.connection,
          session.sid,
          toDeviceErrorCode(cause.code),
          cause.message
        )
        this.closeSession(session)
        return
      }
      this.options.traffic?.recordError('handshake')
      this.options.log?.('could not enroll a device', cause)
      this.sendError(
        session.connection,
        session.sid,
        'invalid_device',
        'Could not enroll this device'
      )
      this.closeSession(session)
    }
  }

  private rejectSession(session: Session, code: DeviceErrorCode, message: string): void {
    this.sendError(session.connection, session.sid, code, message)
    this.closeSession(session)
  }

  /**
   * Drop a session after a protocol failure and tell the peer why. An adapter
   * must reconnect after a bad frame; leaving its socket open makes every
   * later request hang against a session the hub no longer holds.
   */
  private failSession(session: Session, code: DeviceErrorCode, message: string): void {
    if (this.sessions.get(session.sid) !== session) return
    this.sendError(session.connection, session.sid, code, message)
    this.closeSession(session)
  }

  /**
   * An adapter reconnects with a fresh sid. Retire any older live session for
   * the same adapter identity so a flap loop cannot accumulate sessions or
   * leave the harness bound to a dead fetch.
   */
  private closeStaleAdapterSessions(sid: string, adapterId: string): void {
    for (const other of [...this.sessions.values()]) {
      if (other.sid === sid || other.kind !== 'adapter' || other.adapterId !== adapterId) continue
      this.closeSession(other)
    }
  }

  /**
   * Drop one live session, aborting its in-flight requests and recording the
   * close exactly once. The identity check keeps a late callback from deleting
   * a newer session that reused the same sid.
   */
  private closeSession(session: Session): void {
    if (this.sessions.get(session.sid) !== session) return
    this.sessions.delete(session.sid)
    this.access.releaseSession(session.sid)
    this.abortSession(session)
    if (session.kind === 'adapter' && session.harnessId && session.adapterFetch) {
      void this.options.adapters?.clearLive(session.harnessId, session.adapterFetch)
    }
    this.options.traffic?.recordSessionClosed()
  }

  /**
   * Finish a session after its queued frames have been sealed and sent. Used by
   * enrollment, which only exists to deliver the `device.enrolled` response.
   */
  private closeAfterSend(session: Session): void {
    const pending = session.sendChain
    void pending.then(() => this.closeSession(session))
  }

  /**
   * Sign a fresh relay grant for a device or adapter identity. A long-lived
   * grant is refreshed on every accepted connect; without relay credentials
   * (the local transport) there is nothing to sign.
   */
  private async issueRelayGrant(
    id: string | undefined,
    kind: RelayGrantKind = 'device'
  ): Promise<RelayGrantState | undefined> {
    const issuer = this.grantIssuer
    if (!issuer || !id || !issuer.agentToken) return undefined
    try {
      return await createRelayGrant({
        room: issuer.room,
        id,
        agentToken: issuer.agentToken,
        ttlSeconds: DEVICE_GRANT_TTL_SECONDS,
        kind,
      })
    } catch (cause) {
      this.options.log?.('could not sign a relay grant', cause)
      return undefined
    }
  }

  private sendError(
    connection: Connection,
    sid: string,
    code: DeviceErrorCode,
    message: string
  ): void {
    this.options.traffic?.recordError('handshake')
    this.transmit(
      undefined,
      {
        t: 'error',
        v: PROTOCOL_VERSION,
        sid,
        code,
        message,
      },
      connection
    )
  }

  /** Drop every live session for one device, used after the panel revokes it. */
  abortDevice(deviceId: string): void {
    this.abortIdentity('client', deviceId)
  }

  /** Drop every live session for one adapter identity. */
  abortAdapter(adapterId: string): void {
    this.abortIdentity('adapter', adapterId)
  }

  private abortIdentity(kind: PeerIdentity['kind'], id: string): void {
    for (const session of [...this.sessions.values()]) {
      if (session.identity.kind !== kind || session.identity.id !== id) continue
      this.failSession(session, 'revoked_device', 'This credential has been revoked')
    }
  }

  private recordPresence(session: Session, value: unknown): void {
    if (!value || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    const deviceClass = record.deviceClass
    if (deviceClass !== 'desktop' && deviceClass !== 'mobile') return
    session.presence = {
      at: Date.now(),
      deviceClass,
      holdPhone: record.holdPhone === true,
    }
    if (session.deviceId) {
      this.options.devices.touchDevice(session.deviceId, {
        transport: this.transport,
        deviceClass,
      })
    }
  }

  private async handlePushSubscribe(session: Session, action: PushSubscribeAction): Promise<void> {
    if (!this.canPush()) {
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: false,
        error: 'Push notifications are disabled by an admin setting',
      })
      return
    }

    const push = this.options.push
    const endpoint = action.subscription?.endpoint
    if (!push) {
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: false,
        endpoint: typeof endpoint === 'string' ? endpoint : undefined,
        error: 'Push notifications are not available on this server',
      })
      return
    }

    try {
      const result = push.subscribe(action.subscription, {
        userAgent: action.userAgent,
        deviceClass: action.deviceClass,
        ...(typeof action.orchestrationOptIn === 'boolean'
          ? { orchestrationOptIn: action.orchestrationOptIn }
          : {}),
        ...(session.deviceId ? { deviceId: session.deviceId } : {}),
      })
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: true,
        endpoint: result.endpoint,
        count: result.count,
      })
    } catch (cause) {
      this.options.log?.('could not save a push subscription', cause)
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: false,
        endpoint: typeof endpoint === 'string' ? endpoint : undefined,
        error: errorMessage(cause),
      })
    }
  }

  private async handlePushUnsubscribe(
    session: Session,
    action: PushUnsubscribeAction
  ): Promise<void> {
    if (!this.canPush()) {
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: false,
        endpoint: typeof action.endpoint === 'string' ? action.endpoint : undefined,
        error: 'Push notifications are disabled by an admin setting',
      })
      return
    }

    const push = this.options.push
    if (!push || typeof action.endpoint !== 'string') {
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: false,
        endpoint: typeof action.endpoint === 'string' ? action.endpoint : undefined,
        error: push ? 'The push endpoint is invalid' : 'Push notifications are not available',
      })
      return
    }

    try {
      const result = push.unsubscribe(action.endpoint)
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: false,
        endpoint: action.endpoint,
        count: result.count,
      })
    } catch (cause) {
      this.options.log?.('could not remove a push subscription', cause)
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: true,
        endpoint: action.endpoint,
        error: errorMessage(cause),
      })
    }
  }

  private async handlePushTest(session: Session, action: PushTestAction): Promise<void> {
    if (!this.canPush()) {
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: false,
        endpoint: action.endpoint,
        tested: true,
        error: 'Push notifications are disabled by an admin setting',
      })
      return
    }

    const push = this.options.push
    if (!push) {
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: false,
        error: 'Push notifications are not available on this server',
      })
      return
    }

    const isSubscribed = () => (action.endpoint ? push.has(action.endpoint) : push.count > 0)

    try {
      const result = await push.test(action.endpoint)
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: isSubscribed(),
        endpoint: action.endpoint,
        count: result.count,
        tested: true,
      })
    } catch (cause) {
      this.options.log?.('could not send a test push', cause)
      this.enqueue(session, {
        type: 'push.status',
        id: action.id,
        subscribed: isSubscribed(),
        endpoint: action.endpoint,
        tested: true,
        error: errorMessage(cause),
      })
    }
  }

  private handleSyncCheck(session: Session, action: SyncCheckAction): void {
    const sync = this.options.sync
    const id = typeof action.id === 'string' ? action.id : ''
    if (!sync) {
      this.enqueue(session, {
        type: 'sync.error',
        id,
        code: 'storage',
        message: 'Client sync storage is not available on this hub',
      })
      return
    }
    if (!this.canSync()) {
      this.enqueueSyncDisabled(session, id)
      return
    }

    this.enqueueSyncCheckResult(session, id, sync.check(action.namespace))
  }

  private handleSyncPull(session: Session, action: SyncPullAction): void {
    const sync = this.options.sync
    const id = typeof action.id === 'string' ? action.id : ''
    if (!sync) {
      this.enqueue(session, {
        type: 'sync.error',
        id,
        code: 'storage',
        message: 'Client sync storage is not available on this hub',
      })
      return
    }
    if (!this.canSync()) {
      this.enqueueSyncDisabled(session, id)
      return
    }

    const result = sync.pull(action.namespace)
    this.enqueueSyncResult(session, id, result)
  }

  private handleSyncPush(session: Session, action: SyncPushAction): void {
    const sync = this.options.sync
    const id = typeof action.id === 'string' ? action.id : ''
    if (!sync) {
      this.enqueue(session, {
        type: 'sync.error',
        id,
        code: 'storage',
        message: 'Client sync storage is not available on this hub',
      })
      return
    }
    if (!this.canSync()) {
      this.enqueueSyncDisabled(session, id)
      return
    }

    const result = sync.push(action, session.sid)
    this.enqueueSyncResult(session, id, result)
  }

  private enqueueSyncCheckResult(session: Session, id: string, result: SyncCheckResult): void {
    if (result.ok) {
      this.enqueue(session, {
        type: 'sync.revision',
        id,
        namespace: result.namespace,
        revision: result.revision,
      })
      return
    }

    this.enqueue(session, {
      type: 'sync.error',
      id,
      code: result.code,
      message: result.message,
      ...(result.namespace ? { namespace: result.namespace } : {}),
      ...(result.snapshot
        ? { revision: result.snapshot.revision, entries: result.snapshot.entries }
        : {}),
    })
  }

  private enqueueSyncDisabled(session: Session, id: string): void {
    this.enqueue(session, {
      type: 'sync.error',
      id,
      code: 'disabled',
      message: 'Client settings sync is disabled by an admin setting',
    })
  }

  private enqueueSyncResult(session: Session, id: string, result: SyncResult): void {
    if (result.ok) {
      this.enqueue(session, {
        type: 'sync.snapshot',
        id,
        namespace: result.snapshot.namespace,
        revision: result.snapshot.revision,
        entries: result.snapshot.entries,
      })
      return
    }

    this.enqueue(session, {
      type: 'sync.error',
      id,
      code: result.code,
      message: result.message,
      ...(result.namespace ? { namespace: result.namespace } : {}),
      ...(result.snapshot
        ? { revision: result.snapshot.revision, entries: result.snapshot.entries }
        : {}),
    })
  }

  private canPush(): boolean {
    return this.options.policy?.canPush?.() ?? true
  }

  private canSync(): boolean {
    return this.options.policy?.canSync?.() ?? true
  }

  /**
   * The hub description one session may see. Adapters get the controller-side
   * endpoints so an adapter-only machine can show where the services run;
   * browser clients do not need them.
   */
  private agentInfoFor(session: Session): AgentInfo {
    const info = { ...this.options.info }
    if (session.kind === 'adapter') {
      const engine = this.options.engine?.info()
      if (engine) info.engine = engine
      return info
    }
    delete info.endpoints
    delete info.engine
    return info
  }

  /** Tell every connected client that the hub info changed. */
  broadcastAgentInfo(): void {
    if (this.sessions.size === 0) return
    for (const session of this.sessions.values()) {
      this.enqueue(session, {
        type: 'agent.status',
        online: true,
        agent: this.agentInfoFor(session),
      })
    }
  }

  /** Send one state to every connected client on this transport. */
  broadcastState(payload: ClaraState): void {
    if (this.sessions.size === 0) return
    for (const session of this.sessions.values()) this.enqueue(session, payload)
  }

  /**
   * Send one state only to authenticated device/client sessions and return the
   * number of sessions targeted. Adapter and enrollment sessions are excluded.
   */
  broadcastClientState(payload: ClaraState): number {
    let targeted = 0
    for (const session of this.sessions.values()) {
      if (session.kind !== 'device') continue
      this.enqueue(session, payload)
      targeted += 1
    }
    return targeted
  }

  private startEngineRequest(session: Session, action: EngineRequestAction): void {
    if (typeof action.id !== 'string' || action.id.length === 0 || action.id.length > 128) return
    if (session.engineRequests.has(action.id)) return
    if (!action.path.startsWith('/v1/')) {
      this.enqueue(session, {
        type: 'engine.error',
        id: action.id,
        code: 'not_found',
        message: 'Unknown engine endpoint',
      })
      return
    }
    const engine = this.options.engine
    if (!engine) {
      this.enqueue(session, {
        type: 'engine.error',
        id: action.id,
        code: 'engine_unavailable',
        message: 'The hub has no engine bridge configured',
      })
      return
    }
    const info = engine.info()
    if (!info.enabled || !info.proxy) {
      this.enqueue(session, {
        type: 'engine.error',
        id: action.id,
        code: 'engine_unavailable',
        message: info.enabled
          ? 'This adapter session cannot proxy engine requests'
          : 'Clara orchestration is not running',
      })
      return
    }
    if (session.engineRequests.size >= MAX_REQUESTS_PER_SESSION) {
      this.enqueue(session, {
        type: 'engine.error',
        id: action.id,
        code: 'too_many_requests',
        message: 'Too many concurrent engine requests in this session',
      })
      return
    }
    if (!this.access.beginRequest(session.identity)) {
      this.enqueue(session, {
        type: 'engine.error',
        id: action.id,
        code: 'too_many_requests',
        message: 'Too many concurrent requests for this identity',
      })
      return
    }
    const controller = new AbortController()
    session.engineRequests.set(action.id, controller)
    this.options.traffic?.recordRequest(this.transport)
    if (this.monitoring) session.requestsTotal += 1
    void this.runEngineRequest(session, action, controller)
  }

  private async runEngineRequest(
    session: Session,
    action: EngineRequestAction,
    controller: AbortController
  ): Promise<void> {
    try {
      const engine = this.options.engine
      if (!engine) throw new Error('The hub has no engine bridge configured')
      const url = new URL(`${action.path}${action.search ?? ''}`, engine.url())
      const headers = new Headers(action.headers)
      headers.delete('authorization')
      headers.delete('host')
      headers.delete('content-length')
      headers.set('authorization', `Bearer ${engine.token()}`)
      const response = await fetch(url, {
        method: action.method,
        headers,
        ...(action.body === undefined ? {} : { body: action.body }),
        signal: controller.signal,
      })
      this.enqueue(session, {
        type: 'engine.response',
        id: action.id,
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders(response.headers),
      })
      if (response.body) {
        const reader = response.body.getReader()
        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            for (const chunk of splitChunks(value)) {
              this.enqueue(session, {
                type: 'engine.chunk',
                id: action.id,
                data: bytesToBase64Url(chunk),
              })
            }
          }
        } finally {
          reader.releaseLock()
        }
      }
      this.enqueue(session, { type: 'engine.end', id: action.id })
    } catch (cause) {
      const aborted = controller.signal.aborted
      this.enqueue(session, {
        type: 'engine.error',
        id: action.id,
        code: aborted ? 'aborted' : 'engine_error',
        message: aborted ? 'Request aborted' : errorMessage(cause),
      })
    } finally {
      session.engineRequests.delete(action.id)
      this.access.endRequest(session.identity)
    }
  }

  private startRequest(session: Session, action: HttpRequestAction): void {
    if (typeof action.id !== 'string' || action.id.length === 0 || action.id.length > 128) return
    if (session.requests.has(action.id)) return

    if (!action.path.startsWith('/v1/')) {
      this.respondJsonError(
        session,
        action.id,
        404,
        'Not Found',
        'not_found',
        'Unknown API endpoint'
      )
      return
    }

    if (session.requests.size >= MAX_REQUESTS_PER_SESSION) {
      this.options.traffic?.recordError('limited')
      this.options.log?.(`request limit reached (${MAX_REQUESTS_PER_SESSION})`, {
        sid: session.sid,
        method: action.method,
        path: action.path,
      })
      this.enqueue(session, {
        type: 'http.error',
        id: action.id,
        code: 'too_many_requests',
        message: 'Too many concurrent requests in this session',
      })
      return
    }

    if (!this.access.beginRequest(session.identity)) {
      this.options.traffic?.recordError('limited')
      this.enqueue(session, {
        type: 'http.error',
        id: action.id,
        code: 'too_many_requests',
        message: 'Too many concurrent requests for this identity',
      })
      return
    }

    const controller = new AbortController()
    session.requests.set(action.id, controller)
    this.options.traffic?.recordRequest(this.transport)
    if (this.monitoring) session.requestsTotal += 1
    void this.runRequest(session, action, controller)
  }

  private respondJsonError(
    session: Session,
    id: string,
    status: number,
    statusText: string,
    code: string,
    message: string
  ): void {
    const body = utf8(JSON.stringify({ error: { code, message } }))
    this.enqueue(session, {
      type: 'http.response',
      id,
      status,
      statusText,
      headers: { 'content-type': 'application/json' },
    })
    this.enqueue(session, { type: 'http.chunk', id, data: bytesToBase64Url(body) })
    this.enqueue(session, { type: 'http.end', id })
  }

  private async runRequest(
    session: Session,
    action: HttpRequestAction,
    controller: AbortController
  ): Promise<void> {
    try {
      const response = await this.options.api.fetch(toRequest(action, controller.signal))
      this.enqueue(session, {
        type: 'http.response',
        id: action.id,
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders(response.headers),
      })

      if (response.body) {
        const reader = response.body.getReader()
        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            for (const chunk of splitChunks(value)) {
              this.enqueue(session, {
                type: 'http.chunk',
                id: action.id,
                data: bytesToBase64Url(chunk),
              })
            }
          }
        } finally {
          reader.releaseLock()
        }
      }

      this.enqueue(session, { type: 'http.end', id: action.id })
    } catch (cause) {
      const aborted = controller.signal.aborted
      if (!aborted) this.options.traffic?.recordError('upstream')
      this.enqueue(session, {
        type: 'http.error',
        id: action.id,
        code: aborted ? 'aborted' : 'upstream_error',
        message: aborted ? 'Request aborted' : errorMessage(cause),
      })
    } finally {
      session.requests.delete(action.id)
      this.access.endRequest(session.identity)
    }
  }

  private enqueue(
    session: Session,
    payload: ClaraAction | ClaraState | AdapterAction | AdapterState
  ): void {
    const text = JSON.stringify(payload)
    const next = session.sendChain
      .then(async () => {
        if (!this.sessions.has(session.sid)) return
        const seq = session.sendSeq
        session.sendSeq += 1
        const box = await seal(
          session.keys.s2c,
          { sid: session.sid, direction: 's2c', seq },
          utf8(text)
        )
        this.transmit(session, {
          t: 'sealed',
          v: PROTOCOL_VERSION,
          sid: session.sid,
          seq,
          iv: box.iv,
          ct: box.ct,
        })
      })
      .catch((cause) => {
        this.options.log?.('could not send a hub frame', cause)
      })
    session.sendChain = next
  }

  /** Measure an outbound frame once, then hand it to the owning connection. */
  private transmit(session: Session | undefined, frame: WireFrame, connection?: Connection): void {
    const bytes = Buffer.byteLength(JSON.stringify(frame))
    this.options.traffic?.recordOutbound(bytes, this.transport)
    if (session && this.monitoring) session.bytesOut += bytes
    const target = session?.connection ?? connection ?? this.defaultConnection
    target.send(frame)
  }

  private connectionForRelay(peer: string, grantId: string): Connection {
    return {
      id: peer,
      transport: 'relay',
      hints: { grantId, peerId: peer, role: 'client' },
      send: (frame) => this.options.send(frame),
      close: () => undefined,
    }
  }

  private abortSession(session: Session): void {
    for (const controller of session.requests.values()) controller.abort()
    session.requests.clear()
    for (const controller of session.engineRequests.values()) controller.abort()
    session.engineRequests.clear()
    session.adapterBridge?.abortAll()
  }

  private sweep(): void {
    const now = Date.now()
    for (const session of this.sessions.values()) {
      if (now - session.lastSeen <= this.access.limits.idleSessionMs) continue
      this.closeSession(session)
      this.options.traffic?.recordError('expired')
    }
    this.access.sweep(now)
    this.warnedHelloLimits.clear()
  }
}

function toRequest(action: HttpRequestAction, signal: AbortSignal): Request {
  const url = new URL(`http://clara.local${action.path}${action.search ?? ''}`)
  const headers = new Headers(action.headers)
  headers.delete(TRUSTED_API_HEADER)
  headers.set('x-clara-agent', '1')
  const body = action.body ? base64UrlToBytes(action.body) : undefined
  return new Request(url, {
    method: action.method,
    headers,
    ...(body ? { body } : {}),
    signal,
  })
}

function splitChunks(value: Uint8Array<ArrayBufferLike>): Uint8Array<ArrayBuffer>[] {
  const chunks: Uint8Array<ArrayBuffer>[] = []
  for (let offset = 0; offset < value.byteLength; offset += CHUNK_BYTES) {
    chunks.push(new Uint8Array(value.slice(offset, offset + CHUNK_BYTES)))
  }
  return chunks
}

function toDeviceErrorCode(code: string): DeviceErrorCode {
  switch (code) {
    case 'revoked_device':
    case 'enrollment_expired':
    case 'enrollment_used':
    case 'enrollment_invalid':
    case 'device_limit':
    case 'not_allowed':
    case 'rate_limited':
    case 'frame_too_large':
      return code
    default:
      return 'invalid_device'
  }
}

function isRouteShaped(value: unknown): boolean {
  return typeof value === 'object' && value !== null && (value as { t?: unknown }).t === 'route'
}

function isClaraPayload(value: unknown): value is ClaraPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { type?: unknown }).type === 'string'
  )
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

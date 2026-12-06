import type {
  AccessAction,
  AccessDecision,
  AccessGate,
  AccessGateDependencies,
  AdapterCredentials,
  Connection,
  FrameAdmission,
  PeerCredential,
  PeerIdentity,
  PeerKind,
  PeerSessionKind,
  RevocationListener,
} from './types.ts'
import { AccessError } from './types.ts'
import { DEFAULT_ACCESS_LIMITS, type AccessLimits } from './limits.ts'

type Bucket = { tokens: number; at: number }

type IdentityState = {
  frames: Bucket
  bytes: Bucket
  connections: Set<string>
  requests: number
  lastSeen: number
}

type HelloWindow = { since: number; count: number }

type SessionOwner = {
  connectionId: string
  identity: PeerIdentity
}

const CLIENT_ACTIONS = new Set<AccessAction>([
  'http.request',
  'http.abort',
  'push.subscribe',
  'push.unsubscribe',
  'push.test',
  'sync.check',
  'sync.pull',
  'sync.push',
  'ready.ack',
  'ping',
  'pong',
])

const ADAPTER_ACTIONS = new Set<AccessAction>([
  'adapter.response',
  'adapter.chunk',
  'adapter.end',
  'adapter.error',
  'engine.request',
  'engine.abort',
  'ready.ack',
  'ping',
  'pong',
])

const ENROLL_ACTIONS = new Set<AccessAction>(['ready.ack', 'ping', 'pong'])

/**
 * The single hub-side authorization authority. Every transport calls this gate
 * with a transport-owned Connection; the gate never reads identity from a
 * payload, header, or route field.
 */
export class HubAccessGate implements AccessGate {
  readonly limits: AccessLimits
  private readonly devices: AccessGateDependencies['devices']
  private readonly adapters: AdapterCredentials | undefined
  private readonly log: AccessGateDependencies['log']
  private readonly onLimited: (() => void) | undefined
  private readonly states = new Map<string, IdentityState>()
  private readonly sessions = new Map<string, SessionOwner>()
  private readonly helloWindows = new Map<string, HelloWindow>()
  private readonly listeners = new Set<RevocationListener>()

  constructor(options: AccessGateDependencies) {
    this.devices = options.devices
    this.adapters = options.adapters
    this.limits = options.limits ?? DEFAULT_ACCESS_LIMITS
    this.log = options.log
    this.onLimited = options.onLimited
  }

  async authenticate(
    connection: Connection,
    hello: {
      sid: string
      nonce: string
      eph: string
      deviceId?: string
      enrollId?: string
      adapter?: true
      adapterId?: string
    }
  ): Promise<PeerCredential> {
    const isAdapter = hello.adapter === true
    let session: PeerSessionKind
    let id: string
    let staticKey: string
    let deviceLabel: string | undefined
    let enrollId: string | undefined
    let pairToken: string | undefined
    let adapterId: string | undefined
    let harnessId: string | undefined

    if (isAdapter && hello.enrollId) {
      const token = await this.adapters?.pairingToken(hello.enrollId)
      if (!token) {
        throw new AccessError('enrollment_invalid', 'The pairing code is invalid or expired')
      }
      session = 'enroll'
      id = hello.enrollId
      staticKey = token
      enrollId = hello.enrollId
      pairToken = token
    } else if (isAdapter && hello.adapterId) {
      const credential = await this.adapters?.credential(hello.adapterId)
      if (!credential || this.adapters?.isActive?.(hello.adapterId) === false) {
        throw new AccessError('unknown_device', 'This adapter is not enrolled')
      }
      session = 'adapter'
      id = credential.adapterId
      staticKey = credential.key
      adapterId = credential.adapterId
      harnessId = credential.harnessId
    } else if (!isAdapter && hello.enrollId) {
      const token = await this.devices.findPairingToken(hello.enrollId)
      if (!token) {
        throw new AccessError('enrollment_invalid', 'The pairing code is invalid or expired')
      }
      session = 'enroll'
      id = token.id
      staticKey = token.token
      enrollId = token.id
      pairToken = token.token
    } else if (!isAdapter && hello.deviceId) {
      const device = await this.devices.findActiveDevice(hello.deviceId)
      if (!device) {
        throw new AccessError('unknown_device', 'This device is not enrolled')
      }
      session = 'device'
      id = device.id
      staticKey = device.key
      deviceLabel = device.label
    } else {
      throw new AccessError('invalid_device', 'A device id or enrollment code is required')
    }

    // Hints are not authority. A conflicting hint means the transport is
    // claiming something the credential does not support, so fail closed.
    if (connection.hints.role !== undefined && connection.hints.role !== 'client') {
      throw new AccessError('invalid_device', 'The transport role does not match this session')
    }
    if (connection.hints.grantId !== undefined && connection.hints.grantId !== id) {
      throw new AccessError(
        'invalid_device',
        'The session identity does not match the transport credential'
      )
    }
    if (connection.hints.peerId !== undefined && connection.hints.peerId !== connection.id) {
      throw new AccessError(
        'invalid_device',
        'The transport peer does not match the authenticated connection'
      )
    }

    return {
      identity: {
        kind: isAdapter ? 'adapter' : 'client',
        id,
        session,
        capabilities: session === 'enroll' ? ['enroll'] : isAdapter ? ['adapter'] : ['client'],
      },
      staticKey,
      ...(deviceLabel ? { deviceLabel } : {}),
      ...(enrollId ? { enrollId } : {}),
      ...(pairToken ? { pairToken } : {}),
      ...(adapterId ? { adapterId } : {}),
      ...(harnessId ? { harnessId } : {}),
    }
  }

  authorize(identity: PeerIdentity, action: AccessAction): AccessDecision {
    if (!this.isActive(identity)) {
      return {
        ok: false,
        code: 'revoked_device',
        message:
          identity.kind === 'adapter'
            ? 'This adapter credential has been revoked'
            : 'This device has been revoked',
      }
    }

    if (identity.session === 'enroll') {
      if (identity.kind === 'adapter') {
        return action === 'adapter.enroll' || ENROLL_ACTIONS.has(action)
          ? { ok: true }
          : { ok: false, code: 'not_allowed', message: 'This is an adapter pairing session' }
      }
      return action === 'device.enroll' || ENROLL_ACTIONS.has(action)
        ? { ok: true }
        : { ok: false, code: 'not_allowed', message: 'This is a browser pairing session' }
    }

    if (identity.session === 'adapter') {
      return ADAPTER_ACTIONS.has(action)
        ? { ok: true }
        : {
            ok: false,
            code: 'not_allowed',
            message: 'Adapter sessions cannot issue browser actions',
          }
    }

    return CLIENT_ACTIONS.has(action)
      ? { ok: true }
      : { ok: false, code: 'not_allowed', message: 'Only a harness adapter can use that action' }
  }

  bindSession(identity: PeerIdentity, connection: Connection, sid: string): void {
    const existing = this.sessions.get(sid)
    if (existing && existing.connectionId !== connection.id) {
      throw new AccessError('not_allowed', 'This session belongs to another connection')
    }
    this.registerConnection(identity, connection)
    this.sessions.set(sid, { connectionId: connection.id, identity })
  }

  assertSessionOwner(connection: Connection, sid: string): void {
    const owner = this.sessions.get(sid)
    if (!owner) throw new AccessError('protocol_error', 'Unknown session')
    if (owner.connectionId !== connection.id) {
      throw new AccessError('protocol_error', 'This session belongs to another connection')
    }
  }

  releaseSession(sid: string): void {
    const owner = this.sessions.get(sid)
    if (!owner) return
    this.sessions.delete(sid)
    const stillUsed = [...this.sessions.values()].some(
      (entry) => entry.connectionId === owner.connectionId
    )
    if (!stillUsed) {
      const state = this.states.get(identityKey(owner.identity))
      state?.connections.delete(owner.connectionId)
    }
  }

  releaseConnection(connection: Connection): void {
    const owned = [...this.sessions.entries()].filter(
      ([, owner]) => owner.connectionId === connection.id
    )
    for (const [sid] of owned) this.releaseSession(sid)
    for (const state of this.states.values()) state.connections.delete(connection.id)
  }

  revoke(kind: PeerKind, id: string): void {
    for (const listener of this.listeners) {
      try {
        listener(kind, id)
      } catch (cause) {
        this.log?.('access revocation listener failed', cause)
      }
    }
  }

  onRevoked(listener: RevocationListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  admit(connection: Connection, identity: PeerIdentity | undefined, bytes: number): boolean {
    return this.admitFrame(connection, identity, bytes).ok
  }

  admitFrame(
    connection: Connection,
    identity: PeerIdentity | undefined,
    bytes: number
  ): FrameAdmission {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > this.limits.maxFrameBytes) {
      return { ok: false, reason: 'size', frames: 0, availableBytes: 0 }
    }
    const key = identity ? identityKey(identity) : `connection:${connection.id}`
    const kind = identity?.kind ?? 'client'
    const state = this.stateFor(key, kind)
    const budget = kind === 'adapter' ? this.limits.adapter : this.limits.client
    const now = Date.now()
    const frames = refill(state.frames, budget.frameBurst, budget.framesPerSecond, now)
    const availableBytes = refill(state.bytes, budget.byteBurst, budget.bytesPerSecond, now)
    if (frames < 1 || availableBytes < bytes) {
      this.onLimited?.()
      return {
        ok: false,
        reason: frames < 1 ? 'frames' : 'bytes',
        frames,
        availableBytes,
      }
    }
    state.frames.tokens -= 1
    state.bytes.tokens -= bytes
    state.lastSeen = now
    return { ok: true }
  }

  admitHello(connection: Connection): boolean {
    return this.allowWindow(`connection:${connection.id}`, this.limits.maxHellosPerWindow)
  }

  admitIdentityHello(identity: PeerIdentity): boolean {
    return this.allowWindow(identityKey(identity), this.limits.maxIdentityHellosPerWindow)
  }

  beginRequest(identity: PeerIdentity): boolean {
    const state = this.stateFor(identityKey(identity), identity.kind)
    const limit =
      identity.kind === 'adapter'
        ? this.limits.maxRequestsPerAdapter
        : this.limits.maxRequestsPerClient
    if (state.requests >= limit) {
      this.onLimited?.()
      return false
    }
    state.requests += 1
    state.lastSeen = Date.now()
    return true
  }

  endRequest(identity: PeerIdentity): void {
    const state = this.states.get(identityKey(identity))
    if (!state) return
    state.requests = Math.max(0, state.requests - 1)
  }

  sweep(now = Date.now()): void {
    for (const [key, window] of this.helloWindows) {
      if (now - window.since >= this.limits.helloWindowMs) this.helloWindows.delete(key)
    }
    for (const [key, state] of this.states) {
      if (
        state.connections.size === 0 &&
        state.requests === 0 &&
        now - state.lastSeen >= this.limits.bucketIdleMs
      ) {
        this.states.delete(key)
      }
    }
  }

  private isActive(identity: PeerIdentity): boolean {
    if (identity.session === 'enroll') return true
    if (identity.kind === 'adapter') {
      return this.adapters?.isActive?.(identity.id) !== false
    }
    return this.devices.isActive(identity.id)
  }

  private registerConnection(identity: PeerIdentity, connection: Connection): void {
    const state = this.stateFor(identityKey(identity), identity.kind)
    if (state.connections.has(connection.id)) return
    const limit =
      identity.kind === 'adapter'
        ? this.limits.maxConnectionsPerAdapter
        : this.limits.maxConnectionsPerClient
    if (state.connections.size >= limit) {
      throw new AccessError('not_allowed', 'Too many live connections for this identity')
    }
    state.connections.add(connection.id)
    state.lastSeen = Date.now()
  }

  private stateFor(key: string, kind: PeerKind): IdentityState {
    let state = this.states.get(key)
    if (!state) {
      const budget = kind === 'adapter' ? this.limits.adapter : this.limits.client
      const now = Date.now()
      state = {
        frames: { tokens: budget.frameBurst, at: now },
        bytes: { tokens: budget.byteBurst, at: now },
        connections: new Set(),
        requests: 0,
        lastSeen: now,
      }
      this.states.set(key, state)
    }
    return state
  }

  private allowWindow(key: string, limit: number): boolean {
    const now = Date.now()
    let window = this.helloWindows.get(key)
    if (!window || now - window.since >= this.limits.helloWindowMs) {
      window = { since: now, count: 0 }
      this.helloWindows.set(key, window)
    }
    if (window.count >= limit) {
      this.onLimited?.()
      return false
    }
    window.count += 1
    return true
  }
}

function identityKey(identity: PeerIdentity): string {
  return `${identity.kind}:${identity.id}`
}

function refill(bucket: Bucket, capacity: number, rate: number, now: number): number {
  const elapsed = Math.max(0, now - bucket.at)
  bucket.at = now
  bucket.tokens = Math.min(capacity, bucket.tokens + (elapsed / 1000) * rate)
  return bucket.tokens
}

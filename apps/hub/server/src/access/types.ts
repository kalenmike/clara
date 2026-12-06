import type { ClaraPayload, DeviceErrorCode, WireFrame } from '@clara/shared-types'
import type { DeviceRegistry } from '../store/devices.ts'
import type { AccessLimits } from './limits.ts'

export type PeerKind = 'client' | 'adapter'

export type PeerSessionKind = 'device' | 'adapter' | 'enroll'

export type TransportKind = 'local' | 'relay'

/**
 * Hints a transport may attach to a connection. They are never authority:
 * identity comes from the authenticated hello and credential lookup. A hint
 * that conflicts with that identity rejects the connection fail-closed.
 */
export type ConnectionHints = {
  role?: string
  grantId?: string
  peerId?: string
}

/**
 * One transport-owned connection. The id is assigned by the transport (the
 * relay peer id, a local socket id, or a future transport's own id) and is
 * never taken from a payload.
 */
export interface Connection {
  readonly id: string
  readonly transport: TransportKind
  readonly hints: ConnectionHints
  send(frame: WireFrame): void
  close(code: number, reason: string): void
}

export type PeerIdentity = {
  kind: PeerKind
  id: string
  capabilities: readonly string[]
  session: PeerSessionKind
}

/**
 * The credential a hello resolves to. `staticKey` is the v4 E2EE base key;
 * possession is proved by the first sealed frame that opens with it.
 */
export type PeerCredential = {
  identity: PeerIdentity
  staticKey: string
  deviceLabel?: string
  enrollId?: string
  pairToken?: string
  adapterId?: string
  harnessId?: string
}

export type AccessAction = ClaraPayload['type']

export type AccessDecision = { ok: true } | { ok: false; code: DeviceErrorCode; message: string }

export type AccessErrorCode = DeviceErrorCode

export class AccessError extends Error {
  readonly code: AccessErrorCode

  constructor(code: AccessErrorCode, message: string) {
    super(message)
    this.name = 'AccessError'
    this.code = code
  }
}

/**
 * The narrow credential surface the gate needs. `isActive` is optional so
 * older embeddings and tests can omit it; production always supplies it.
 */
export type AdapterCredentials = {
  pairingToken: (id: string) => Promise<string | undefined>
  credential: (
    adapterId: string
  ) => Promise<{ adapterId: string; harnessId: string; key: string } | undefined>
  isActive?: (adapterId: string) => boolean
}

export type AccessGateDependencies = {
  devices: DeviceRegistry
  adapters?: AdapterCredentials
  limits?: AccessLimits
  log?: (message: string, detail?: unknown) => void
  onLimited?: () => void
}

type FrameRefusal = {
  ok: false
  /** `size` is a single frame above the cap; the others are buckets. */
  reason: 'size' | 'frames' | 'bytes'
  /** Tokens available when the frame was refused. */
  frames: number
  availableBytes: number
}

/**
 * The hub refuses a sealed frame for one of three reasons. The wire code is
 * `frame_too_large` for a single oversized frame and `rate_limited` for a
 * depleted bucket; the reason and counters make the log actionable.
 */
export type FrameAdmission = { ok: true } | FrameRefusal

export type RevocationListener = (kind: PeerKind, id: string) => void

export interface AccessGate {
  readonly limits: AccessLimits
  authenticate(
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
  ): Promise<PeerCredential>
  authorize(identity: PeerIdentity, action: AccessAction): AccessDecision
  bindSession(identity: PeerIdentity, connection: Connection, sid: string): void
  assertSessionOwner(connection: Connection, sid: string): void
  releaseSession(sid: string): void
  releaseConnection(connection: Connection): void
  revoke(kind: PeerKind, id: string): void
  onRevoked(listener: RevocationListener): () => void
  admit(connection: Connection, identity: PeerIdentity | undefined, bytes: number): boolean
  admitFrame(
    connection: Connection,
    identity: PeerIdentity | undefined,
    bytes: number
  ): FrameAdmission
  admitHello(connection: Connection): boolean
  admitIdentityHello(identity: PeerIdentity): boolean
  beginRequest(identity: PeerIdentity): boolean
  endRequest(identity: PeerIdentity): void
  sweep(now?: number): void
}

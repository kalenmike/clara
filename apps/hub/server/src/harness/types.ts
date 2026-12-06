import type { HarnessHost, HarnessInstallMethod, HttpMethod } from '@clara/shared-types'

export type HarnessKind = string
export type HarnessTransport = 'local' | 'relay'

export type HarnessConnection = {
  id: string
  harnessId: string
  /** Long-lived adapter credential id; used by the hub access gate. */
  adapterId?: string
  kind: HarnessKind
  label: string
  transport: HarnessTransport
  online: boolean
  /** The machine or container the adapter reports, plus its install method. */
  host?: HarnessHost
  /** Fingerprint of the paired adapter credential. */
  fingerprint?: string
  adapterVersion?: string
  adapterInstalledAt?: number
  /** Registry provenance the adapter reports, when it was recorded at install. */
  adapterRegistryId?: string
  adapterProvider?: string
  adapterSourceUrl?: string
  protocolVersion?: number
  harnessVersion?: string
  /** Whether an offline adapter raises a warning; true unless muted. */
  notifyWhenOffline?: boolean
  /**
   * Whether the connected adapter's harness answered `/harness/v1/health`.
   * Absent while the adapter is offline or before the first probe.
   */
  harnessReachable?: boolean
  /** The last harness health failure, when the harness is unreachable. */
  harnessError?: string
  /** When the hub last probed the harness, in epoch milliseconds. */
  harnessCheckedAt?: number
  capabilities: Record<string, unknown>
  credentialConfigured: boolean
  lastTestAt?: number
  lastTestOk?: boolean
  lastTestError?: string
  lastSeenAt?: number
  createdAt: number
  updatedAt: number
  forgottenAt?: number
}

/**
 * The hub's in-memory view of whether one adapter's harness is actually
 * reachable. Adapter liveness (`online`) only proves the WebSocket is up; this
 * state comes from the adapter's own `/harness/v1/health` probe.
 */
export type HarnessReachability = {
  reachable: boolean
  code: HarnessProbe['code']
  message?: string
  version?: string
  checkedAt: number
}

export type HarnessProbe = {
  ok: boolean
  version?: string
  status?: number
  latencyMs: number
  code:
    | 'ok'
    | 'timeout'
    | 'auth'
    | 'http'
    | 'unreachable'
    | 'disabled'
    | 'unconfigured'
    | 'offline'
    | 'unsupported'
  message?: string
}

export type HarnessRequestInput = {
  method: HttpMethod
  path: string
  search?: string
  headers?: Record<string, string>
  body?: string
}

export type HarnessRequest = {
  request(input: HarnessRequestInput, signal: AbortSignal): Promise<Response>
}

export type HarnessClient = HarnessRequest & {
  readonly kind: HarnessKind
  probe(timeoutMs?: number): Promise<HarnessProbe>
  reload?(timeoutMs?: number): Promise<void>
}

export class HarnessUnconfiguredError extends Error {
  readonly code = 'harness_unconfigured'

  constructor(message = 'No harness connection is configured') {
    super(message)
    this.name = 'HarnessUnconfiguredError'
  }
}

export class HarnessOfflineError extends Error {
  readonly code = 'harness_offline'

  constructor(message = 'The harness adapter is offline') {
    super(message)
    this.name = 'HarnessOfflineError'
  }
}

export class HarnessValidationError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'HarnessValidationError'
    this.code = code
  }
}

export type AdapterCredential = {
  adapterId: string
  harnessId: string
  label: string
  key: string
  fingerprint: string
  createdAt: number
  revokedAt?: number
}

export type HarnessPairing = {
  id: string
  kind: string
  label: string
  token: string
  fingerprint: string
  createdAt: number
  expiresAt: number
  /** Recorded from the panel install flow; absent for a plain pairing code. */
  installMethod?: HarnessInstallMethod
}

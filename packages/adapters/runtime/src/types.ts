import type { AgentEndpoints, AgentEngineInfo } from '@clara/shared-types'

export type AdapterLogLevel = 'debug' | 'info' | 'warn' | 'error'

/**
 * Adapter runtime log sink. The level is optional so callers that only need
 * the message stay compatible; runtime events always pass one.
 */
export type AdapterLog = (message: string, detail?: unknown, level?: AdapterLogLevel) => void

/** Stable identity shared by every harness adapter. */
export type AdapterIdentity = {
  harnessId: string
  adapterId: string
  key: string
}

/** Per-adapter file locations. Nothing here is harness-specific. */
export type AdapterPaths = {
  name: string
  configDir: string
  dataDir: string
  configPath: string
  identityPath: string
  logPath: string
  pidPath: string
  statePath: string
}

/** Connection fields every adapter config carries. */
export type AdapterConnectionConfig = {
  harnessId: string
  adapterId: string
  key: string
  wsUrl: string
  /**
   * Relay grant presented as `clara.auth.<grant>`. The hub refreshes it on
   * every accepted connect. A local `ws://` hub needs none, so this is an
   * empty string there.
   */
  grant: string
  label?: string
}

export type AdapterConfig<THarness> = AdapterConnectionConfig & THarness

export type AdapterHubStatus = 'connecting' | 'connected' | 'authenticated' | 'offline' | 'stopped'

export type AdapterHarnessHealth = {
  url: string
  reachable?: boolean
  version?: string
  code?: string
  latencyMs?: number
  checkedAt?: number
  message?: string
}

export type AdapterDisconnect = {
  code: number
  reason: string
  at: number
}

/** The hub's own description from `ready.agent`, kept for local status. */
export type AdapterHubInfo = {
  version: string
  protocol: number
  room?: string
  endpoints?: AgentEndpoints
  engine?: AgentEngineInfo
  updatedAt: number
}

export type AdapterLiveState = {
  pid: number
  startedAt: number
  updatedAt: number
  harnessId: string
  /** The Clara Harness Protocol this adapter speaks; absent in older state files. */
  protocolVersion?: number
  /** Controller-side service endpoints reported by the hub. */
  hubInfo?: AdapterHubInfo
  hub: {
    url: string
    status: AdapterHubStatus
    connected: boolean
    authenticated: boolean
    lastFrameAt?: number
    lastError?: string
    lastDisconnect?: AdapterDisconnect
  }
  harness: AdapterHarnessHealth
}

export type AdapterProbe = {
  ok: boolean
  version?: string
  status?: number
  latencyMs: number
  code: string
  message?: string
}

export type AdapterInfo = {
  /** The Clara Harness Protocol this adapter speaks. */
  protocol: number
  adapter: { name: string; version: string; installedAt?: string }
  harness: { kind: string; version?: string }
  capabilities: Record<string, unknown>
}

export type ServiceResult = {
  service: 'systemd' | 'launchd' | 'process' | 'none'
  unitPath?: string
  actions: string[]
  warning?: string
}

export type AdapterProcessStatus = {
  running: boolean
  pid?: number
  log: string
}

export type AdapterStartResult = ServiceResult & { logOffset: number }

import type { DeviceClass } from './actions.ts'
import type { PanelConnectionTransport } from './panel.ts'

/** Version of the host-local hub client status response. */
export const CLIENT_STATUS_SCHEMA_VERSION = 1 as const

export type ClientStatusTraffic = 'available' | 'unavailable'

/** One live paired browser client connection. */
export type ClientStatusConnection = {
  /** Ephemeral connection id, unique only while the connection is live. */
  sid: string
  deviceId: string
  deviceLabel: string
  deviceAlias?: string
  deviceClass?: DeviceClass
  transport: PanelConnectionTransport
  connectedAt: string
  lastSeenAt: string
  idleMs: number
  requests: number
  requestsTotal?: number
  bytesIn?: number
  bytesOut?: number
  holdPhone: boolean
}

/** One live pairing attempt, before a client becomes a paired device. */
export type ClientStatusPairing = {
  sid: string
  deviceClass?: DeviceClass
  transport: PanelConnectionTransport
  connectedAt: string
  lastSeenAt: string
  idleMs: number
  holdPhone: boolean
}

/**
 * Host-local view returned by the hub service. Counts are by paired client
 * device: several live connections from one device count once.
 */
export type ClientStatusSnapshot = {
  schemaVersion: typeof CLIENT_STATUS_SCHEMA_VERSION
  generatedAt: string
  activePairedDevices: number
  connectedPairedDevices: number
  traffic: ClientStatusTraffic
  clients: ClientStatusConnection[]
  pairing: ClientStatusPairing[]
}

export type ClientStatusUnavailableReason =
  | 'hub_down'
  | 'unsupported'
  | 'unreachable'

/** CLI-facing report, including why live state could not be read. */
export type ClientStatusReport =
  | {
      schemaVersion: typeof CLIENT_STATUS_SCHEMA_VERSION
      generatedAt: string
      available: true
      pairedDevices: number
      connectedDevices: number
      traffic: ClientStatusTraffic
      clients: ClientStatusConnection[]
      pairing: ClientStatusPairing[]
    }
  | {
      schemaVersion: typeof CLIENT_STATUS_SCHEMA_VERSION
      generatedAt: string
      available: false
      reason: ClientStatusUnavailableReason
    }

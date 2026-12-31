import { createClaraClient, type ClaraClient } from '@clara/api-client'
import type { ApiInfo, ClaraServerInfo } from '@clara/api-contract'
import type { ClaraAction, RelayGrantState } from '@clara/shared-types'
import type { ClaraDeviceSecret } from './device-store.ts'
import type { ClaraCryptoKey, ClaraPlatform } from './platform.ts'
import {
  createRelayTransport,
  type EnrolledDevice,
  type NotificationAlertState,
  type PushStatusState,
  type RelayTransportStatus,
  type SyncRequestAction,
  type SyncResponse,
} from './transport/relay.ts'

export type DeviceConnection = {
  kind: 'device'
  /** Full WebSocket URL, including `/room/<id>` for a relay or `/ws` locally. */
  wsUrl: string
  room: string
  /** Relay grant presented as `clara.auth.<grant>`; empty for a local pairing. */
  grant: string
  /** Unix milliseconds; zero for a local pairing. */
  grantExpiresAt: number
  deviceId: string
  key: ClaraCryptoKey
  fingerprint: string
  label: string
}

export type EnrollmentConnection = {
  kind: 'enroll'
  wsUrl: string
  room: string
  /** One-time enrollment grant; empty for a local pairing. */
  grant: string
  enrollId: string
  enrollToken: string
  expiresAt: number
  label: string
}

export type ConnectionConfig = DeviceConnection | EnrollmentConnection

/** Called when the hub refreshes the device grant in a sealed `ready` action. */
export type ClientHandlers = {
  onRelayGrant?: (grant: RelayGrantState) => void
  /** Called at enrollment when the store can persist the raw device key itself. */
  onEnrollSecret?: (secret: ClaraDeviceSecret) => Promise<void> | void
}

/** Non-secret connection metadata for the settings and connect screens. */
export type ConnectionSummary = {
  wsUrl: string
  room: string
  label: string
  deviceId?: string
}

export type ClientControl = {
  send: (action: ClaraAction) => Promise<void>
  subscribePush: (listener: (state: PushStatusState) => void) => () => void
  subscribeNotification: (listener: (state: NotificationAlertState) => void) => () => void
  requestSync: (action: SyncRequestAction) => Promise<SyncResponse>
  /** The tunnel's path-based fetch, for other typed surfaces on the same connection. */
  fetch: typeof globalThis.fetch
}

export type ClientHandle = {
  client: ClaraClient
  close: () => void
  enroll: (label: string) => Promise<EnrolledDevice>
  control: ClientControl
  subscribeStatus: (listener: (status: RelayTransportStatus) => void) => () => void
}

export type { ClaraClient }

export type HubInfo = ApiInfo
export type HarnessInfo = ClaraServerInfo

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export function connectionKey(config: ConnectionSummary): string {
  return `ws:${config.wsUrl}:${config.room}:${config.deviceId ?? 'enroll'}`
}

export function connectionUrl(config: ConnectionSummary | null): string {
  if (!config) return 'not connected'
  return `${config.wsUrl} (${config.room})`
}

export function connectionSummary(config: ConnectionConfig): ConnectionSummary {
  return {
    wsUrl: config.wsUrl,
    room: config.room,
    label: config.label,
    ...(config.kind === 'device' ? { deviceId: config.deviceId } : {}),
  }
}

/**
 * `relayWsUrl` is the deployment switch for relay rooms: when set it supplies
 * the relay endpoint and the pairing payload supplies the room. When unset, the
 * pairing payload's own URL is used.
 *
 * A `local` room means the hub has no relay configured, so the pairing
 * payload's URL is the only usable endpoint. Rewriting it to a relay base would
 * produce `<relay>/ws`, which the Worker does not route.
 */
export function resolveRelayWsUrl(wsUrl: string, room: string, relayWsUrl?: string): string {
  if (room === 'local') return wsUrl

  const configured = relayWsUrl?.trim()
  if (!configured) return wsUrl

  const url = new URL(configured)
  if (!url.pathname.includes('/room/')) {
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/room/${encodeURIComponent(room)}`
  }
  url.search = ''
  url.hash = ''
  return url.toString()
}

export function createClient(
  config: ConnectionConfig,
  handlers: ClientHandlers = {},
  platform?: Partial<ClaraPlatform>
): ClientHandle {
  const transport = createRelayTransport({
    wsUrl: config.wsUrl,
    grant: config.grant,
    ...(handlers.onRelayGrant ? { onRelayGrant: handlers.onRelayGrant } : {}),
    ...(handlers.onEnrollSecret ? { onEnrollSecret: handlers.onEnrollSecret } : {}),
    ...(platform ? { platform } : {}),
    credential:
      config.kind === 'device'
        ? { kind: 'device', deviceId: config.deviceId, key: config.key }
        : {
            kind: 'enroll',
            enrollId: config.enrollId,
            enrollToken: config.enrollToken,
            expiresAt: config.expiresAt,
          },
  })

  return {
    client: createClaraClient({
      baseUrl: 'http://clara.api',
      fetch: transport.fetch,
    }),
    close: () => transport.close(),
    enroll: (label) => transport.enroll(label),
    control: {
      send: (action) => transport.sendAction(action),
      subscribePush: (listener) => transport.subscribePush(listener),
      subscribeNotification: (listener) => transport.subscribeNotification(listener),
      requestSync: (action) => transport.requestSync(action),
      fetch: transport.fetch,
    },
    subscribeStatus: (listener) => transport.subscribe(listener),
  }
}

export function describeConnectionError(error: unknown): string {
  if (
    error instanceof DOMException &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  ) {
    return 'Timed out while contacting the server.'
  }
  if (error instanceof TypeError) {
    return 'Could not reach the Clara hub. Check that the hub service is running and its endpoint is reachable.'
  }
  if (error instanceof Error) return error.message
  return 'Unknown connection error.'
}

import type { ApiInfo } from '@clara/api-contract'
import type { PairingPayload, RelayGrantState } from '@clara/shared-types'
import { PROTOCOL_VERSION } from '@clara/shared-types'
import {
  connectionKey,
  connectionSummary,
  createClient,
  describeConnectionError,
  resolveRelayWsUrl,
  type ClaraClient,
  type ClientControl,
  type ClientHandle,
  type ClientHandlers,
  type ConnectionStatus,
  type ConnectionSummary,
  type DeviceConnection,
} from './client.ts'
import { chatStore } from './chat/store.ts'
import type { ClaraDeviceStore, ClaraDeviceSecret, StoredDevice } from './device-store.ts'
import { ClaraProtocolError } from './errors.ts'
import { probeHub } from './hub-probe.ts'
import { pairingGrantError } from './pairing.ts'
import { createPlatform, type ClaraPlatform } from './platform.ts'
import type { RelayTransportStatus } from './transport/relay.ts'

const PROBE_TIMEOUT_MS = 8_000
const RECONNECT_TIMEOUT_MS = 5_000
const BOOT_TIMEOUT_MS = 12_000

export type ConnectionBootSource = 'pairing-link' | 'stored' | null

export type ClaraConnectionSnapshot = {
  config: ConnectionSummary | null
  client: ClaraClient | null
  hub: ApiInfo | null
  status: ConnectionStatus
  error: string | null
  attempt: ConnectionSummary | null
  /** True until the initial stored/link attempt has settled. */
  booting: boolean
  bootSource: ConnectionBootSource
  relayStatus: RelayTransportStatus | null
  /** Bumped when a new client is installed so the stream resubscribes. */
  generation: number
  control: ClientControl | null
  reconnecting: boolean
  reconnectError: string | null
}

export type ClaraConnectionManagerOptions = {
  storage: ClaraDeviceStore
  /** Injected relay deployment endpoint; replaces a build-time env read. */
  relayWsUrl?: string
  /** Resolve a moved local hub endpoint, e.g. from a desktop runtime file. */
  resolveLocalWsUrl?: () => Promise<string | undefined>
  /** Pairing payload captured from the address bar before boot. */
  takePairingLink?: () => PairingPayload | null
  hasPendingPairingLink?: () => boolean
  /** Defaults to a browser-aware label when one is available. */
  deviceLabel?: () => string
  platform?: Partial<ClaraPlatform>
  /** Called after a successful connect replaces a different connection. */
  onConnectionReplaced?: () => void
  /** Called after a manual reconnect installs a fresh client. */
  onReconnected?: () => void
  /** Called when the user disconnects. */
  onDisconnected?: () => void
  /** Called with the full connection snapshot after every change. */
  onStatus?: (snapshot: ClaraConnectionSnapshot) => void
  /** Test seam: override the hub probe. */
  probe?: (client: ClaraClient, timeoutMs: number) => Promise<ApiInfo>
  /** Test seam: override client construction. */
  createHandle?: (
    config: DeviceConnection | Parameters<typeof createClient>[0],
    handlers: ClientHandlers
  ) => ClientHandle
}

const EMPTY: ClaraConnectionSnapshot = {
  config: null,
  client: null,
  hub: null,
  status: 'disconnected',
  error: null,
  attempt: null,
  booting: true,
  bootSource: null,
  relayStatus: null,
  generation: 0,
  control: null,
  reconnecting: false,
  reconnectError: null,
}

export class ClaraConnectionManager {
  private readonly options: ClaraConnectionManagerOptions
  private readonly platform: ClaraPlatform
  private listeners = new Set<() => void>()
  private value: ClaraConnectionSnapshot
  private config: DeviceConnection | null = null
  private handle: ClientHandle | null = null
  private unsubscribeStatus: (() => void) | null = null
  private booted = false

  constructor(options: ClaraConnectionManagerOptions) {
    this.options = options
    this.platform = createPlatform(options.platform)
    this.value = {
      ...EMPTY,
      booting: true,
      bootSource: options.hasPendingPairingLink?.() ? 'pairing-link' : null,
    }
  }

  getSnapshot = (): ClaraConnectionSnapshot => this.value

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async boot(): Promise<boolean> {
    if (this.booted) return this.value.status === 'connected'
    this.booted = true
    const timeout = this.platform.timers.setTimeout(() => {
      this.update({ booting: false })
    }, BOOT_TIMEOUT_MS)

    try {
      const pairing = this.options.takePairingLink?.()
      if (pairing) {
        this.update({ bootSource: 'pairing-link' })
        return await this.connectPairing(pairing)
      }

      let stored: StoredDevice | null
      try {
        stored = await this.options.storage.load()
      } catch (cause) {
        // Without this the pairing form appears as if the device never paired.
        this.update({ status: 'error', error: describeConnectionError(cause) })
        return false
      }
      if (!stored) return false
      this.update({ bootSource: 'stored' })
      const current = await this.refreshLocalDevice(stored)
      return await this.connectDevice({
        ...current,
        wsUrl: resolveRelayWsUrl(current.wsUrl, current.room, this.options.relayWsUrl),
      })
    } finally {
      this.platform.timers.clearTimeout(timeout)
      this.update({ booting: false })
    }
  }

  async connectPairing(payload: PairingPayload): Promise<boolean> {
    const wsUrl = resolveRelayWsUrl(payload.wsUrl, payload.room, this.options.relayWsUrl)
    this.update({
      status: 'connecting',
      error: null,
      attempt: { wsUrl, room: payload.room, label: 'Clara hub' },
    })

    if (Date.now() > payload.expiresAt) {
      this.update({
        status: 'error',
        error: 'This pairing code has expired. Generate a new one on the hub.',
      })
      return false
    }
    const grantError = pairingGrantError(payload)
    if (grantError) {
      this.update({ status: 'error', error: grantError })
      return false
    }
    if (!(await this.options.storage.canStoreKey())) {
      this.update({
        status: 'error',
        error:
          'This client cannot store a protected device key. Update the client or use a different device.',
      })
      return false
    }

    const label = this.options.deviceLabel?.() ?? 'Clara device'
    const saveSecret = this.options.storage.saveSecret
    const handle = this.newHandle(
      {
        kind: 'enroll',
        wsUrl,
        room: payload.room,
        grant: payload.grant ?? '',
        enrollId: payload.enrollId,
        enrollToken: payload.enrollToken,
        expiresAt: payload.expiresAt,
        label,
      },
      saveSecret
        ? {
            onEnrollSecret: (secret: ClaraDeviceSecret) =>
              saveSecret.call(this.options.storage, secret),
          }
        : {}
    )
    try {
      const enrolled = await handle.enroll(label)
      if (payload.room !== 'local' && !enrolled.relayGrant) {
        throw new Error(
          'The hub did not return a relay grant for this device. Pair this device again.'
        )
      }
      const stored: StoredDevice = {
        deviceId: enrolled.deviceId,
        label: enrolled.label,
        wsUrl,
        room: payload.room,
        grant: enrolled.relayGrant?.grant ?? '',
        grantExpiresAt: enrolled.relayGrant?.expiresAt ?? 0,
        fingerprint: enrolled.fingerprint,
        key: enrolled.key,
        createdAt: Date.now(),
      }
      await this.options.storage.save(stored)
      handle.close()
      return await this.connectDevice(stored)
    } catch (cause) {
      handle.close()
      this.clearHandle()
      this.update({
        client: null,
        config: null,
        hub: null,
        status: 'error',
        error: describeConnectionError(cause),
      })
      return false
    }
  }

  async connectDevice(device: StoredDevice): Promise<boolean> {
    const next: DeviceConnection = {
      kind: 'device',
      wsUrl: resolveRelayWsUrl(device.wsUrl, device.room, this.options.relayWsUrl),
      room: device.room,
      grant: device.grant,
      grantExpiresAt: device.grantExpiresAt,
      deviceId: device.deviceId,
      key: device.key,
      fingerprint: device.fingerprint,
      label: device.label,
    }
    const summary = connectionSummary(next)
    this.update({ status: 'connecting', error: null, attempt: summary })

    const handle = this.newHandle(next, {
      onRelayGrant: (grant) => {
        next.grant = grant.grant
        next.grantExpiresAt = grant.expiresAt
        const current = this.config
        if (current?.kind === 'device' && current.deviceId === next.deviceId) {
          this.config = { ...current, grant: grant.grant, grantExpiresAt: grant.expiresAt }
        }
        void this.persistGrant(next.deviceId, grant)
      },
    })
    try {
      const hub = await this.probe(handle.client, PROBE_TIMEOUT_MS)
      this.assertProtocol(hub)
      if (this.config && connectionKey(this.config) !== connectionKey(summary)) {
        chatStore.reset()
        this.options.onConnectionReplaced?.()
      }
      this.config = next
      this.installHandle(handle)
      this.update({
        client: handle.client,
        config: summary,
        hub,
        status: 'connected',
        generation: this.value.generation + 1,
      })
      return true
    } catch (cause) {
      handle.close()
      this.clearHandle()
      this.update({
        client: null,
        config: null,
        hub: null,
        status: 'error',
        error: describeConnectionError(cause),
      })
      return false
    }
  }

  async reconnect(): Promise<boolean> {
    let current = this.config
    if (!current) return false

    if (current.room === 'local') {
      const wsUrl = await this.options.resolveLocalWsUrl?.()
      if (wsUrl && wsUrl !== current.wsUrl) {
        const stored = await this.options.storage.load()
        if (stored) await this.options.storage.save({ ...stored, wsUrl })
        current = { ...current, wsUrl }
        this.config = current
      }
    }

    this.update({ reconnecting: true, reconnectError: null })
    const connection = current
    const handle = this.newHandle(connection, {
      onRelayGrant: (grant) => {
        connection.grant = grant.grant
        connection.grantExpiresAt = grant.expiresAt
        this.config = connection
        void this.persistGrant(connection.deviceId, grant)
      },
    })
    try {
      const hub = await this.probe(handle.client, RECONNECT_TIMEOUT_MS)
      this.assertProtocol(hub)
      this.installHandle(handle)
      this.update({
        client: handle.client,
        config: connectionSummary(connection),
        hub,
        status: 'connected',
        error: null,
        generation: this.value.generation + 1,
      })
      this.options.onReconnected?.()
      return true
    } catch (cause) {
      handle.close()
      this.update({ reconnectError: describeConnectionError(cause) })
      return false
    } finally {
      this.update({ reconnecting: false })
    }
  }

  disconnect(): void {
    void this.options.storage.clear()
    this.config = null
    this.clearHandle()
    chatStore.reset()
    this.options.onDisconnected?.()
    this.update({
      client: null,
      config: null,
      hub: null,
      status: 'disconnected',
      error: null,
      attempt: null,
      reconnectError: null,
      generation: this.value.generation + 1,
    })
  }

  close(): void {
    this.clearHandle()
    this.listeners.clear()
  }

  private newHandle(
    config: Parameters<typeof createClient>[0],
    handlers: ClientHandlers = {}
  ): ClientHandle {
    if (this.options.createHandle) return this.options.createHandle(config, handlers)
    return createClient(config, handlers, this.platform)
  }

  private async probe(client: ClaraClient, timeoutMs: number): Promise<ApiInfo> {
    return this.options.probe ? this.options.probe(client, timeoutMs) : probeHub(client, timeoutMs)
  }

  private assertProtocol(hub: ApiInfo): void {
    if (hub.server.protocol !== PROTOCOL_VERSION) {
      throw new ClaraProtocolError(PROTOCOL_VERSION, hub.server.protocol)
    }
  }

  /** A local hub can move ports; refresh the stored endpoint rather than re-pair. */
  private async refreshLocalDevice(device: StoredDevice): Promise<StoredDevice> {
    if (device.room !== 'local') return device
    const wsUrl = await this.options.resolveLocalWsUrl?.()
    if (!wsUrl || wsUrl === device.wsUrl) return device
    const next = { ...device, wsUrl }
    await this.options.storage.save(next)
    return next
  }

  private async persistGrant(deviceId: string, grant: RelayGrantState): Promise<void> {
    const stored = await this.options.storage.load({ allowExpired: true })
    if (!stored || stored.deviceId !== deviceId) return
    await this.options.storage.save({
      ...stored,
      grant: grant.grant,
      grantExpiresAt: grant.expiresAt,
    })
  }

  private installHandle(handle: ClientHandle): void {
    this.unsubscribeStatus?.()
    this.unsubscribeStatus = null
    this.handle?.close()
    this.handle = handle
    this.update({ control: handle.control })
    this.unsubscribeStatus = handle.subscribeStatus((relayStatus) => {
      this.update({ relayStatus })
    })
  }

  private clearHandle(): void {
    this.unsubscribeStatus?.()
    this.unsubscribeStatus = null
    this.handle?.close()
    this.handle = null
    this.update({ relayStatus: null, control: null })
  }

  private update(patch: Partial<ClaraConnectionSnapshot>): void {
    this.value = { ...this.value, ...patch }
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        // listeners must not break the connection
      }
    }
    try {
      this.options.onStatus?.(this.value)
    } catch {
      // status observers must not break the connection
    }
  }
}

/** The default device label. Browser entries pass a user-agent-aware version. */
export function defaultDeviceLabel(): string {
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'iOS device'
  if (/Android/i.test(userAgent)) return 'Android device'
  if (/Macintosh|Mac OS X/i.test(userAgent)) return 'Mac'
  if (/Windows/i.test(userAgent)) return 'Windows device'
  if (/Linux/i.test(userAgent)) return 'Linux device'
  return 'Clara device'
}

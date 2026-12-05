import { generateKey, importSessionKey } from '@clara/crypto'
import type { ClaraCryptoKey } from './platform.ts'

export type StoredDevice = {
  deviceId: string
  label: string
  wsUrl: string
  room: string
  /**
   * The device's relay grant, presented as `clara.auth.<grant>`. Local pairings
   * have no relay credential and store an empty string.
   */
  grant: string
  /** Unix milliseconds. Zero for a local pairing, which never expires. */
  grantExpiresAt: number
  fingerprint: string
  key: ClaraCryptoKey
  createdAt: number
}

export type DeviceStoreLoadOptions = {
  /** Keep a relay record whose grant already expired, so a live connection can refresh it. */
  allowExpired?: boolean
}

/** Raw device key material handed to stores that can protect it themselves. */
export type ClaraDeviceSecret = {
  deviceId: string
  /** Base64url 32-byte raw device key. */
  key: string
}

/** Persistence for the active paired device. */
export type ClaraDeviceStore = {
  load: (options?: DeviceStoreLoadOptions) => Promise<StoredDevice | null>
  save: (device: StoredDevice) => Promise<void>
  clear: () => Promise<void>
  /**
   * Stores that can persist raw key material receive it at enrollment. Browser
   * stores keep the non-extractable `CryptoKey` and do not implement this; a
   * Node TUI can write it to a protected file or the OS secret store. `load`
   * must then return the imported key again.
   */
  saveSecret?: (secret: ClaraDeviceSecret) => Promise<void>
  /** Verify the runtime can persist a non-extractable device key. */
  canStoreKey: () => Promise<boolean>
}

/** True when a stored record can still open a connection under the load options. */
export function isDeviceUsable(device: StoredDevice, options: DeviceStoreLoadOptions): boolean {
  if (options.allowExpired) return true
  // Local pairings never expire and hold no relay credential.
  if (device.room === 'local') return true
  // A relay device is useless once its grant expires: the relay refuses the
  // upgrade before the hub ever sees the key. Fall back to the pairing screen.
  return Boolean(
    device.grant && Number.isFinite(device.grantExpiresAt) && device.grantExpiresAt > Date.now()
  )
}

/** A process-local store for tests, Node, and ephemeral clients. */
export function createMemoryDeviceStore(initial: StoredDevice | null = null): ClaraDeviceStore {
  let record = initial
  return {
    async load(options = {}) {
      if (!record) return null
      return isDeviceUsable(record, options) ? record : null
    },
    async save(device) {
      record = device
    },
    async clear() {
      record = null
    },
    async canStoreKey() {
      try {
        const key = await importSessionKey(generateKey())
        return key.extractable === false
      } catch {
        return false
      }
    },
  }
}

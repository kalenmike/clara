import { generateKey, importSessionKey } from '@clara/crypto'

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
  key: CryptoKey
  createdAt: number
}

export type DeviceStoreLoadOptions = {
  /** Keep a relay record whose grant already expired, so a live session can refresh it. */
  allowExpired?: boolean
}

/** Persistence for the active paired device. */
export type ClaraDeviceStore = {
  load: (options?: DeviceStoreLoadOptions) => Promise<StoredDevice | null>
  save: (device: StoredDevice) => Promise<void>
  clear: () => Promise<void>
  /** Verify the runtime can persist a non-extractable device key. */
  canStoreKey: () => Promise<boolean>
}

function isUsable(device: StoredDevice, options: DeviceStoreLoadOptions): boolean {
  if (options.allowExpired) return true
  if (device.room === 'local') return Boolean(device.grant === '' || device.grant)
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
      return isUsable(record, options) ? record : null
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

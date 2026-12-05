import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, platform } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { generateKey, importSessionKey } from '@clara/crypto'
import {
  isDeviceUsable,
  type ClaraDeviceSecret,
  type ClaraDeviceStore,
  type DeviceStoreLoadOptions,
  type StoredDevice,
} from './device-store.ts'
import type { ClaraCryptoKey } from './platform.ts'

const VERSION = 1

/** A pluggable OS secret store (keychain, credential manager, or encrypted file). */
export type ClaraSecretStore = {
  get: (id: string) => Promise<string | null>
  set: (id: string, secret: string) => Promise<void>
  delete: (id: string) => Promise<void>
}

export type FileDeviceStoreOptions = {
  /**
   * The JSON metadata path. Defaults to `CLARA_DEVICE_STORE`, then
   * `$XDG_STATE_HOME/clara/device.json`, then `~/.local/state/clara/device.json`
   * on POSIX, and `%LOCALAPPDATA%/clara/device.json` on Windows.
   */
  path?: string
  /** When set, the raw key goes here under the device id and never into the file. */
  secrets?: ClaraSecretStore
  /** Reports a file or directory whose permissions could not be tightened. */
  onWarning?: (message: string) => void
}

/** The versioned on-disk shape. Never holds a `CryptoKey`; only raw base64url. */
type FileRecord = {
  version: typeof VERSION
  deviceId?: string
  label?: string
  wsUrl?: string
  room?: string
  grant?: string
  grantExpiresAt?: number
  fingerprint?: string
  createdAt?: number
  /** Present only when no external secret store is configured. */
  secret?: string
}

/**
 * A file-backed device store for Node clients. Metadata lives in one JSON file
 * with owner-only permissions; the raw device key lives either in the same file
 * (default) or in a caller-supplied secret store. Owner-only modes are POSIX;
 * Windows relies on the user profile ACLs.
 */
export function createFileDeviceStore(options: FileDeviceStoreOptions = {}): ClaraDeviceStore {
  const filePath = options.path ?? defaultStorePath()
  /** The device id last seen in this store, used to clean up an external secret. */
  let lastDeviceId: string | undefined

  async function readRecord(): Promise<FileRecord | null> {
    let text: string
    try {
      text = await readFile(filePath, 'utf8')
    } catch {
      // A missing or unreadable file means no usable pairing; fall back to pairing.
      return null
    }
    return parseRecord(text)
  }

  async function writeRecord(record: FileRecord): Promise<void> {
    const directory = dirname(filePath)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await secureDirectory(directory, options.onWarning)
    const temporary = join(
      directory,
      `.${basename(filePath)}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
    )
    let renamed = false
    try {
      await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 })
      await rename(temporary, filePath)
      renamed = true
    } finally {
      if (!renamed) {
        await rm(temporary, { force: true }).catch(() => {
          // The original failure is more useful than a cleanup failure.
        })
      }
    }
    await secureFile(filePath, options.onWarning)
  }

  return {
    async load(loadOptions: DeviceStoreLoadOptions = {}) {
      const record = await readRecord()
      if (!record) return null
      const device = requireMetadata(record)
      if (!device) return null
      lastDeviceId = device.deviceId

      let secret: string | null
      if (options.secrets) {
        secret = await options.secrets.get(device.deviceId)
      } else {
        secret = record.secret ?? null
      }
      if (!secret) return null

      let key: ClaraCryptoKey
      try {
        key = await importSessionKey(secret)
      } catch {
        return null
      }

      const stored: StoredDevice = { ...device, key }
      if (!isDeviceUsable(stored, loadOptions)) return null
      await secureFile(filePath, options.onWarning)
      return stored
    },

    async save(device) {
      lastDeviceId = device.deviceId
      const existing = await readRecord()
      let secret: string | undefined
      if (options.secrets) {
        // The key lives outside the file, so a metadata write must leave it
        // untouched. Drop the previous device's secret when the id changes.
        if (existing?.deviceId && existing.deviceId !== device.deviceId) {
          await options.secrets.delete(existing.deviceId)
        }
      } else if (existing?.deviceId === device.deviceId) {
        secret = existing.secret
      }

      await writeRecord({
        version: VERSION,
        deviceId: device.deviceId,
        label: device.label,
        wsUrl: device.wsUrl,
        room: device.room,
        grant: device.grant,
        grantExpiresAt: device.grantExpiresAt,
        fingerprint: device.fingerprint,
        createdAt: device.createdAt,
        ...(secret ? { secret } : {}),
      })
    },

    async saveSecret(secret: ClaraDeviceSecret) {
      lastDeviceId = secret.deviceId
      if (options.secrets) {
        await options.secrets.set(secret.deviceId, secret.key)
        return
      }
      // Enrollment saves the secret before the rest of the record exists, so
      // keep whatever metadata a retry left behind for the same device.
      const existing = await readRecord()
      const base: FileRecord =
        existing?.deviceId === secret.deviceId
          ? { ...existing, version: VERSION }
          : { version: VERSION, deviceId: secret.deviceId }
      await writeRecord({ ...base, secret: secret.key })
    },

    async clear() {
      const record = await readRecord()
      // The JSON file can be missing or malformed after an external secret was
      // written; fall back to the last device id seen in this store.
      const deviceId = record?.deviceId ?? lastDeviceId
      try {
        if (options.secrets && deviceId) {
          await options.secrets.delete(deviceId)
        }
      } finally {
        await rm(filePath, { force: true })
        lastDeviceId = undefined
      }
    },

    async canStoreKey() {
      try {
        const key = await importSessionKey(generateKey())
        if (key.extractable) return false
        const directory = dirname(filePath)
        await mkdir(directory, { recursive: true, mode: 0o700 })
        await secureDirectory(directory, options.onWarning)
        const probe = join(
          directory,
          `.${basename(filePath)}.${process.pid}.${Math.random().toString(36).slice(2)}.probe`
        )
        await writeFile(probe, 'probe', { mode: 0o600 })
        await rm(probe, { force: true })
        return true
      } catch {
        return false
      }
    },
  }
}

function defaultStorePath(): string {
  const configured = process.env.CLARA_DEVICE_STORE?.trim()
  if (configured) return configured
  if (platform() === 'win32') {
    const localAppData = process.env.LOCALAPPDATA?.trim() || join(homedir(), 'AppData', 'Local')
    return join(localAppData, 'clara', 'device.json')
  }
  const stateHome = process.env.XDG_STATE_HOME?.trim()
  if (stateHome) return join(stateHome, 'clara', 'device.json')
  return join(homedir(), '.local', 'state', 'clara', 'device.json')
}

function parseRecord(text: string): FileRecord | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (record.version !== VERSION) return null
  return record as FileRecord
}

/** Required metadata for a connection, or null when the record is incomplete. */
function requireMetadata(record: FileRecord): Omit<StoredDevice, 'key'> | null {
  const { deviceId, label, wsUrl, room, grant, grantExpiresAt, fingerprint, createdAt } = record
  if (
    typeof deviceId !== 'string' ||
    !deviceId ||
    typeof label !== 'string' ||
    typeof wsUrl !== 'string' ||
    !wsUrl ||
    typeof room !== 'string' ||
    !room ||
    typeof grant !== 'string' ||
    typeof grantExpiresAt !== 'number' ||
    !Number.isFinite(grantExpiresAt) ||
    typeof fingerprint !== 'string' ||
    typeof createdAt !== 'number'
  ) {
    return null
  }
  return { deviceId, label, wsUrl, room, grant, grantExpiresAt, fingerprint, createdAt }
}

async function secureDirectory(path: string, onWarning?: (message: string) => void): Promise<void> {
  if (process.platform === 'win32') return
  let info
  try {
    info = await stat(path)
  } catch {
    return
  }
  if ((info.mode & 0o077) === 0) return
  try {
    await chmod(path, 0o700)
    info = await stat(path)
    if ((info.mode & 0o077) === 0) return
  } catch {
    // Fall through to the warning: the caller should still know the key is exposed.
  }
  onWarning?.(
    `The Clara device store directory at ${path} is accessible to other users. Run \`chmod 700 ${path}\` to protect the device key.`
  )
}

async function secureFile(path: string, onWarning?: (message: string) => void): Promise<void> {
  if (process.platform === 'win32') return
  let info
  try {
    info = await stat(path)
  } catch {
    return
  }
  if ((info.mode & 0o077) === 0) return
  try {
    await chmod(path, 0o600)
    info = await stat(path)
    if ((info.mode & 0o077) === 0) return
  } catch {
    // Fall through to the warning: the caller should still know the key is exposed.
  }
  onWarning?.(
    `The Clara device store at ${path} is readable by other users. Run \`chmod 600 ${path}\` to protect the device key.`
  )
}

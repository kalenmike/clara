import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { generateKey, importSessionKey } from '@clara/crypto'
import { createFileDeviceStore, type ClaraSecretStore } from '../src/device-store.file.ts'
import type { StoredDevice } from '../src/device-store.ts'

const RELAY_URL = 'wss://relay.example/room/room-1'
const GRANT = 'encoded.signature'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'clara-device-store-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function device(overrides: Partial<StoredDevice> = {}): Promise<StoredDevice> {
  return {
    deviceId: 'device-1',
    label: 'TUI device',
    wsUrl: RELAY_URL,
    room: 'room-1',
    grant: GRANT,
    grantExpiresAt: Date.now() + 60_000,
    fingerprint: 'fingerprint',
    key: await importSessionKey(generateKey()),
    createdAt: 1,
    ...overrides,
  }
}

function memorySecrets(): ClaraSecretStore & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return {
    values,
    get: async (id) => values.get(id) ?? null,
    set: async (id, secret) => {
      values.set(id, secret)
    },
    delete: async (id) => {
      values.delete(id)
    },
  }
}

describe('file device store', () => {
  it('round-trips the raw secret and the device metadata', async () => {
    const path = join(root, 'device.json')
    const store = createFileDeviceStore({ path })
    const raw = generateKey()
    const base = await device()

    await store.saveSecret?.({ deviceId: base.deviceId, key: raw })
    await store.save(base)

    const loaded = await store.load()
    expect(loaded).toMatchObject({
      deviceId: 'device-1',
      label: 'TUI device',
      wsUrl: RELAY_URL,
      room: 'room-1',
      grant: GRANT,
      fingerprint: 'fingerprint',
    })
    expect(loaded?.key).toBeInstanceOf(CryptoKey)

    const record = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
    expect(record).toMatchObject({ version: 1, deviceId: 'device-1', secret: raw })
    expect(JSON.stringify(record)).not.toContain('CryptoKey')
  })

  it('preserves the secret while a grant refresh rewrites metadata', async () => {
    const path = join(root, 'device.json')
    const store = createFileDeviceStore({ path })
    const raw = generateKey()
    await store.saveSecret?.({ deviceId: 'device-1', key: raw })
    await store.save(await device())

    const loaded = await store.load()
    if (!loaded) throw new Error('expected a stored device')
    await store.save({ ...loaded, grant: 'refreshed-grant', grantExpiresAt: Date.now() + 120_000 })

    const refreshed = await store.load()
    expect(refreshed?.grant).toBe('refreshed-grant')
    expect(refreshed?.key).toBeInstanceOf(CryptoKey)
    const record = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
    expect(record.secret).toBe(raw)
  })

  it('applies the relay expiry rules and the allowExpired option', async () => {
    const store = createFileDeviceStore({ path: join(root, 'device.json') })
    await store.saveSecret?.({ deviceId: 'device-expired', key: generateKey() })
    await store.save(await device({ deviceId: 'device-expired', grantExpiresAt: Date.now() - 1 }))

    expect(await store.load()).toBeNull()
    expect((await store.load({ allowExpired: true }))?.deviceId).toBe('device-expired')
  })

  it('keeps a local device that has no relay grant', async () => {
    const store = createFileDeviceStore({ path: join(root, 'device.json') })
    await store.saveSecret?.({ deviceId: 'device-local', key: generateKey() })
    await store.save(
      await device({
        deviceId: 'device-local',
        wsUrl: 'ws://127.0.0.1:8788/ws',
        room: 'local',
        grant: '',
        grantExpiresAt: 0,
      })
    )

    expect((await store.load())?.deviceId).toBe('device-local')
  })

  it('clears the file and forgets the device', async () => {
    const path = join(root, 'device.json')
    const store = createFileDeviceStore({ path })
    await store.saveSecret?.({ deviceId: 'device-1', key: generateKey() })
    await store.save(await device())

    await store.clear()

    expect(await store.load()).toBeNull()
    await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' })
    // Clearing again is still a success.
    await expect(store.clear()).resolves.toBeUndefined()
  })

  it('ignores malformed JSON and a missing secret', async () => {
    const path = join(root, 'device.json')
    const store = createFileDeviceStore({ path })
    await writeFile(path, '{ not json')

    expect(await store.load()).toBeNull()

    // A valid record with no secret also falls back to pairing.
    await store.save(await device({ deviceId: 'device-no-secret' }))
    expect(await store.load()).toBeNull()
  })

  it('keeps the secret out of the file when an external secret store is configured', async () => {
    const path = join(root, 'device.json')
    const secrets = memorySecrets()
    const store = createFileDeviceStore({ path, secrets })
    const raw = generateKey()

    await store.saveSecret?.({ deviceId: 'device-1', key: raw })
    await store.save(await device())

    const text = await readFile(path, 'utf8')
    expect(text).not.toContain(raw)
    expect(JSON.parse(text)).not.toHaveProperty('secret')
    expect(secrets.values.get('device-1')).toBe(raw)
    expect((await store.load())?.key).toBeInstanceOf(CryptoKey)

    await store.clear()
    expect(secrets.values.has('device-1')).toBe(false)
  })

  it('clears an external secret when the JSON file is missing', async () => {
    const path = join(root, 'device.json')
    const secrets = memorySecrets()
    const store = createFileDeviceStore({ path, secrets })
    const raw = generateKey()

    await store.saveSecret?.({ deviceId: 'device-1', key: raw })
    await store.save(await device())
    await rm(path)

    await store.clear()
    expect(secrets.values.has('device-1')).toBe(false)
  })

  it.skipIf(process.platform === 'win32')(
    'tightens a pre-existing group/world-accessible directory',
    async () => {
      const directory = join(root, 'shared')
      await mkdir(directory, { recursive: true })
      await chmod(directory, 0o755)
      const warnings: string[] = []
      const store = createFileDeviceStore({
        path: join(directory, 'device.json'),
        onWarning: (message) => warnings.push(message),
      })

      await store.saveSecret?.({ deviceId: 'device-1', key: generateKey() })

      expect((await stat(directory)).mode & 0o777).toBe(0o700)
      expect(warnings).toEqual([])
    }
  )

  it('verifies that it can persist a key without leaving a probe behind', async () => {
    const store = createFileDeviceStore({ path: join(root, 'nested', 'device.json') })

    await expect(store.canStoreKey()).resolves.toBe(true)
    await expect(stat(join(root, 'nested', 'device.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })

  it.skipIf(process.platform === 'win32')(
    'creates owner-only file and directory modes',
    async () => {
      const path = join(root, 'nested', 'device.json')
      const store = createFileDeviceStore({ path })
      await store.saveSecret?.({ deviceId: 'device-1', key: generateKey() })
      await store.save(await device())

      const file = await stat(path)
      const directory = await stat(dirname(path))
      expect(file.mode & 0o777).toBe(0o600)
      expect(directory.mode & 0o777).toBe(0o700)
    }
  )
})

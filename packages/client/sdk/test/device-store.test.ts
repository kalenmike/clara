import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateKey, importSessionKey } from '@clara/crypto'
import { createBrowserDeviceStore } from '../src/device-store.browser.ts'
import { createMemoryDeviceStore } from '../src/device-store.ts'
import { ClaraStoredDeviceError } from '../src/errors.ts'

const store = createBrowserDeviceStore()

const RELAY_URL = 'wss://relay.example/room/room-1'
const GRANT = 'encoded.signature'

describe('device store', () => {
  beforeEach(async () => {
    await store.clear()
  })

  it('stores a non-extractable key and reads it back', async () => {
    const key = await importSessionKey(generateKey())
    await store.save({
      deviceId: 'device-1',
      label: 'Test device',
      wsUrl: RELAY_URL,
      room: 'room-1',
      grant: GRANT,
      grantExpiresAt: Date.now() + 60_000,
      fingerprint: 'fingerprint',
      key,
      createdAt: 1,
    })

    const loaded = await store.load()
    expect(loaded).toMatchObject({
      deviceId: 'device-1',
      label: 'Test device',
      room: 'room-1',
      grant: GRANT,
      fingerprint: 'fingerprint',
    })
    expect(loaded?.key).toBeInstanceOf(CryptoKey)
    expect(loaded?.key.extractable).toBe(false)
  })

  it('clears the stored device', async () => {
    const key = await importSessionKey(generateKey())
    await store.save({
      deviceId: 'device-2',
      label: 'Test device',
      wsUrl: 'ws://127.0.0.1:8788/ws',
      room: 'local',
      grant: '',
      grantExpiresAt: 0,
      fingerprint: 'fingerprint',
      key,
      createdAt: 1,
    })
    await store.clear()
    expect(await store.load()).toBeNull()
  })

  it('verifies that this runtime can persist a protected key', async () => {
    expect(await store.canStoreKey()).toBe(true)
    expect(await store.load()).toBeNull()
  })

  it('does not overwrite an existing device during the capability probe', async () => {
    const key = await importSessionKey(generateKey())
    await store.save({
      deviceId: 'device-3',
      label: 'Test device',
      wsUrl: RELAY_URL,
      room: 'room-1',
      grant: GRANT,
      grantExpiresAt: Date.now() + 60_000,
      fingerprint: 'fingerprint',
      key,
      createdAt: 1,
    })

    expect(await store.canStoreKey()).toBe(true)
    expect((await store.load())?.deviceId).toBe('device-3')
  })

  it('forgets a relay device with no stored grant', async () => {
    const key = await importSessionKey(generateKey())
    await store.save({
      deviceId: 'device-legacy',
      label: 'Legacy device',
      wsUrl: RELAY_URL,
      room: 'room-1',
      // A record from before grants has no grant fields; simulate the missing
      // fields on the wire shape the browser wrote.
      grant: undefined as unknown as string,
      grantExpiresAt: undefined as unknown as number,
      fingerprint: 'fingerprint',
      key,
      createdAt: 1,
    })

    expect(await store.load()).toBeNull()
  })

  it('forgets a relay device whose grant has expired', async () => {
    const key = await importSessionKey(generateKey())
    await store.save({
      deviceId: 'device-expired',
      label: 'Expired device',
      wsUrl: RELAY_URL,
      room: 'room-1',
      grant: GRANT,
      grantExpiresAt: Date.now() - 1,
      fingerprint: 'fingerprint',
      key,
      createdAt: 1,
    })

    expect(await store.load()).toBeNull()
  })

  it('can read an expired record only to write a refreshed grant', async () => {
    const key = await importSessionKey(generateKey())
    await store.save({
      deviceId: 'device-refresh',
      label: 'Refresh device',
      wsUrl: RELAY_URL,
      room: 'room-1',
      grant: GRANT,
      grantExpiresAt: Date.now() - 1,
      fingerprint: 'fingerprint',
      key,
      createdAt: 1,
    })

    expect(await store.load()).toBeNull()
    expect((await store.load({ allowExpired: true }))?.deviceId).toBe('device-refresh')
  })

  it('keeps a local device without a relay grant', async () => {
    const key = await importSessionKey(generateKey())
    await store.save({
      deviceId: 'device-local',
      label: 'Local device',
      wsUrl: 'ws://127.0.0.1:8788/ws',
      room: 'local',
      grant: '',
      grantExpiresAt: 0,
      fingerprint: 'fingerprint',
      key,
      createdAt: 1,
    })

    expect((await store.load())?.deviceId).toBe('device-local')
  })

  describe('with a record the engine cannot decode', () => {
    const saveLocal = async (key: CryptoKey) =>
      store.save({
        deviceId: 'device-unreadable',
        label: 'Unreadable device',
        wsUrl: 'ws://127.0.0.1:8788/ws',
        room: 'local',
        grant: '',
        grantExpiresAt: 0,
        fingerprint: 'fingerprint',
        key,
        createdAt: 1,
      })

    afterEach(() => vi.restoreAllMocks())

    it.each([undefined, null])('reports a value read back as %s', async (value) => {
      await saveLocal(await importSessionKey(generateKey()))
      vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(() => settledRequest(value))

      await expect(store.load()).rejects.toBeInstanceOf(ClaraStoredDeviceError)
    })

    it('reports a record whose key is missing', async () => {
      await saveLocal(null as unknown as CryptoKey)
      await expect(store.load()).rejects.toBeInstanceOf(ClaraStoredDeviceError)
    })

    it('still reads as never paired when nothing is stored', async () => {
      vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(() => settledRequest(undefined))
      expect(await store.load()).toBeNull()
    })
  })
})

function settledRequest(result: unknown): IDBRequest {
  const value = { result, onsuccess: null as (() => void) | null, onerror: null }
  queueMicrotask(() => value.onsuccess?.())
  return value as unknown as IDBRequest
}

describe('memory device store', () => {
  it('stores a device and applies the relay expiry check', async () => {
    const memory = createMemoryDeviceStore()
    const key = await importSessionKey(generateKey())
    await memory.save({
      deviceId: 'memory-1',
      label: 'Memory',
      wsUrl: 'wss://relay.example/room/room-1',
      room: 'room-1',
      grant: 'grant',
      grantExpiresAt: Date.now() - 1,
      fingerprint: 'fingerprint',
      key,
      createdAt: 1,
    })
    expect(await memory.load()).toBeNull()
    expect((await memory.load({ allowExpired: true }))?.deviceId).toBe('memory-1')
    await memory.clear()
    expect(await memory.load({ allowExpired: true })).toBeNull()
  })
})

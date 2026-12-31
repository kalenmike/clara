import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiInfo } from '@clara/api-contract'
import { generateKey, importSessionKey } from '@clara/crypto'
import type { ClaraClient, ClientHandle } from '../src/client.ts'
import { ClaraConnectionManager } from '../src/connection.ts'
import { createMemoryDeviceStore } from '../src/device-store.ts'
import type { StoredDevice } from '../src/device-store.ts'
import { ClaraDeviceStoreError } from '../src/errors.ts'
import type { RelayTransportStatus } from '../src/transport/relay.ts'

const RELAY_URL = 'wss://relay.example/room/room-1'

function hubInfo(protocol = 5): ApiInfo {
  return {
    server: { version: '0.1.0', protocol, startedAt: 1, pid: 1 },
    harness: { configured: true, generation: 1, paired: 1, online: 1, lastError: null },
    agent: { version: '0.1.0', protocol },
    api: { version: 'v1', openapi: '/openapi.json', docs: '/docs' },
  }
}

function fakeHandle(status: RelayTransportStatus = { state: 'idle', error: null, agent: null }) {
  const listeners = new Set<(value: RelayTransportStatus) => void>()
  const client = {
    server: { status: vi.fn() },
    event: { subscribe: async function* () {} },
  } as unknown as ClaraClient
  const close = vi.fn()
  const handle: ClientHandle = {
    client,
    close,
    enroll: vi.fn(),
    control: {
      send: vi.fn(),
      subscribePush: () => () => {},
      subscribeNotification: () => () => {},
      requestSync: vi.fn(),
      fetch: vi.fn() as unknown as typeof globalThis.fetch,
    },
    subscribeStatus: (listener) => {
      listeners.add(listener)
      listener(status)
      return () => listeners.delete(listener)
    },
  }
  return { handle, close }
}

async function storedDevice(overrides: Partial<StoredDevice> = {}): Promise<StoredDevice> {
  return {
    deviceId: 'device-1',
    label: 'Test device',
    wsUrl: RELAY_URL,
    room: 'room-1',
    grant: 'grant',
    grantExpiresAt: Date.now() + 60_000,
    fingerprint: 'fingerprint',
    key: await importSessionKey(generateKey()),
    createdAt: 1,
    ...overrides,
  }
}

const managers: ClaraConnectionManager[] = []

function managerWith(
  device: StoredDevice,
  overrides: Partial<ConstructorParameters<typeof ClaraConnectionManager>[0]> = {}
) {
  const manager = new ClaraConnectionManager({
    storage: createMemoryDeviceStore(device),
    createHandle: () => fakeHandle().handle,
    probe: async () => hubInfo(),
    ...overrides,
  })
  managers.push(manager)
  return manager
}

afterEach(() => {
  for (const manager of managers.splice(0)) manager.close()
})

describe('ClaraConnectionManager', () => {
  it('boots a stored device and installs the client', async () => {
    const device = await storedDevice()
    const manager = managerWith(device)

    await expect(manager.boot()).resolves.toBe(true)

    const snapshot = manager.getSnapshot()
    expect(snapshot.status).toBe('connected')
    expect(snapshot.bootSource).toBe('stored')
    expect(snapshot.config?.deviceId).toBe('device-1')
    expect(snapshot.client).not.toBeNull()
    expect(snapshot.hub?.server.protocol).toBe(5)
    expect(snapshot.generation).toBe(1)
  })

  it('explains a device store it cannot open instead of looking unpaired', async () => {
    const storage = createMemoryDeviceStore()
    storage.load = async () => {
      throw new ClaraDeviceStoreError()
    }
    const manager = managerWith(await storedDevice(), { storage })

    await expect(manager.boot()).resolves.toBe(false)

    const snapshot = manager.getSnapshot()
    expect(snapshot.status).toBe('error')
    expect(snapshot.error).toContain('pairing data saved on this device')
    expect(snapshot.booting).toBe(false)
  })

  it('fails clearly when the hub protocol does not match', async () => {
    const manager = managerWith(await storedDevice(), { probe: async () => hubInfo(3) })

    await expect(manager.boot()).resolves.toBe(false)
    expect(manager.getSnapshot().status).toBe('error')
    expect(manager.getSnapshot().error).toContain('protocol 5')
    expect(manager.getSnapshot().error).toContain('reports 3')
    expect(manager.getSnapshot().client).toBeNull()
  })

  it('keeps the current client when a manual reconnect fails', async () => {
    let probe = async () => hubInfo()
    const manager = managerWith(await storedDevice(), {
      probe: () => probe(),
    })
    await manager.boot()
    const connectedClient = manager.getSnapshot().client

    probe = async () => {
      throw new Error('hub is down')
    }
    await expect(manager.reconnect()).resolves.toBe(false)
    expect(manager.getSnapshot().status).toBe('connected')
    expect(manager.getSnapshot().client).toBe(connectedClient)
    expect(manager.getSnapshot().reconnectError).toContain('hub is down')
  })

  it('clears the stored device and chat state on disconnect', async () => {
    const storage = createMemoryDeviceStore(await storedDevice())
    const manager = new ClaraConnectionManager({
      storage,
      createHandle: () => fakeHandle().handle,
      probe: async () => hubInfo(),
    })
    managers.push(manager)
    await manager.boot()

    manager.disconnect()

    expect(manager.getSnapshot().status).toBe('disconnected')
    expect(manager.getSnapshot().client).toBeNull()
    await expect(storage.load({ allowExpired: true })).resolves.toBeNull()
  })
})

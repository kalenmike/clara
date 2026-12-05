import { createServer, type Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  base64UrlToBytes,
  bytesToBase64Url,
  deriveV4SessionKeys,
  generateEphemeralKeyPair,
  generateKey,
  open,
  randomBytes,
  seal,
  utf8,
  type V4SessionKeys,
} from '@clara/crypto'
import type { ApiInfo } from '@clara/api-contract'
import {
  PROTOCOL_VERSION,
  type ClientHelloFrameV4,
  type ClaraAction,
  type ClaraState,
  type HubHelloFrameV4,
  type PairingPayload,
} from '@clara/shared-types'
import { ClaraConnectionManager } from '../src/connection.ts'
import {
  createMemoryDeviceStore,
  type ClaraDeviceSecret,
  type ClaraDeviceStore,
  type StoredDevice,
} from '../src/device-store.ts'
import { createNodePlatform } from '../src/node.ts'

function hubInfo(): ApiInfo {
  return {
    server: { version: '0.1.0', protocol: PROTOCOL_VERSION, startedAt: 1, pid: 1 },
    harness: { configured: true, generation: 1, paired: 1, online: 1, lastError: null },
    agent: { version: '0.1.0', protocol: PROTOCOL_VERSION },
    api: { version: 'v1', openapi: '/openapi.json', docs: '/docs' },
  }
}

type EnrollmentHub = {
  wsUrl: string
  enrollToken: string
  enrolledKeys: string[]
  closed: Promise<void>
  close: () => Promise<void>
}

async function startEnrollmentHub(): Promise<EnrollmentHub> {
  const enrollToken = generateKey()
  const enrolledKeys: string[] = []
  let onClosed = () => {}
  const closed = new Promise<void>((resolve) => {
    onClosed = resolve
  })

  const server: Server = createServer()
  const wss = new WebSocketServer({ server })
  wss.on('connection', (socket) => {
    socket.on('close', () => onClosed())
    attachEnrollmentHub(socket, enrollToken, enrolledKeys)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No test server address')

  return {
    wsUrl: `ws://127.0.0.1:${address.port}/ws`,
    enrollToken,
    enrolledKeys,
    closed,
    close: async () => {
      await new Promise<void>((resolve) => wss.close(() => resolve()))
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

function pairingPayload(hub: EnrollmentHub): PairingPayload {
  return {
    v: PROTOCOL_VERSION,
    wsUrl: hub.wsUrl,
    room: 'local',
    enrollId: 'enroll-1',
    enrollToken: hub.enrollToken,
    fingerprint: 'pairing-fingerprint',
    expiresAt: Date.now() + 60_000,
  }
}

function observableStore(): {
  storage: ClaraDeviceStore
  events: string[]
  secrets: ClaraDeviceSecret[]
  saved: StoredDevice[]
} {
  const memory = createMemoryDeviceStore()
  const events: string[] = []
  const secrets: ClaraDeviceSecret[] = []
  const saved: StoredDevice[] = []
  return {
    events,
    secrets,
    saved,
    storage: {
      load: (options) => memory.load(options),
      save: async (device) => {
        events.push('save')
        saved.push(device)
        await memory.save(device)
      },
      clear: () => memory.clear(),
      canStoreKey: () => memory.canStoreKey(),
      saveSecret: async (secret) => {
        events.push('secret')
        secrets.push(secret)
      },
    },
  }
}

const managers: ClaraConnectionManager[] = []
const hubs: EnrollmentHub[] = []

afterEach(async () => {
  for (const manager of managers.splice(0)) manager.close()
  for (const hub of hubs.splice(0)) await hub.close()
})

describe('enrollment secret plumbing', () => {
  it('hands the raw device key to a store that can persist it', async () => {
    const hub = await startEnrollmentHub()
    hubs.push(hub)
    const { storage, events, secrets, saved } = observableStore()
    const manager = new ClaraConnectionManager({
      storage,
      platform: createNodePlatform(),
      probe: async () => hubInfo(),
    })
    managers.push(manager)

    await expect(manager.connectPairing(pairingPayload(hub))).resolves.toBe(true)

    expect(secrets).toHaveLength(1)
    const secret = secrets[0]
    expect(secret?.deviceId).toBe(saved[0]?.deviceId)
    expect(base64UrlToBytes(secret?.key ?? '')).toHaveLength(32)
    expect(hub.enrolledKeys).toEqual([secret?.key])
    // The secret is saved before the metadata record that references it.
    expect(events).toEqual(['secret', 'save'])
    expect(saved[0]?.deviceId).toBe(secret?.deviceId)
    expect(manager.getSnapshot().status).toBe('connected')
  })

  it('fails pairing with an actionable message when the secret cannot be saved', async () => {
    const hub = await startEnrollmentHub()
    hubs.push(hub)
    const { storage, saved } = observableStore()
    storage.saveSecret = async () => {
      throw new Error('the device store is read-only')
    }
    const manager = new ClaraConnectionManager({
      storage,
      platform: createNodePlatform(),
      probe: async () => hubInfo(),
    })
    managers.push(manager)

    await expect(manager.connectPairing(pairingPayload(hub))).resolves.toBe(false)

    const snapshot = manager.getSnapshot()
    expect(snapshot.status).toBe('error')
    expect(snapshot.error).toContain('the device store is read-only')
    expect(snapshot.error).toMatch(/revoke/i)
    expect(snapshot.error).toMatch(/pair again/i)
    expect(snapshot.client).toBeNull()
    expect(saved).toHaveLength(0)
    // The failed enrollment closes the socket rather than leaving it open.
    await expect(hub.closed).resolves.toBeUndefined()
  })
})

function attachEnrollmentHub(socket: WebSocket, enrollToken: string, enrolledKeys: string[]): void {
  let keys: V4SessionKeys | null = null
  let sid = ''
  let sendSeq = 0
  let chain = Promise.resolve()

  const send = (payload: ClaraAction | ClaraState): void => {
    chain = chain.then(async () => {
      if (!keys) return
      const seq = sendSeq
      sendSeq += 1
      const box = await seal(
        keys.s2c,
        { sid, direction: 's2c', seq },
        utf8(JSON.stringify(payload))
      )
      socket.send(
        JSON.stringify({
          t: 'sealed',
          v: PROTOCOL_VERSION,
          sid,
          seq,
          iv: box.iv,
          ct: box.ct,
        })
      )
    })
  }

  socket.on('message', (data) => {
    void handle(data.toString())
  })

  async function handle(text: string): Promise<void> {
    const frame = JSON.parse(text) as Record<string, unknown>
    if (frame.t === 'hello') {
      sid = String(frame.sid)
      const hello = frame as unknown as ClientHelloFrameV4
      const ephemeral = await generateEphemeralKeyPair()
      const nonce = bytesToBase64Url(randomBytes(16))
      const material = await deriveV4SessionKeys({
        staticKey: enrollToken,
        sid,
        nonceC: hello.nonce,
        nonceS: nonce,
        ephC: hello.eph,
        ephS: ephemeral.publicKey,
        privateKey: ephemeral.privateKey,
        peerPublicKey: hello.eph,
      })
      const hubHello: HubHelloFrameV4 = {
        t: 'hello',
        v: PROTOCOL_VERSION,
        sid,
        nonce,
        role: 'agent',
        eph: ephemeral.publicKey,
        mac: material.mac,
      }
      socket.send(JSON.stringify(hubHello))
      keys = material.keys
      send({
        type: 'ready',
        agent: { version: 'test', protocol: PROTOCOL_VERSION },
      })
      return
    }

    if (frame.t !== 'sealed' || !keys) return
    const plaintext = await open(
      keys.c2s,
      { sid, direction: 'c2s', seq: Number(frame.seq) },
      { iv: String(frame.iv), ct: String(frame.ct) }
    )
    const payload = JSON.parse(new TextDecoder().decode(plaintext)) as ClaraAction

    if (payload.type === 'ready.ack') return
    if (payload.type === 'device.enroll') {
      enrolledKeys.push(payload.key)
      send({
        type: 'device.enrolled',
        deviceId: payload.deviceId,
        fingerprint: 'enrolled-fingerprint',
        label: payload.label ?? 'Clara device',
        relayGrant: { grant: 'device-grant', expiresAt: Date.now() + 60_000 },
      })
    }
  }
}

import { afterEach, describe, expect, it } from 'vitest'
import {
  bytesToBase64Url,
  deriveV4SessionKeys,
  generateEphemeralKeyPair,
  generateKey,
  open,
  randomBytes,
  seal,
  utf8,
  verifyV4HelloMac,
  type V4SessionKeys,
} from '@clara/crypto'
import {
  PROTOCOL_VERSION,
  type AdapterAction,
  type AdapterState,
  type ClaraAction,
  type ClaraState,
  type ClientHelloFrameV4,
  type HubHelloFrameV4,
  type WireFrame,
} from '@clara/shared-types'
import { HubAccessGate } from '../src/access/gate.ts'
import { mergeAccessLimits, type AccessLimits } from '../src/access/limits.ts'
import type { Connection, TransportKind } from '../src/access/types.ts'
import { Agent, type AdapterSessionHandler } from '../src/agent.ts'
import type { ApiApp } from '../src/api/context.ts'
import type { DeviceRegistry } from '../src/store/devices.ts'

type Client = {
  sid: string
  keys: V4SessionKeys
  sendSeq: number
  connection: Connection
}

type Harness = {
  agent: Agent
  gate: HubAccessGate
  frames: WireFrame[]
  devices: TestDevices
  adapters: TestAdapters
}

type TestDevices = {
  registry: DeviceRegistry
  revoke: () => void
  restore: () => void
}

type TestAdapters = {
  handler: AdapterSessionHandler
  revoke: () => void
  restore: () => void
}

const DEVICE_ID = 'conformance-device-0001'
const ADAPTER_ID = 'conformance-adapter-0001'
const ENROLL_ID = 'conformance-enroll-0001'
const API: ApiApp = {
  fetch: async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  openapi: async () => ({}),
}

const agents: Agent[] = []

afterEach(() => {
  for (const agent of agents.splice(0)) agent.close()
})

function createDevices(): TestDevices {
  const pairingToken = generateKey()
  let deviceKey = pairingToken
  let active = false
  let deviceId = DEVICE_ID
  const registry: DeviceRegistry = {
    findPairingToken: async (id) =>
      id === ENROLL_ID
        ? {
            id: ENROLL_ID,
            token: pairingToken,
            fingerprint: 'enroll-fingerprint',
            expiresAt: Date.now() + 60_000,
          }
        : undefined,
    findActiveDevice: async (id) =>
      active && id === deviceId
        ? { id, key: deviceKey, label: 'Conformance device', fingerprint: 'device-fingerprint' }
        : undefined,
    isActive: (id) => active && id === deviceId,
    enrollDevice: async (input) => {
      deviceId = input.deviceId
      deviceKey = input.key
      active = true
      return {
        id: input.deviceId,
        label: input.label,
        fingerprint: 'device-fingerprint',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        lastSeenAt: Date.now(),
      }
    },
    touchDevice: () => undefined,
  }
  return {
    registry,
    revoke: () => {
      active = false
    },
    restore: () => {
      active = true
    },
  }
}

function createAdapters(): TestAdapters {
  const adapterKey = generateKey()
  let active = true
  const handler: AdapterSessionHandler = {
    pairingToken: async () => undefined,
    credential: async (id) =>
      active && id === ADAPTER_ID
        ? { adapterId: ADAPTER_ID, harnessId: 'harness-conformance', key: adapterKey }
        : undefined,
    isActive: (id) => active && id === ADAPTER_ID,
    enroll: async () => ({
      connection: { id: 'connection-conformance', harnessId: 'harness-conformance', label: 'Test' },
      reconnected: false,
    }),
    setLive: async () => undefined,
    clearLive: async () => undefined,
  }
  return {
    handler,
    revoke: () => {
      active = false
    },
    restore: () => {
      active = true
    },
  }
}

function createHarness(
  transport: TransportKind,
  options: { limits?: AccessLimits; devices?: TestDevices; adapters?: TestAdapters } = {}
): Harness {
  const devices = options.devices ?? createDevices()
  const adapters = options.adapters ?? createAdapters()
  const frames: WireFrame[] = []
  const gate = new HubAccessGate({
    devices: devices.registry,
    adapters: adapters.handler,
    ...(options.limits ? { limits: options.limits } : {}),
  })
  const agent = new Agent({
    api: API,
    devices: devices.registry,
    adapters: adapters.handler,
    access: gate,
    info: { version: 'test', protocol: PROTOCOL_VERSION },
    send: (frame) => frames.push(frame),
    transport,
    ...(options.limits ? { limits: options.limits } : {}),
  })
  agents.push(agent)
  return { agent, gate, frames, devices, adapters }
}

function connection(
  transport: TransportKind,
  id: string,
  frames: WireFrame[],
  grantId?: string
): Connection {
  return {
    id,
    transport,
    hints: transport === 'relay' ? { role: 'client', grantId: grantId ?? id, peerId: id } : {},
    send: (frame) => frames.push(frame),
    close: () => undefined,
  }
}

async function helloFrame(
  sid: string,
  identity: { deviceId: string } | { enrollId: string } | { adapter: true; adapterId: string }
): Promise<ClientHelloFrameV4> {
  const ephemeral = await generateEphemeralKeyPair()
  return {
    t: 'hello',
    v: PROTOCOL_VERSION,
    sid,
    nonce: bytesToBase64Url(randomBytes(16)),
    role: 'client',
    eph: ephemeral.publicKey,
    ...identity,
  }
}

async function openClient(
  agent: Agent,
  frames: WireFrame[],
  key: string,
  identity: { deviceId: string } | { enrollId: string } | { adapter: true; adapterId: string },
  source: Connection,
  sid = bytesToBase64Url(randomBytes(16))
): Promise<Client> {
  const ephemeral = await generateEphemeralKeyPair()
  const hello: ClientHelloFrameV4 = {
    t: 'hello',
    v: PROTOCOL_VERSION,
    sid,
    nonce: bytesToBase64Url(randomBytes(16)),
    role: 'client',
    eph: ephemeral.publicKey,
    ...identity,
  }
  agent.handleMessage(JSON.stringify(hello), source)

  const hubHello = await waitFor(() =>
    frames.find(
      (frame): frame is HubHelloFrameV4 =>
        frame.t === 'hello' && frame.role === 'agent' && frame.sid === sid
    )
  )
  const input = {
    staticKey: key,
    sid,
    nonceC: hello.nonce,
    nonceS: hubHello.nonce,
    ephC: hello.eph,
    ephS: hubHello.eph,
    privateKey: ephemeral.privateKey,
    peerPublicKey: hubHello.eph,
  }
  expect(await verifyV4HelloMac({ ...input, mac: hubHello.mac })).toBe(true)
  const keys = (await deriveV4SessionKeys(input)).keys
  return { sid, keys, sendSeq: 0, connection: source }
}

async function send(
  client: Client,
  agent: Agent,
  payload: ClaraAction | AdapterAction
): Promise<void> {
  const seq = client.sendSeq
  client.sendSeq += 1
  const box = await seal(
    client.keys.c2s,
    { sid: client.sid, direction: 'c2s', seq },
    utf8(JSON.stringify(payload))
  )
  agent.handleMessage(
    JSON.stringify({
      t: 'sealed',
      v: PROTOCOL_VERSION,
      sid: client.sid,
      seq,
      iv: box.iv,
      ct: box.ct,
    }),
    client.connection
  )
}

async function sendFrame(client: Client, agent: Agent, frame: WireFrame): Promise<void> {
  agent.handleMessage(JSON.stringify(frame), client.connection)
}

async function readPayloads(
  client: Client,
  frames: WireFrame[]
): Promise<Array<ClaraAction | ClaraState | AdapterState>> {
  const payloads: Array<ClaraAction | ClaraState | AdapterState> = []
  for (const frame of frames) {
    if (frame.t !== 'sealed' || frame.sid !== client.sid) continue
    const plaintext = await open(
      client.keys.s2c,
      { sid: client.sid, direction: 's2c', seq: frame.seq },
      frame
    )
    payloads.push(
      JSON.parse(new TextDecoder().decode(plaintext)) as ClaraAction | ClaraState | AdapterState
    )
  }
  return payloads
}

async function waitFor<T>(
  read: () => T | undefined | Promise<T | undefined>,
  timeout = 2_000
): Promise<T> {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const value = await read()
    if (value !== undefined) return value
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('Timed out waiting for a frame')
}

const transports: Array<{
  name: TransportKind
  make: (id: string, frames: WireFrame[], grantId?: string) => Connection
}> = [
  { name: 'local', make: (id, frames) => connection('local', id, frames) },
  { name: 'relay', make: (id, frames, grantId) => connection('relay', id, frames, grantId) },
]

describe.each(transports)('$name access conformance', (transport) => {
  it('pairs, connects, acts, revokes, and rejects a reconnect', async () => {
    const harness = createHarness(transport.name)
    const enrollConnection = transport.make('enroll-peer', harness.frames, ENROLL_ID)
    const pairing = await harness.devices.registry.findPairingToken(ENROLL_ID)
    expect(pairing).toBeDefined()
    const enrollment = await openClient(
      harness.agent,
      harness.frames,
      pairing!.token,
      { enrollId: ENROLL_ID },
      enrollConnection,
      'enroll-session'
    )
    const deviceKey = generateKey()
    await send(enrollment, harness.agent, {
      type: 'device.enroll',
      deviceId: DEVICE_ID,
      key: deviceKey,
      label: 'Conformance device',
    })
    const enrolled = await waitFor(async () => {
      const payloads = await readPayloads(enrollment, harness.frames)
      return payloads.find((payload) => payload.type === 'device.enrolled')
    })
    expect(enrolled).toMatchObject({ type: 'device.enrolled', deviceId: DEVICE_ID })

    const deviceConnection = transport.make('device-peer', harness.frames, DEVICE_ID)
    const client = await openClient(
      harness.agent,
      harness.frames,
      deviceKey,
      { deviceId: DEVICE_ID },
      deviceConnection,
      'device-session'
    )
    await send(client, harness.agent, {
      type: 'ready.ack',
      agent: { version: 'test', protocol: PROTOCOL_VERSION },
    })
    await send(client, harness.agent, {
      type: 'http.request',
      id: 'before-revoke',
      method: 'GET',
      path: '/v1/info',
    })
    const states = await waitFor(async () => {
      const values = await readPayloads(client, harness.frames)
      return values.some((payload) => payload.type === 'http.end') ? values : undefined
    })
    expect(
      states.some((payload) => payload.type === 'http.response' && payload.status === 200)
    ).toBe(true)

    harness.devices.revoke()
    harness.gate.revoke('client', DEVICE_ID)
    const error = await waitFor(() => harness.frames.find((frame) => frame.t === 'error'))
    expect(error).toMatchObject({ code: 'revoked_device' })
    expect(harness.agent.getSnapshot()).toHaveLength(0)

    const reconnectConnection = transport.make('device-reconnect', harness.frames, DEVICE_ID)
    const reconnectHello = await helloFrame('device-reconnect-session', { deviceId: DEVICE_ID })
    harness.agent.handleMessage(JSON.stringify(reconnectHello), reconnectConnection)
    const rejected = await waitFor(() =>
      harness.frames.find(
        (frame) => frame.t === 'error' && frame.sid === 'device-reconnect-session'
      )
    )
    expect(rejected).toMatchObject({ code: 'unknown_device' })
  })

  it('rejects spoofed transport hints before a handshake', async () => {
    const harness = createHarness(transport.name)
    harness.devices.restore()
    const deviceKey = generateKey()
    await harness.devices.registry.enrollDevice({
      pairingTokenId: ENROLL_ID,
      deviceId: DEVICE_ID,
      key: deviceKey,
      label: 'Spoof target',
    })

    const spoofedGrant: Connection = {
      ...connection(transport.name, 'spoof-peer', harness.frames, 'other-device'),
      hints: { grantId: 'other-device' },
    }
    const hello = await helloFrame('spoof-grant-session', { deviceId: DEVICE_ID })
    harness.agent.handleMessage(JSON.stringify(hello), spoofedGrant)
    const error = await waitFor(() =>
      harness.frames.find((frame) => frame.t === 'error' && frame.sid === 'spoof-grant-session')
    )
    expect(error).toMatchObject({ code: 'invalid_device' })
    expect(harness.agent.sessionCount).toBe(0)

    const spoofedRole: Connection = {
      ...connection(transport.name, 'spoof-role', harness.frames, DEVICE_ID),
      hints: { role: 'agent' },
    }
    const roleHello = await helloFrame('spoof-role-session', { deviceId: DEVICE_ID })
    harness.agent.handleMessage(JSON.stringify(roleHello), spoofedRole)
    const roleError = await waitFor(() =>
      harness.frames.find((frame) => frame.t === 'error' && frame.sid === 'spoof-role-session')
    )
    expect(roleError).toMatchObject({ code: 'invalid_device' })

    const spoofedPeer: Connection = {
      ...connection(transport.name, 'spoof-peer-id', harness.frames, DEVICE_ID),
      hints: { peerId: 'other-peer' },
    }
    const peerHello = await helloFrame('spoof-peer-session', { deviceId: DEVICE_ID })
    harness.agent.handleMessage(JSON.stringify(peerHello), spoofedPeer)
    const peerError = await waitFor(() =>
      harness.frames.find((frame) => frame.t === 'error' && frame.sid === 'spoof-peer-session')
    )
    expect(peerError).toMatchObject({ code: 'invalid_device' })
  })

  it('rejects cross-peer session access and keeps the owner working', async () => {
    const harness = createHarness(transport.name)
    harness.devices.restore()
    const deviceKey = generateKey()
    await harness.devices.registry.enrollDevice({
      pairingTokenId: ENROLL_ID,
      deviceId: DEVICE_ID,
      key: deviceKey,
      label: 'Owner',
    })
    const ownerConnection = transport.make('owner-peer', harness.frames, DEVICE_ID)
    const owner = await openClient(
      harness.agent,
      harness.frames,
      deviceKey,
      { deviceId: DEVICE_ID },
      ownerConnection,
      'owner-session'
    )
    const attackerConnection = transport.make('attacker-peer', harness.frames, DEVICE_ID)
    const attacker = await openClient(
      harness.agent,
      harness.frames,
      deviceKey,
      { deviceId: DEVICE_ID },
      attackerConnection,
      'attacker-session'
    )

    const seq = attacker.sendSeq
    attacker.sendSeq += 1
    const box = await seal(
      attacker.keys.c2s,
      { sid: owner.sid, direction: 'c2s', seq },
      utf8(JSON.stringify({ type: 'ready.ack', agent: { version: 'test', protocol: 1 } }))
    )
    await sendFrame(attacker, harness.agent, {
      t: 'sealed',
      v: PROTOCOL_VERSION,
      sid: owner.sid,
      seq,
      iv: box.iv,
      ct: box.ct,
    })

    expect(harness.agent.getSnapshot().some((session) => session.sid === owner.sid)).toBe(true)
    await send(owner, harness.agent, {
      type: 'ready.ack',
      agent: { version: 'test', protocol: PROTOCOL_VERSION },
    })
    await send(owner, harness.agent, {
      type: 'http.request',
      id: 'owner-still-works',
      method: 'GET',
      path: '/v1/info',
    })
    const states = await waitFor(async () => {
      const values = await readPayloads(owner, harness.frames)
      return values.some((payload) => payload.type === 'http.end') ? values : undefined
    })
    expect(
      states.some((payload) => payload.type === 'http.response' && payload.status === 200)
    ).toBe(true)
  })

  it('rejects a replayed sequence', async () => {
    const harness = createHarness(transport.name)
    harness.devices.restore()
    const deviceKey = generateKey()
    await harness.devices.registry.enrollDevice({
      pairingTokenId: ENROLL_ID,
      deviceId: DEVICE_ID,
      key: deviceKey,
      label: 'Replay',
    })
    const source = transport.make('replay-peer', harness.frames, DEVICE_ID)
    const client = await openClient(
      harness.agent,
      harness.frames,
      deviceKey,
      { deviceId: DEVICE_ID },
      source,
      'replay-session'
    )
    await send(client, harness.agent, {
      type: 'ready.ack',
      agent: { version: 'test', protocol: PROTOCOL_VERSION },
    })
    const replay = harness.frames.find((frame) => frame.t === 'sealed' && frame.sid === client.sid)
    expect(replay).toBeDefined()
    if (replay?.t !== 'sealed') throw new Error('Missing sealed frame')
    await sendFrame(client, harness.agent, replay)
    const error = await waitFor(() =>
      harness.frames.find((frame) => frame.t === 'error' && frame.sid === client.sid)
    )
    expect(error).toMatchObject({ code: 'protocol_error' })
    expect(harness.agent.sessionCount).toBe(0)
  })

  it('revokes an adapter on its next action', async () => {
    const harness = createHarness(transport.name)
    const credential = await harness.adapters.handler.credential(ADAPTER_ID)
    if (!credential) throw new Error('Missing test adapter credential')
    const adapterConnection = transport.make('adapter-peer', harness.frames, ADAPTER_ID)
    const adapter = await openClient(
      harness.agent,
      harness.frames,
      credential.key,
      { adapter: true, adapterId: ADAPTER_ID },
      adapterConnection,
      'adapter-session'
    )
    await send(adapter, harness.agent, {
      type: 'ready.ack',
      agent: { version: 'test', protocol: PROTOCOL_VERSION },
    })

    harness.adapters.revoke()
    await send(adapter, harness.agent, { type: 'ping', at: Date.now() })
    const error = await waitFor(() =>
      harness.frames.find((frame) => frame.t === 'error' && frame.sid === adapter.sid)
    )
    expect(error).toMatchObject({ code: 'revoked_device' })
    expect(harness.agent.sessionCount).toBe(0)
  })

  it('enforces per-identity limits across connections and reconnect', async () => {
    const limits = mergeAccessLimits({
      client: {
        framesPerSecond: 1,
        frameBurst: 1,
        bytesPerSecond: 1024,
        byteBurst: 1024,
      },
      maxConnectionsPerClient: 1,
      maxRequestsPerClient: 1,
      helloWindowMs: 60_000,
      maxHellosPerWindow: 100,
      maxIdentityHellosPerWindow: 100,
    })
    const harness = createHarness(transport.name, { limits })
    harness.devices.restore()
    const deviceKey = generateKey()
    await harness.devices.registry.enrollDevice({
      pairingTokenId: ENROLL_ID,
      deviceId: DEVICE_ID,
      key: deviceKey,
      label: 'Limited',
    })
    const firstConnection = transport.make('limited-peer-1', harness.frames, DEVICE_ID)
    const first = await openClient(
      harness.agent,
      harness.frames,
      deviceKey,
      { deviceId: DEVICE_ID },
      firstConnection,
      'limited-session-1'
    )
    await send(first, harness.agent, {
      type: 'ready.ack',
      agent: { version: 'test', protocol: PROTOCOL_VERSION },
    })

    const secondConnection = transport.make('limited-peer-2', harness.frames, DEVICE_ID)
    const secondHello = await helloFrame('limited-session-2', { deviceId: DEVICE_ID })
    harness.agent.handleMessage(JSON.stringify(secondHello), secondConnection)
    const limitError = await waitFor(() =>
      harness.frames.find((frame) => frame.t === 'error' && frame.sid === 'limited-session-2')
    )
    expect(limitError).toMatchObject({ code: 'not_allowed' })

    // The first connection has used its one-frame burst. A reconnect under the
    // same identity does not get a fresh bucket.
    await send(first, harness.agent, { type: 'ping', at: Date.now() })
    const frameError = await waitFor(() =>
      harness.frames.find((frame) => frame.t === 'error' && frame.sid === first.sid)
    )
    expect(frameError).toMatchObject({ code: 'rate_limited' })
  })
})

describe('shared access authority', () => {
  it('shares one identity bucket across local and relay connections', async () => {
    const limits = mergeAccessLimits({
      client: {
        framesPerSecond: 1,
        frameBurst: 1,
        bytesPerSecond: 1024,
        byteBurst: 1024,
      },
      maxConnectionsPerClient: 1,
      helloWindowMs: 60_000,
      maxHellosPerWindow: 100,
      maxIdentityHellosPerWindow: 100,
    })
    const devices = createDevices()
    devices.restore()
    const deviceKey = generateKey()
    await devices.registry.enrollDevice({
      pairingTokenId: ENROLL_ID,
      deviceId: DEVICE_ID,
      key: deviceKey,
      label: 'Shared',
    })
    const gate = new HubAccessGate({ devices: devices.registry, limits })
    const frames: WireFrame[] = []
    const local = new Agent({
      api: API,
      devices: devices.registry,
      access: gate,
      info: { version: 'test', protocol: PROTOCOL_VERSION },
      send: (frame) => frames.push(frame),
      transport: 'local',
    })
    const relay = new Agent({
      api: API,
      devices: devices.registry,
      access: gate,
      info: { version: 'test', protocol: PROTOCOL_VERSION },
      send: (frame) => frames.push(frame),
      transport: 'relay',
    })
    agents.push(local, relay)

    const localConnection = connection('local', 'shared-local', frames)
    const localClient = await openClient(
      local,
      frames,
      deviceKey,
      { deviceId: DEVICE_ID },
      localConnection,
      'shared-local-session'
    )
    await send(localClient, local, {
      type: 'ready.ack',
      agent: { version: 'test', protocol: PROTOCOL_VERSION },
    })

    const relayConnection = connection('relay', 'shared-relay', frames, DEVICE_ID)
    const relayHello = await helloFrame('shared-relay-session', { deviceId: DEVICE_ID })
    relay.handleMessage(JSON.stringify(relayHello), relayConnection)
    const error = await waitFor(() =>
      frames.find((frame) => frame.t === 'error' && frame.sid === 'shared-relay-session')
    )
    expect(error).toMatchObject({ code: 'not_allowed' })
  })
})

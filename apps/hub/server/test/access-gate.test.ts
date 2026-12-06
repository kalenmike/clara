import { describe, expect, it, vi } from 'vitest'
import { HubAccessGate } from '../src/access/gate.ts'
import { mergeAccessLimits } from '../src/access/limits.ts'
import type { Connection, PeerIdentity } from '../src/access/types.ts'
import type { DeviceRegistry } from '../src/store/devices.ts'

function devices(active = true): DeviceRegistry {
  return {
    findPairingToken: async () => undefined,
    findActiveDevice: async () => undefined,
    isActive: () => active,
    enrollDevice: async () => {
      throw new Error('not used')
    },
    touchDevice: () => undefined,
  }
}

function connection(id: string): Connection {
  return {
    id,
    transport: 'local',
    hints: {},
    send: vi.fn(),
    close: vi.fn(),
  }
}

const identity: PeerIdentity = {
  kind: 'client',
  id: 'device-1',
  capabilities: ['client'],
  session: 'device',
}

describe('HubAccessGate', () => {
  it('shares one frame and byte bucket by identity across connections', () => {
    const gate = new HubAccessGate({
      devices: devices(),
      limits: mergeAccessLimits({
        client: { framesPerSecond: 1, frameBurst: 1, bytesPerSecond: 10, byteBurst: 10 },
      }),
    })
    expect(gate.admit(connection('a'), identity, 10)).toBe(true)
    expect(gate.admit(connection('b'), identity, 10)).toBe(false)
  })

  it('refuses a frame above the configured cap', () => {
    const gate = new HubAccessGate({
      devices: devices(),
      limits: mergeAccessLimits({ maxFrameBytes: 10 }),
    })
    expect(gate.admit(connection('a'), identity, 11)).toBe(false)
    expect(gate.admitFrame(connection('a'), identity, 11)).toMatchObject({
      ok: false,
      reason: 'size',
    })
  })

  it('names the bucket that refused a frame', () => {
    const gate = new HubAccessGate({
      devices: devices(),
      limits: mergeAccessLimits({
        client: { framesPerSecond: 1, frameBurst: 1, bytesPerSecond: 10, byteBurst: 10 },
      }),
    })
    expect(gate.admitFrame(connection('a'), identity, 5)).toMatchObject({ ok: true })
    // The frame burst is spent, but the byte bucket still has room.
    expect(gate.admitFrame(connection('a'), identity, 1)).toMatchObject({
      ok: false,
      reason: 'frames',
    })
    const byteGate = new HubAccessGate({
      devices: devices(),
      limits: mergeAccessLimits({
        client: { framesPerSecond: 100, frameBurst: 100, bytesPerSecond: 10, byteBurst: 10 },
      }),
    })
    expect(byteGate.admitFrame(connection('b'), identity, 10)).toMatchObject({ ok: true })
    expect(byteGate.admitFrame(connection('b'), identity, 1)).toMatchObject({
      ok: false,
      reason: 'bytes',
    })
  })

  it('binds a session to one connection and releases it', () => {
    const gate = new HubAccessGate({ devices: devices() })
    const first = connection('first')
    const second = connection('second')
    gate.bindSession(identity, first, 'sid-1')
    expect(() => gate.assertSessionOwner(second, 'sid-1')).toThrow()
    gate.assertSessionOwner(first, 'sid-1')
    gate.releaseSession('sid-1')
    expect(() => gate.assertSessionOwner(first, 'sid-1')).toThrow()
  })

  it('enforces the per-identity connection cap', () => {
    const gate = new HubAccessGate({
      devices: devices(),
      limits: mergeAccessLimits({ maxConnectionsPerClient: 1 }),
    })
    gate.bindSession(identity, connection('first'), 'sid-1')
    expect(() => gate.bindSession(identity, connection('second'), 'sid-2')).toThrow()
  })

  it('notifies every revocation listener', () => {
    const gate = new HubAccessGate({ devices: devices() })
    const listener = vi.fn()
    const unsubscribe = gate.onRevoked(listener)
    gate.revoke('client', 'device-1')
    expect(listener).toHaveBeenCalledWith('client', 'device-1')
    unsubscribe()
    gate.revoke('client', 'device-1')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('authorizes by role and rechecks revocation', () => {
    const gate = new HubAccessGate({ devices: devices(false) })
    expect(gate.authorize(identity, 'http.request')).toMatchObject({
      ok: false,
      code: 'revoked_device',
    })
    expect(
      gate.authorize(
        { kind: 'adapter', id: 'adapter-1', capabilities: ['adapter'], session: 'adapter' },
        'http.request'
      )
    ).toMatchObject({ ok: false, code: 'not_allowed' })
    expect(
      gate.authorize(
        { kind: 'client', id: 'device-1', capabilities: ['client'], session: 'enroll' },
        'adapter.enroll'
      )
    ).toMatchObject({ ok: false, code: 'not_allowed' })
  })

  it('rejects malformed limit overrides', () => {
    expect(() => mergeAccessLimits({ client: { framesPerSecond: 0 } })).toThrow()
    expect(() => mergeAccessLimits({ maxSessions: -1 })).toThrow()
    expect(() => mergeAccessLimits([])).toThrow()
  })
})

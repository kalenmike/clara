import { describe, expect, it } from 'vitest'
import type { PanelClientInfo, PanelHarness } from '@clara/shared-types'
import {
  adapterConnectionState,
  harnessAdapterRows,
  harnessTransportLabel,
} from './harness-adapters.ts'

function harness(overrides: Partial<PanelHarness> & { harnessId: string }): PanelHarness {
  return {
    id: overrides.harnessId,
    kind: 'opencode',
    label: overrides.harnessId,
    transport: 'local',
    online: true,
    requiredProtocolVersion: 2,
    outdated: false,
    credentialConfigured: true,
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  }
}

function client(
  overrides: Partial<PanelClientInfo> & { sid: string; harnessId: string }
): PanelClientInfo {
  return {
    transport: 'local',
    kind: 'adapter',
    connectedAt: '2026-12-06T10:00:00.000Z',
    lastSeenAt: '2026-12-06T10:05:00.000Z',
    idleMs: 0,
    requests: 1,
    holdPhone: false,
    ...overrides,
  }
}

describe('harnessTransportLabel', () => {
  it('names the forward transport without changing local or relay labels', () => {
    expect(harnessTransportLabel('forward')).toBe('forward')
    expect(harnessTransportLabel('local')).toBe('local')
    expect(harnessTransportLabel('relay')).toBe('relay')
  })
})

describe('harnessAdapterRows', () => {
  it('joins the live adapter session by harness id', () => {
    const live = client({ sid: 'session-1', harnessId: 'h-one' })
    const rows = harnessAdapterRows(
      [harness({ harnessId: 'h-one' }), harness({ harnessId: 'h-two' })],
      [
        live,
        client({ sid: 'session-2', harnessId: 'h-two' }),
        // A browser client with no harness identity must not join anything.
        client({ sid: 'session-3', harnessId: 'h-one', kind: 'device' }),
      ]
    )

    expect(rows).toHaveLength(2)
    expect(rows[0]?.client).toBe(live)
    expect(rows[1]?.client?.sid).toBe('session-2')
  })

  it('prefers the live session for transport, timing, requests, and traffic', () => {
    const rows = harnessAdapterRows(
      [
        harness({
          harnessId: 'h-one',
          transport: 'relay',
          lastSeenAt: '2026-12-05T00:00:00.000Z',
        }),
      ],
      [
        client({
          sid: 'session-1',
          harnessId: 'h-one',
          transport: 'local',
          connectedAt: '2026-12-06T10:00:00.000Z',
          lastSeenAt: '2026-12-06T10:30:00.000Z',
          requestsTotal: 42,
          bytesIn: 2_097_152,
          bytesOut: 1_048_576,
        }),
      ]
    )

    expect(rows[0]).toMatchObject({
      transport: 'local',
      connectedAt: '2026-12-06T10:00:00.000Z',
      lastSeenAt: '2026-12-06T10:30:00.000Z',
      requests: 42,
      bytesIn: 2_097_152,
      bytesOut: 1_048_576,
      forgotten: false,
    })
  })

  it('falls back to the harness record while the adapter is offline', () => {
    const rows = harnessAdapterRows(
      [
        harness({
          harnessId: 'h-one',
          transport: 'relay',
          lastSeenAt: '2026-12-05T08:00:00.000Z',
        }),
      ],
      []
    )

    expect(rows[0]).toMatchObject({
      transport: 'relay',
      lastSeenAt: '2026-12-05T08:00:00.000Z',
      forgotten: false,
    })
    expect(rows[0]?.client).toBeUndefined()
    expect(rows[0]?.connectedAt).toBeUndefined()
    expect(rows[0]?.requests).toBeUndefined()
    expect(rows[0]?.bytesIn).toBeUndefined()
    expect(rows[0]?.bytesOut).toBeUndefined()
  })

  it('lists forgotten harnesses after every active one, including offline ones', () => {
    const rows = harnessAdapterRows(
      [
        harness({ harnessId: 'forgotten-one', forgottenAt: '2026-12-05T00:00:00.000Z' }),
        harness({ harnessId: 'active-one' }),
        harness({ harnessId: 'offline-active', online: false }),
        harness({ harnessId: 'active-two' }),
        harness({ harnessId: 'forgotten-two', forgottenAt: '2026-12-04T00:00:00.000Z' }),
      ],
      []
    )

    expect(rows.map((row) => row.harness.harnessId)).toEqual([
      'active-one',
      'active-two',
      'offline-active',
      'forgotten-one',
      'forgotten-two',
    ])
    expect(rows.map((row) => row.forgotten)).toEqual([false, false, false, true, true])
  })

  it('classifies an adapter as online, error, offline, or forgotten', () => {
    expect(adapterConnectionState(harness({ harnessId: 'h-one' }))).toBe('online')
    expect(adapterConnectionState(harness({ harnessId: 'h-one', harnessReachable: false }))).toBe(
      'error'
    )
    expect(adapterConnectionState(harness({ harnessId: 'h-one', online: false }))).toBe('offline')
    expect(
      adapterConnectionState(
        harness({ harnessId: 'h-one', forgottenAt: '2026-12-05T00:00:00.000Z' })
      )
    ).toBe('forgotten')
    expect(
      adapterConnectionState(
        harness({
          harnessId: 'h-one',
          online: false,
          forgottenAt: '2026-12-05T00:00:00.000Z',
        })
      )
    ).toBe('forgotten')
  })

  it('classifies and sorts lifecycle states authoritatively', () => {
    const lifecycle = (
      state: 'online' | 'offline' | 'starting' | 'stopping' | 'error',
      reason?: 'start_failed'
    ) => ({
      state,
      desired: 'running' as const,
      ...(reason ? { reason } : {}),
      since: '2026-12-06T00:00:00.000Z',
    })

    expect(
      adapterConnectionState(harness({ harnessId: 'on', lifecycle: lifecycle('online') }))
    ).toBe('online')
    expect(
      adapterConnectionState(harness({ harnessId: 'off', lifecycle: lifecycle('offline') }))
    ).toBe('offline')
    expect(
      adapterConnectionState(harness({ harnessId: 'start', lifecycle: lifecycle('starting') }))
    ).toBe('starting')
    expect(
      adapterConnectionState(harness({ harnessId: 'stop', lifecycle: lifecycle('stopping') }))
    ).toBe('stopping')
    expect(
      adapterConnectionState(
        harness({ harnessId: 'err', lifecycle: lifecycle('error', 'start_failed') })
      )
    ).toBe('error')

    const rows = harnessAdapterRows(
      [
        harness({ harnessId: 'off', online: true, lifecycle: lifecycle('offline') }),
        harness({ harnessId: 'err', online: false, lifecycle: lifecycle('error', 'start_failed') }),
        harness({ harnessId: 'on', lifecycle: lifecycle('online') }),
        harness({ harnessId: 'start', lifecycle: lifecycle('starting') }),
        harness({ harnessId: 'stop', lifecycle: lifecycle('stopping') }),
      ],
      []
    )
    expect(rows.map((row) => row.harness.harnessId)).toEqual(['on', 'err', 'start', 'stop', 'off'])
  })

  it('sorts online first, then error, then offline, then forgotten, keeping order within each state', () => {
    const rows = harnessAdapterRows(
      [
        harness({ harnessId: 'offline-one', online: false }),
        harness({ harnessId: 'error-one', harnessReachable: false }),
        harness({ harnessId: 'online-one' }),
        harness({ harnessId: 'forgotten-one', forgottenAt: '2026-12-05T00:00:00.000Z' }),
        harness({ harnessId: 'error-two', harnessReachable: false }),
        harness({ harnessId: 'online-two' }),
        harness({ harnessId: 'offline-two', online: false }),
      ],
      []
    )

    expect(rows.map((row) => row.harness.harnessId)).toEqual([
      'online-one',
      'online-two',
      'error-one',
      'error-two',
      'offline-one',
      'offline-two',
      'forgotten-one',
    ])
    expect(rows.map((row) => adapterConnectionState(row.harness))).toEqual([
      'online',
      'online',
      'error',
      'error',
      'offline',
      'offline',
      'forgotten',
    ])
  })

  it('uses the newest session when a reconnect leaves two behind', () => {
    const rows = harnessAdapterRows(
      [harness({ harnessId: 'h-one' })],
      [
        client({
          sid: 'older',
          harnessId: 'h-one',
          connectedAt: '2026-12-06T09:00:00.000Z',
        }),
        client({
          sid: 'newer',
          harnessId: 'h-one',
          connectedAt: '2026-12-06T10:00:00.000Z',
        }),
      ]
    )

    expect(rows[0]?.client?.sid).toBe('newer')
  })
})

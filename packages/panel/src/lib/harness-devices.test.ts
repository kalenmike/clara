import { describe, expect, it } from 'vitest'
import type { HostResourceMetrics, PanelHarness, PanelSshLink } from '@clara/shared-types'
import { groupHarnessDevices, harnessDeviceCounts } from './harness-devices.ts'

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

function sample(
  sampledAt: string,
  overrides: Partial<HostResourceMetrics> = {}
): HostResourceMetrics {
  return {
    sampledAt,
    platform: 'linux',
    arch: 'x64',
    cpu: { cores: 4, hostCores: 8, usagePercent: 20, source: 'host' },
    memory: {
      totalBytes: 8 * 1024 ** 3,
      freeBytes: 4 * 1024 ** 3,
      usedPercent: 50,
      source: 'host',
    },
    disks: [],
    ...overrides,
  }
}

describe('groupHarnessDevices', () => {
  it('shares one card between adapters on the same host and install method', () => {
    const devices = groupHarnessDevices([
      harness({
        harnessId: 'one',
        host: { hostname: 'workstation', installMethod: 'local' },
        resources: sample('2026-12-06T10:00:00.000Z'),
      }),
      harness({
        harnessId: 'two',
        host: { hostname: 'workstation', installMethod: 'local' },
      }),
    ])

    expect(devices).toHaveLength(1)
    expect(devices[0]).toMatchObject({
      key: 'host:workstation:local',
      hostname: 'workstation',
      connectionType: 'local',
      status: 'online',
    })
    expect(devices[0]?.harnesses.map((entry) => entry.harnessId)).toEqual(['one', 'two'])
  })

  it('keeps the same hostname on different install methods as separate devices', () => {
    const devices = groupHarnessDevices([
      harness({
        harnessId: 'local',
        host: { hostname: 'devbox', installMethod: 'local' },
      }),
      harness({
        harnessId: 'container',
        host: { hostname: 'devbox', installMethod: 'docker' },
      }),
    ])

    expect(devices).toHaveLength(2)
    expect(devices.map((device) => device.connectionType)).toEqual(['local', 'docker'])
    expect(devices.map((device) => device.key)).toEqual(['host:devbox:local', 'host:devbox:docker'])
  })

  it('uses the newest sample among the adapters on a device', () => {
    const older = sample('2026-12-06T10:00:00.000Z')
    const newer = sample('2026-12-06T10:05:00.000Z')
    const devices = groupHarnessDevices([
      harness({
        harnessId: 'older',
        host: { hostname: 'workstation', installMethod: 'local' },
        resources: older,
      }),
      harness({
        harnessId: 'newer',
        host: { hostname: 'workstation', installMethod: 'local' },
        resources: newer,
      }),
    ])

    expect(devices[0]?.resources).toBe(newer)
    expect(devices[0]?.sampledAt).toBe(newer.sampledAt)
  })
})

describe('groupHarnessDevices state and fallback', () => {
  it('reports a device offline when every adapter on it is offline', () => {
    const stale = sample('2026-12-06T09:00:00.000Z')
    const devices = groupHarnessDevices([
      harness({
        harnessId: 'offline',
        online: false,
        host: { hostname: 'workstation', installMethod: 'local' },
        resources: stale,
      }),
    ])

    expect(devices[0]).toMatchObject({
      key: 'host:workstation:local',
      status: 'offline',
      sampledAt: stale.sampledAt,
    })
  })

  it('reports an error when an adapter is online but no sample was reported', () => {
    const devices = groupHarnessDevices([
      harness({
        harnessId: 'online',
        host: { hostname: 'workstation', installMethod: 'local' },
      }),
    ])

    expect(devices[0]?.status).toBe('error')
    expect(devices[0]?.resources).toBeUndefined()
    expect(devices[0]?.sampledAt).toBeUndefined()
  })

  it('attaches one shared forward to the host card carrying its adapters', () => {
    const link: PanelSshLink = {
      id: 'link-1',
      name: 'Build host',
      alias: 'build-box',
      remotePort: 8788,
      desired: 'up',
      state: 'running',
      reachable: true,
      adapters: [
        { harnessId: 'one', kind: 'opencode', label: 'One', state: 'running', online: true },
        { harnessId: 'two', kind: 'claude', label: 'Two', state: 'running', online: true },
      ],
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    }
    const devices = groupHarnessDevices(
      [
        harness({
          harnessId: 'one',
          host: { hostname: 'build-box', installMethod: 'ssh' },
        }),
        harness({
          harnessId: 'two',
          host: { hostname: 'build-box', installMethod: 'ssh' },
        }),
        harness({
          harnessId: 'other',
          host: { hostname: 'other-box', installMethod: 'ssh' },
        }),
      ],
      [link]
    )

    expect(devices.map((device) => device.hostname)).toEqual(['build-box', 'other-box'])
    expect(devices[0]?.forwards.map((entry) => entry.id)).toEqual(['link-1'])
    expect(devices[1]?.forwards).toEqual([])
  })

  it('gives an adapter with no host its own local card named after its label', () => {
    const devices = groupHarnessDevices([
      harness({ harnessId: 'solo', label: 'Laptop Pi', online: false }),
    ])

    expect(devices).toHaveLength(1)
    expect(devices[0]).toMatchObject({
      key: 'harness:solo',
      hostname: 'Laptop Pi',
      connectionType: 'local',
      status: 'offline',
    })
  })

  it('does not merge two adapters that both lack a host', () => {
    const devices = groupHarnessDevices([
      harness({ harnessId: 'first', label: 'First' }),
      harness({ harnessId: 'second', label: 'Second' }),
    ])

    expect(devices.map((device) => device.key)).toEqual(['harness:first', 'harness:second'])
  })

  it('excludes forgotten harnesses', () => {
    const devices = groupHarnessDevices([
      harness({
        harnessId: 'forgotten',
        forgottenAt: '2026-12-05T00:00:00.000Z',
        host: { hostname: 'workstation', installMethod: 'local' },
        resources: sample('2026-12-06T10:00:00.000Z'),
      }),
    ])

    expect(devices).toEqual([])
  })

  it('renders lifecycle offline as neutral and progress states without errors', () => {
    const lifecycle = (state: 'online' | 'offline' | 'starting' | 'stopping' | 'error') => ({
      state,
      desired: 'running' as const,
      since: '2026-12-06T00:00:00.000Z',
    })
    const stopped = groupHarnessDevices([
      harness({
        harnessId: 'off',
        online: true,
        host: { hostname: 'stopped-host', installMethod: 'local' },
        lifecycle: lifecycle('offline'),
      }),
    ])
    expect(stopped[0]?.status).toBe('stopped')

    const starting = groupHarnessDevices([
      harness({
        harnessId: 'starting',
        online: false,
        host: { hostname: 'starting-host', installMethod: 'local' },
        lifecycle: lifecycle('starting'),
      }),
    ])
    expect(starting[0]?.status).toBe('starting')

    const stopping = groupHarnessDevices([
      harness({
        harnessId: 'stopping',
        online: true,
        host: { hostname: 'stopping-host', installMethod: 'local' },
        lifecycle: lifecycle('stopping'),
      }),
    ])
    expect(stopping[0]?.status).toBe('stopping')

    const errored = groupHarnessDevices([
      harness({
        harnessId: 'error',
        online: false,
        host: { hostname: 'error-host', installMethod: 'local' },
        lifecycle: lifecycle('error'),
      }),
    ])
    expect(errored[0]?.status).toBe('error')
  })

  it('orders online hosts first, then error, then offline, stable within a status', () => {
    const devices = groupHarnessDevices([
      harness({
        harnessId: 'offline-a',
        online: false,
        host: { hostname: 'offline-a', installMethod: 'local' },
      }),
      harness({ harnessId: 'error-a', host: { hostname: 'error-a', installMethod: 'local' } }),
      harness({
        harnessId: 'offline-b',
        online: false,
        host: { hostname: 'offline-b', installMethod: 'local' },
      }),
      harness({
        harnessId: 'online-a',
        host: { hostname: 'online-a', installMethod: 'local' },
        resources: sample('2026-12-06T10:00:00.000Z'),
      }),
      harness({ harnessId: 'error-b', host: { hostname: 'error-b', installMethod: 'local' } }),
      harness({
        harnessId: 'online-b',
        host: { hostname: 'online-b', installMethod: 'docker' },
        resources: sample('2026-12-06T10:00:00.000Z'),
      }),
    ])

    expect(devices.map((device) => device.key)).toEqual([
      'host:online-a:local',
      'host:online-b:docker',
      'host:error-a:local',
      'host:error-b:local',
      'host:offline-a:local',
      'host:offline-b:local',
    ])
  })
})

describe('groupHarnessDevices hub placement', () => {
  const hub = { hostname: 'goose' }

  it('joins the local device with the hub hostname', () => {
    const devices = groupHarnessDevices(
      [harness({ harnessId: 'one', host: { hostname: 'goose', installMethod: 'local' } })],
      [],
      hub
    )
    expect(devices).toHaveLength(1)
    expect(devices[0]).toMatchObject({ key: 'host:goose:local', hub, status: 'error' })
  })

  it('does not take an SSH or Docker device with the same hostname for the hub', () => {
    const devices = groupHarnessDevices(
      [
        harness({ harnessId: 'ssh', host: { hostname: 'goose', installMethod: 'ssh' } }),
        harness({ harnessId: 'docker', host: { hostname: 'goose', installMethod: 'docker' } }),
      ],
      [],
      hub
    )
    expect(devices.filter((device) => device.hub).map((device) => device.key)).toEqual([
      'host:goose:local',
    ])
    expect(devices).toHaveLength(3)
  })

  it('creates an online device for a hub that runs alone', () => {
    expect(groupHarnessDevices([], [], hub)).toMatchObject([
      { key: 'host:goose:local', hostname: 'goose', harnesses: [], status: 'online', hub },
    ])
    expect(groupHarnessDevices([], [], { ...hub, container: true })).toMatchObject([
      { key: 'host:goose:docker', connectionType: 'docker' },
    ])
    expect(groupHarnessDevices([], [], {})).toMatchObject([{ key: 'hub', hostname: 'Hub' }])
  })

  it('keeps the hub device online while its adapters are offline', () => {
    const devices = groupHarnessDevices(
      [harness({ harnessId: 'off', online: false, host: { hostname: 'goose' } })],
      [],
      hub
    )
    expect(devices).toMatchObject([{ status: 'online', hub }])
  })
})

describe('harnessDeviceCounts', () => {
  it('counts online devices and online, unforgotten adapters', () => {
    const harnesses = [
      harness({ harnessId: 'one', host: { hostname: 'a', installMethod: 'ssh' } }),
      harness({ harnessId: 'two', host: { hostname: 'a', installMethod: 'ssh' } }),
      harness({ harnessId: 'off', online: false, host: { hostname: 'b', installMethod: 'ssh' } }),
      harness({ harnessId: 'gone', forgottenAt: '2026-12-06T09:00:00.000Z' }),
    ]
    const devices = groupHarnessDevices(harnesses)
    const online = devices.filter((device) => device.status === 'online').length

    expect(harnessDeviceCounts(harnesses, devices)).toEqual({
      devicesOnline: online,
      adaptersOnline: 2,
    })
  })

  it('counts only lifecycle online adapters and online devices', () => {
    const lifecycle = (state: 'online' | 'offline' | 'starting' | 'stopping' | 'error') => ({
      state,
      desired: 'running' as const,
      since: '2026-12-06T00:00:00.000Z',
    })
    const harnesses = [
      harness({
        harnessId: 'online',
        host: { hostname: 'online-host', installMethod: 'ssh' },
        resources: sample('2026-12-06T10:00:00.000Z'),
        lifecycle: lifecycle('online'),
      }),
      harness({
        harnessId: 'offline',
        online: false,
        host: { hostname: 'offline-host', installMethod: 'ssh' },
        lifecycle: lifecycle('offline'),
      }),
      harness({
        harnessId: 'starting',
        online: false,
        host: { hostname: 'starting-host', installMethod: 'ssh' },
        lifecycle: lifecycle('starting'),
      }),
      harness({
        harnessId: 'error',
        online: true,
        host: { hostname: 'error-host', installMethod: 'ssh' },
        lifecycle: lifecycle('error'),
      }),
    ]
    const devices = groupHarnessDevices(harnesses)

    expect(harnessDeviceCounts(harnesses, devices)).toEqual({
      devicesOnline: 1,
      adaptersOnline: 1,
    })
  })
})

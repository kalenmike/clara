import { describe, expect, it } from 'vitest'
import type {
  ClaraHostResourceMetrics,
  ClaraRunningHarness,
  ClaraRunningTool,
  ClaraRunningToolsResponse,
  ClaraSpace,
} from '@clara/api-contract'
import {
  countRunningCommands,
  groupRunningDevices,
  harnessLabel,
  runningThreadPath,
  runningToolContext,
  runningToolStatusLabel,
  selectRunningTools,
} from './running-tools'

function harness(
  harnessID: string,
  overrides: Partial<ClaraRunningHarness> = {}
): ClaraRunningHarness {
  return {
    harnessID,
    kind: 'opencode',
    label: harnessID,
    online: true,
    ok: true,
    createdAt: 1,
    ...overrides,
  }
}

function sample(sampledAt: string, cores = 2): ClaraHostResourceMetrics {
  return {
    sampledAt,
    platform: 'linux',
    arch: 'x64',
    cpu: {
      cores,
      hostCores: cores,
      usagePercent: 50,
      source: 'host',
    },
    memory: {
      totalBytes: 1_024,
      freeBytes: 512,
      usedPercent: 50,
      source: 'host',
    },
    disks: [],
  }
}

function tool(
  id: string,
  overrides: {
    kind?: ClaraRunningTool['kind']
    status?: ClaraRunningTool['status']
    harnessID?: string
    spaceID?: string
    projectID?: string
    startedAt?: number
  } = {}
): ClaraRunningTool {
  const kind = overrides.kind ?? 'command'
  return {
    id,
    harnessID: overrides.harnessID ?? 'harness-a',
    thread: {
      id: `thread-${id}`,
      title: `Thread ${id}`,
      harnessProjectID: 'hp',
      spaceID: overrides.spaceID ?? 's1',
      projectID: overrides.projectID ?? 'p1',
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
      location: { directory: '/repo' },
    },
    name: kind === 'command' ? 'bash' : 'edit',
    kind,
    status: overrides.status ?? 'running',
    ...(kind === 'command' ? { command: `run ${id}` } : { summary: `src/${id}.ts` }),
    startedAt: overrides.startedAt ?? 100,
    updatedAt: 100,
  }
}

const space: ClaraSpace = {
  id: 's1',
  name: 'Clara',
  time: { created: 1, updated: 2, active: 3 },
  projects: [
    {
      id: 'p1',
      spaceID: 's1',
      canonical: '/repo',
      name: 'Repo',
      time: { created: 1, updated: 2 },
      locations: [],
    },
  ],
}

describe('running device grouping', () => {
  it('groups online harnesses by normalized host and install method with the newest sample', () => {
    const devices = groupRunningDevices(
      [
        harness('local-a', {
          label: 'OpenCode',
          hostInfo: { hostname: 'Build-Box.', installMethod: 'local' },
          resources: sample('2026-12-06T10:00:00.000Z', 2),
        }),
        harness('local-b', {
          label: 'Claude Code',
          hostInfo: { hostname: 'build-box', installMethod: 'local' },
          resources: sample('2026-12-06T10:00:05.000Z', 4),
        }),
        harness('ssh-a', {
          hostInfo: { hostname: 'build-box', installMethod: 'ssh' },
          resources: sample('2026-12-06T09:59:00.000Z'),
        }),
        harness('remote-docker', {
          hostInfo: { hostname: 'remote-box', installMethod: 'docker' },
          resources: sample('2026-12-06T10:00:10.000Z'),
        }),
        harness('hub-adapter', {
          hostInfo: { hostname: 'Hub-Box' },
          resources: sample('2026-12-06T10:00:15.000Z'),
        }),
        harness('offline', {
          online: false,
          ok: false,
          hostInfo: { hostname: 'offline-box' },
          resources: sample('2026-12-06T10:00:20.000Z'),
        }),
        harness('nameless', {
          label: 'Just label',
          hostInfo: { installMethod: 'ssh' },
        }),
        harness('legacy', {
          label: 'Legacy label',
          host: 'old-box · SSH',
        }),
      ],
      'hub-box.'
    )

    const byKey = new Map(devices.map((device) => [device.key, device]))
    expect(byKey.has('harness:offline')).toBe(false)
    expect(devices.some((device) => device.hostname.includes('offline'))).toBe(false)

    const local = byKey.get('host:build-box:local')
    expect(local?.harnesses.map((item) => item.harnessID)).toEqual(['local-a', 'local-b'])
    expect(local?.connectionType).toBe('local')
    expect(local?.status).toBe('online')
    expect(local?.resources?.sampledAt).toBe('2026-12-06T10:00:05.000Z')
    expect(local?.resources?.cpu.cores).toBe(4)
    expect(local?.isHubMachine).toBe(false)

    const ssh = byKey.get('host:build-box:ssh')
    expect(ssh?.connectionType).toBe('ssh')
    expect(ssh?.resources?.sampledAt).toBe('2026-12-06T09:59:00.000Z')

    const remote = byKey.get('host:remote-box:docker')
    expect(remote?.connectionType).toBe('docker')

    const hub = byKey.get('host:hub-box:local')
    expect(hub?.isHubMachine).toBe(true)

    const nameless = byKey.get('harness:nameless')
    expect(nameless?.hostname).toBe('SSH')
    expect(nameless?.status).toBe('error')

    const legacy = byKey.get('harness:legacy')
    expect(legacy?.hostname).toBe('old-box · SSH')
    expect(legacy?.status).toBe('error')
  })

  it('omits offline harnesses from devices entirely', () => {
    const devices = groupRunningDevices([
      harness('offline-a', { online: false, hostInfo: { hostname: 'offline-box' } }),
      harness('offline-b', { online: false, hostInfo: { hostname: 'offline-box' } }),
    ])
    expect(devices).toEqual([])
  })
})

describe('running tool selection', () => {
  const localHarness = harness('local', {
    hostInfo: { hostname: 'Laptop', installMethod: 'local' },
    resources: sample('2026-12-06T10:00:00.000Z'),
  })
  const hubHarness = harness('hub', {
    hostInfo: { hostname: 'hub-box', installMethod: 'local' },
    resources: sample('2026-12-06T10:00:00.000Z'),
  })
  const alphaHarness = harness('alpha', {
    hostInfo: { hostname: 'alpha-box', installMethod: 'ssh' },
    resources: sample('2026-12-06T10:00:00.000Z'),
  })
  const zetaHarness = harness('zeta', {
    hostInfo: { hostname: 'zeta-box', installMethod: 'docker' },
    resources: sample('2026-12-06T10:00:00.000Z'),
  })
  const offlineHarness = harness('offline', {
    online: false,
    ok: false,
    hostInfo: { hostname: 'remote-offline' },
  })

  const response: ClaraRunningToolsResponse = {
    harnesses: [localHarness, hubHarness, alphaHarness, zetaHarness, offlineHarness],
    hubMachine: { hostname: 'HUB-BOX.' },
    data: [
      tool('local-cmd', { harnessID: 'local', startedAt: 100 }),
      tool('local-wait', { harnessID: 'local', status: 'waiting', startedAt: 100 }),
      tool('local-edit', { harnessID: 'local', kind: 'tool', startedAt: 150 }),
      tool('hub-cmd', { harnessID: 'hub', startedAt: 100 }),
      tool('alpha-cmd', { harnessID: 'alpha', startedAt: 200 }),
      tool('alpha-wait', { harnessID: 'alpha', status: 'waiting', startedAt: 50 }),
      tool('offline-cmd', { harnessID: 'offline', startedAt: 10 }),
    ],
  }

  it('keeps only the local device and its rows in Local scope', () => {
    const local = selectRunningTools(response, {
      scope: 'local',
      includeTools: false,
      localHostname: ' laptop. ',
    })

    expect(local.devices.map((device) => device.key)).toEqual(['host:laptop:local'])
    expect(local.active.map((item) => item.id)).toEqual(['local-cmd'])
    expect(local.waiting.map((item) => item.id)).toEqual(['local-wait'])
    expect(local.hasNonShellTools).toBe(true)
    expect(local.deviceByHarnessID.has('local')).toBe(true)
    expect(local.deviceByHarnessID.has('hub')).toBe(false)
    expect(local.deviceByHarnessID.has('offline')).toBe(false)

    const all = selectRunningTools(response, {
      scope: 'local',
      includeTools: true,
      localHostname: 'laptop',
    })
    expect(all.active.map((item) => item.id)).toEqual(['local-cmd', 'local-edit'])
    expect(all.waiting.map((item) => item.id)).toEqual(['local-wait'])
  })

  it('returns nothing for Local scope while the local hostname is unknown', () => {
    const local = selectRunningTools(response, { scope: 'local', includeTools: true })
    expect(local.devices).toEqual([])
    expect(local.active).toEqual([])
    expect(local.waiting).toEqual([])
    expect(local.hasNonShellTools).toBe(false)
  })

  it('excludes local devices in Remote scope and orders the hub first then by name', () => {
    const remote = selectRunningTools(response, {
      scope: 'remote',
      includeTools: false,
      localHostname: 'laptop',
    })

    expect(remote.devices.map((device) => device.key)).toEqual([
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:zeta-box:docker',
    ])
    expect(remote.devices.at(-1)?.harnesses).toEqual([zetaHarness])
    expect(remote.active.map((item) => item.id)).toEqual(['hub-cmd', 'alpha-cmd'])
    expect(remote.waiting.map((item) => item.id)).toEqual(['alpha-wait'])
    expect(remote.hasNonShellTools).toBe(false)
    expect(remote.deviceByHarnessID.has('local')).toBe(false)
    expect(remote.deviceByHarnessID.has('offline')).toBe(false)
  })

  it('does not prioritize a hub device that is the local machine', () => {
    const localHubResponse: ClaraRunningToolsResponse = {
      ...response,
      hubMachine: { hostname: 'LAPTOP' },
    }
    const remote = selectRunningTools(localHubResponse, {
      scope: 'remote',
      includeTools: true,
      localHostname: 'laptop',
    })
    expect(remote.devices.map((device) => device.key)).toEqual([
      'host:alpha-box:ssh',
      'host:hub-box:local',
      'host:zeta-box:docker',
    ])
  })

  it('keeps all online devices in Remote scope when Local is unavailable', () => {
    const remote = selectRunningTools(response, { scope: 'remote', includeTools: false })
    expect(remote.devices.map((device) => device.key)).toEqual([
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:laptop:local',
      'host:zeta-box:docker',
    ])
  })
})

describe('sidebar running command count', () => {
  it('counts only confirmed shell commands on the local machine', () => {
    const localLive = harness('local-live', {
      hostInfo: { hostname: 'Laptop.' },
    })
    const localFailed = harness('local-failed', {
      ok: false,
      hostInfo: { hostname: 'laptop' },
    })
    const localOffline = harness('local-offline', {
      online: false,
      ok: false,
      hostInfo: { hostname: 'laptop' },
    })
    const remote = harness('remote', {
      hostInfo: { hostname: 'remote-box', installMethod: 'ssh' },
    })

    const response: ClaraRunningToolsResponse = {
      harnesses: [localLive, localFailed, localOffline, remote],
      data: [
        tool('running', { harnessID: 'local-live' }),
        tool('starting', { harnessID: 'local-live', status: 'starting' }),
        tool('waiting', { harnessID: 'local-live', status: 'waiting' }),
        tool('edit', { harnessID: 'local-live', kind: 'tool' }),
        tool('failed', { harnessID: 'local-failed' }),
        tool('offline', { harnessID: 'local-offline' }),
        tool('remote', { harnessID: 'remote' }),
      ],
    }

    expect(countRunningCommands(response, ' LAPTOP. ')).toBe(2)
    expect(countRunningCommands(response, ' other-box ')).toBe(0)
    expect(countRunningCommands(response, undefined)).toBe(0)
    expect(countRunningCommands(undefined, 'laptop')).toBe(0)
  })
})

describe('running tool labels and context', () => {
  it('prefers hostInfo over the legacy host summary in harness labels', () => {
    const harnesses = [
      harness('h', {
        label: 'Dev box',
        host: 'legacy-host',
        hostInfo: { hostname: 'build-box', installMethod: 'ssh' },
      }),
      harness('legacy', { label: 'Legacy box', host: 'old-box · SSH' }),
      harness('plain', { label: 'Plain' }),
    ]
    expect(harnessLabel(harnesses, 'h')).toBe('Dev box · build-box · SSH')
    expect(harnessLabel(harnesses, 'legacy')).toBe('Legacy box · old-box · SSH')
    expect(harnessLabel(harnesses, 'plain')).toBe('Plain')
    expect(harnessLabel(harnesses, 'missing')).toBe('missing')
  })

  it('builds encoded thread links and distinguishes last-known rows', () => {
    const item = tool('a b', { spaceID: 'space/1' })
    expect(runningThreadPath(item)).toBe('/s/space%2F1/t/thread-a%20b')
    expect(runningToolStatusLabel(item, false)).toBe('Last known running')
    expect(runningToolStatusLabel({ ...item, status: 'waiting' }, true)).toBe(
      'Waiting for approval'
    )
  })

  it('builds Space and Project context and prepends a device name when asked', () => {
    const item = tool('a')
    const spacesByID = new Map([[space.id, space]])
    expect(runningToolContext(item, new Map())).toBeUndefined()
    expect(runningToolContext(item, spacesByID)).toBe('Clara · Repo')
    expect(runningToolContext(item, spacesByID, 'hub-box')).toBe('hub-box · Clara · Repo')
  })
})

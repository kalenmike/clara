import { describe, expect, it } from 'vitest'
import type {
  ClaraHostResourceMetrics,
  ClaraRunningHarness,
  ClaraRunningTool,
  ClaraRunningToolsResponse,
  ClaraSpace,
  ClaraThread,
} from '@clara/api-contract'
import {
  runningEmptyCopy,
  runningErrorTitle,
  runningLoadingLabel,
  runningNoDevicesCopy,
  runningPageDescription,
  runningPartialHarnessWarning,
  runningRefreshErrorText,
} from './running-copy'
import {
  countRunningCommands,
  groupRunningDevices,
  harnessLabel,
  runningThreadContext,
  runningThreadPath,
  runningThreadPathForThread,
  runningToolContext,
  runningToolStatusLabel,
  selectRunningTools,
  type RunningMachineScope,
  type RunningView,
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

function thread(
  id: string,
  overrides: Partial<ClaraThread> & { spaceID?: string; projectID?: string } = {}
): ClaraThread {
  return {
    id,
    title: `Thread ${id}`,
    harnessProjectID: 'hp',
    spaceID: overrides.spaceID ?? 's1',
    projectID: overrides.projectID ?? 'p1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    location: { directory: '/repo' },
    ...overrides,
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
    thread?: ClaraThread
  } = {}
): ClaraRunningTool {
  const kind = overrides.kind ?? 'command'
  return {
    id,
    harnessID: overrides.harnessID ?? 'harness-a',
    thread:
      overrides.thread ??
      thread(`thread-${id}`, {
        spaceID: overrides.spaceID ?? 's1',
        projectID: overrides.projectID ?? 'p1',
      }),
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
    expect(local?.isLocalMachine).toBe(false)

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

  it('marks the device matching the local hostname', () => {
    const devices = groupRunningDevices(
      [
        harness('local', { hostInfo: { hostname: 'Laptop.' } }),
        harness('remote', { hostInfo: { hostname: 'remote-box', installMethod: 'ssh' } }),
      ],
      'remote-box',
      'laptop'
    )
    const byKey = new Map(devices.map((device) => [device.key, device]))
    expect(byKey.get('host:laptop:local')?.isLocalMachine).toBe(true)
    expect(byKey.get('host:remote-box:ssh')?.isLocalMachine).toBe(false)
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

  const localRoot = thread('local-root', { title: 'Local root' })
  const localChild = thread('local-child', {
    title: 'Local child',
    parentID: 'local-root',
  })
  const localOrphan = thread('local-orphan', {
    title: 'Orphan child',
    parentID: 'missing-parent',
  })
  const localFork = thread('local-fork', {
    title: 'Forked thread',
    parentID: 'local-root',
    fork: { threadID: 'local-root', boundary: { type: 'before', messageID: 'm1' } },
  })
  const localThreadOnly = thread('local-thread-only', { title: 'Thread without tools' })
  const localWaitingThread = thread('local-waiting-thread', {
    title: 'Waiting for input',
    signals: {
      last: 'assistant',
      awaitingInput: true,
      lastError: false,
      planReply: false,
    },
  })
  const localApprovalThread = thread('local-approval-thread', {
    title: 'Waiting for approval',
  })
  const hubRoot = thread('hub-root', { title: 'Hub root' })
  const alphaRoot = thread('alpha-root', { title: 'Alpha root' })
  const alphaChild = thread('alpha-child', { title: 'Alpha child', parentID: 'alpha-root' })

  const response: ClaraRunningToolsResponse = {
    harnesses: [localHarness, hubHarness, alphaHarness, zetaHarness, offlineHarness],
    hubMachine: { hostname: 'HUB-BOX.' },
    data: [
      tool('local-cmd', { harnessID: 'local', startedAt: 100 }),
      tool('local-wait', {
        harnessID: 'local',
        status: 'waiting',
        startedAt: 100,
        thread: localApprovalThread,
      }),
      tool('local-edit', { harnessID: 'local', kind: 'tool', startedAt: 150 }),
      tool('local-tool-wait', {
        harnessID: 'local',
        kind: 'tool',
        status: 'waiting',
        startedAt: 180,
      }),
      tool('hub-cmd', { harnessID: 'hub', startedAt: 120 }),
      tool('alpha-cmd', { harnessID: 'alpha', startedAt: 200 }),
      tool('alpha-tool', { harnessID: 'alpha', kind: 'tool', startedAt: 250 }),
      tool('alpha-wait', { harnessID: 'alpha', status: 'waiting', startedAt: 50 }),
      tool('alpha-tool-wait', {
        harnessID: 'alpha',
        kind: 'tool',
        status: 'waiting',
        startedAt: 60,
      }),
      tool('offline-cmd', { harnessID: 'offline', startedAt: 10 }),
    ],
    threads: [
      { harnessID: 'local', thread: localRoot },
      { harnessID: 'local', thread: localChild },
      { harnessID: 'local', thread: localOrphan },
      { harnessID: 'local', thread: localFork },
      { harnessID: 'local', thread: localThreadOnly },
      { harnessID: 'local', thread: localWaitingThread },
      { harnessID: 'local', thread: localApprovalThread },
      { harnessID: 'hub', thread: hubRoot },
      { harnessID: 'alpha', thread: alphaRoot },
      { harnessID: 'alpha', thread: alphaChild },
      { harnessID: 'offline', thread: thread('offline-thread') },
    ],
  }

  const viewScopes: Array<{ view: RunningView; scope: RunningMachineScope }> = [
    { view: 'commands', scope: 'local' },
    { view: 'commands', scope: 'remote' },
    { view: 'commands', scope: 'all' },
    { view: 'tools', scope: 'local' },
    { view: 'tools', scope: 'remote' },
    { view: 'tools', scope: 'all' },
    { view: 'threads', scope: 'local' },
    { view: 'threads', scope: 'remote' },
    { view: 'threads', scope: 'all' },
  ]

  it('covers every view and scope combination through one selector', () => {
    const selected = new Map(
      viewScopes.map(({ view, scope }) => [
        `${view}:${scope}`,
        selectRunningTools(response, { scope, view, localHostname: ' laptop. ' }),
      ])
    )

    const expectDevices = (key: string, expected: string[]) => {
      expect(selected.get(key)?.devices.map((device) => device.key)).toEqual(expected)
    }
    const expectTools = (
      key: string,
      active: string[] | undefined,
      waiting: string[] | undefined
    ) => {
      const value = selected.get(key)
      if (active) expect(value?.active.map((item) => item.id)).toEqual(active)
      if (waiting) expect(value?.waiting.map((item) => item.id)).toEqual(waiting)
      expect(value?.counts.running).toBeTypeOf('number')
    }
    const expectThreads = (key: string, expected: string[]) => {
      expect(selected.get(key)?.threads.map((item) => item.thread.id)).toEqual(expected)
    }

    expectDevices('commands:local', ['host:laptop:local'])
    expectTools('commands:local', ['local-cmd'], ['local-wait'])
    expect(selected.get('commands:local')?.counts).toEqual({ running: 1, waiting: 1 })

    expectDevices('tools:local', ['host:laptop:local'])
    expectTools('tools:local', ['local-cmd', 'local-edit'], ['local-wait', 'local-tool-wait'])
    expect(selected.get('tools:local')?.counts).toEqual({ running: 2, waiting: 2 })

    expectDevices('threads:local', ['host:laptop:local'])
    expectThreads('threads:local', [
      'local-root',
      'local-child',
      'local-orphan',
      'local-fork',
      'local-thread-only',
    ])
    expect(selected.get('threads:local')?.counts).toEqual({ running: 5, waiting: 0 })
    expect(selected.get('threads:local')?.active).toEqual([])
    expect(selected.get('threads:local')?.waiting).toEqual([])

    expectDevices('commands:remote', [
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:zeta-box:docker',
    ])
    expectTools('commands:remote', ['hub-cmd', 'alpha-cmd'], ['alpha-wait'])
    expect(selected.get('commands:remote')?.counts).toEqual({ running: 2, waiting: 1 })

    expectDevices('tools:remote', [
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:zeta-box:docker',
    ])
    expectTools(
      'tools:remote',
      ['hub-cmd', 'alpha-cmd', 'alpha-tool'],
      ['alpha-wait', 'alpha-tool-wait']
    )
    expect(selected.get('tools:remote')?.counts).toEqual({ running: 3, waiting: 2 })

    expectDevices('threads:remote', [
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:zeta-box:docker',
    ])
    expectThreads('threads:remote', ['hub-root', 'alpha-root', 'alpha-child'])
    expect(selected.get('threads:remote')?.counts).toEqual({ running: 3, waiting: 0 })

    expectDevices('commands:all', [
      'host:laptop:local',
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:zeta-box:docker',
    ])
    expectTools('commands:all', ['local-cmd', 'hub-cmd', 'alpha-cmd'], ['alpha-wait', 'local-wait'])
    expect(selected.get('commands:all')?.counts).toEqual({ running: 3, waiting: 2 })

    expectDevices('tools:all', [
      'host:laptop:local',
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:zeta-box:docker',
    ])
    expectTools(
      'tools:all',
      ['local-cmd', 'hub-cmd', 'alpha-cmd', 'local-edit', 'alpha-tool'],
      ['alpha-wait', 'alpha-tool-wait', 'local-wait', 'local-tool-wait']
    )
    expect(selected.get('tools:all')?.counts).toEqual({ running: 5, waiting: 4 })

    expectDevices('threads:all', [
      'host:laptop:local',
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:zeta-box:docker',
    ])
    expectThreads('threads:all', [
      'local-root',
      'local-child',
      'local-orphan',
      'local-fork',
      'local-thread-only',
      'hub-root',
      'alpha-root',
      'alpha-child',
    ])
    expect(selected.get('threads:all')?.counts).toEqual({ running: 8, waiting: 0 })
  })

  it('marks the local device and orders it first only in All scope', () => {
    const all = selectRunningTools(response, {
      scope: 'all',
      view: 'commands',
      localHostname: 'laptop',
    })
    expect(all.devices.map((device) => device.hostname)).toEqual([
      'Laptop',
      'hub-box',
      'alpha-box',
      'zeta-box',
    ])
    expect(all.devices.map((device) => device.isLocalMachine)).toEqual([true, false, false, false])
    expect(all.devices[0]?.harnesses.map((item) => item.harnessID)).toEqual(['local'])

    const remote = selectRunningTools(response, {
      scope: 'remote',
      view: 'commands',
      localHostname: 'laptop',
    })
    expect(remote.devices.some((device) => device.isLocalMachine)).toBe(false)
    expect(remote.devices[0]?.isHubMachine).toBe(true)
  })

  it('returns nothing for Local scope while the local hostname is unknown', () => {
    const local = selectRunningTools(response, {
      scope: 'local',
      view: 'tools',
      localHostname: undefined,
    })
    expect(local.devices).toEqual([])
    expect(local.active).toEqual([])
    expect(local.waiting).toEqual([])
    expect(local.threads).toEqual([])
    expect(local.hasNonShellTools).toBe(false)
    expect(local.counts).toEqual({ running: 0, waiting: 0 })
  })

  it('keeps remote devices and remote rows in All scope when Local is unavailable', () => {
    const all = selectRunningTools(response, {
      scope: 'all',
      view: 'tools',
      localHostname: undefined,
    })
    expect(all.devices.map((device) => device.key)).toEqual([
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:laptop:local',
      'host:zeta-box:docker',
    ])
    expect(all.devices.some((device) => device.isLocalMachine)).toBe(false)
    expect(all.active.map((item) => item.id)).toEqual([
      'local-cmd',
      'hub-cmd',
      'alpha-cmd',
      'local-edit',
      'alpha-tool',
    ])
    expect(all.waiting.map((item) => item.id)).toEqual([
      'alpha-wait',
      'alpha-tool-wait',
      'local-wait',
      'local-tool-wait',
    ])
  })

  it('selects only hub-supplied running Thread snapshots and excludes waiting Threads', () => {
    const threads = selectRunningTools(response, {
      scope: 'all',
      view: 'threads',
      localHostname: 'laptop',
    })
    expect(threads.threadsAvailable).toBe(true)
    expect(threads.threads.some((item) => item.thread.id === 'local-waiting-thread')).toBe(false)
    expect(threads.threads.some((item) => item.thread.id === 'local-approval-thread')).toBe(false)
    expect(threads.threads.some((item) => item.thread.id === 'thread-local-wait')).toBe(false)
    expect(threads.waiting).toEqual([])
    expect(threads.threads.find((item) => item.thread.id === 'local-thread-only')).toBeTruthy()
    expect(
      threads.threads
        .filter((item) => item.thread.id === 'local-child' || item.thread.id === 'local-orphan')
        .map((item) => item.isSubagent)
    ).toEqual([true, true])
    expect(threads.threads.find((item) => item.thread.id === 'local-root')?.isSubagent).toBe(false)
    expect(threads.threads.find((item) => item.thread.id === 'local-fork')?.isSubagent).toBe(false)
    expect(threads.threads.find((item) => item.thread.id === 'alpha-child')?.isSubagent).toBe(true)
  })

  it('tolerates hubs that omit threads without presenting them as empty Thread results', () => {
    const legacyResponse: ClaraRunningToolsResponse = {
      ...response,
      threads: undefined,
    }
    const threads = selectRunningTools(legacyResponse, {
      scope: 'local',
      view: 'threads',
      localHostname: 'laptop',
    })
    expect(threads.threadsAvailable).toBe(false)
    expect(threads.threads).toEqual([])
    expect(threads.counts).toEqual({ running: 0, waiting: 0 })

    const commands = selectRunningTools(legacyResponse, {
      scope: 'local',
      view: 'commands',
      localHostname: 'laptop',
    })
    expect(commands.threadsAvailable).toBe(false)
    expect(commands.active.map((item) => item.id)).toEqual(['local-cmd'])
    expect(commands.counts).toEqual({ running: 1, waiting: 1 })
  })

  it('counts running rows from confirmed harnesses only', () => {
    const failedHarness = harness('failed', {
      ok: false,
      hostInfo: { hostname: 'laptop' },
    })
    const partial: ClaraRunningToolsResponse = {
      harnesses: [localHarness, failedHarness],
      hubMachine: { hostname: 'laptop' },
      data: [
        tool('confirmed-cmd', { harnessID: 'local' }),
        tool('unconfirmed-cmd', { harnessID: 'failed' }),
        tool('waiting-cmd', { harnessID: 'local', status: 'waiting' }),
      ],
    }
    const selected = selectRunningTools(partial, {
      scope: 'local',
      view: 'commands',
      localHostname: 'laptop',
    })
    expect(selected.active.map((item) => item.id)).toEqual(['confirmed-cmd', 'unconfirmed-cmd'])
    expect(selected.counts).toEqual({ running: 1, waiting: 1 })
  })

  it('keeps all online devices in Remote scope when Local is unavailable', () => {
    const remote = selectRunningTools(response, {
      scope: 'remote',
      view: 'commands',
      localHostname: undefined,
    })
    expect(remote.devices.map((device) => device.key)).toEqual([
      'host:hub-box:local',
      'host:alpha-box:ssh',
      'host:laptop:local',
      'host:zeta-box:docker',
    ])
  })

  it('does not prioritize a hub device that is the local machine', () => {
    const localHubResponse: ClaraRunningToolsResponse = {
      ...response,
      hubMachine: { hostname: 'LAPTOP' },
    }
    const remote = selectRunningTools(localHubResponse, {
      scope: 'remote',
      view: 'tools',
      localHostname: 'laptop',
    })
    expect(remote.devices.map((device) => device.key)).toEqual([
      'host:alpha-box:ssh',
      'host:hub-box:local',
      'host:zeta-box:docker',
    ])
  })
})

describe('running page copy', () => {
  it('describes every view and scope', () => {
    expect(runningPageDescription('commands', 'local')).toBe(
      'Live commands on this machine in your pinned Spaces.'
    )
    expect(runningPageDescription('tools', 'remote')).toBe(
      'Live commands and tool calls on remote devices in your pinned Spaces.'
    )
    expect(runningPageDescription('threads', 'all')).toBe(
      'Running Threads on this machine and remote devices in your pinned Spaces.'
    )
  })

  it('matches empty copy to the selected view and scope', () => {
    expect(runningEmptyCopy('commands', 'local', false)).toEqual({
      title: 'Nothing is running',
      description: 'Commands appear here while they run on this machine in your pinned Spaces.',
    })
    expect(runningEmptyCopy('commands', 'all', true)).toEqual({
      title: 'No commands are running',
      description:
        'Other tools are active on this machine and remote devices in your pinned Spaces.',
    })
    expect(runningEmptyCopy('tools', 'remote', false)).toEqual({
      title: 'Nothing is running',
      description:
        'Commands and tool calls appear here while they run on remote devices in your pinned Spaces.',
    })
    expect(runningEmptyCopy('threads', 'all', false)).toEqual({
      title: 'No Threads are running',
      description:
        'Running Threads, including subagents, appear here while they work on this machine and remote devices in your pinned Spaces.',
    })
    expect(runningNoDevicesCopy('remote').title).toBe('No online remote devices')
    expect(runningNoDevicesCopy('all').title).toBe('No online devices')
  })

  it('matches loading, refresh, and error copy to the selected view and scope', () => {
    expect(runningLoadingLabel('commands', 'local', true)).toBe('Checking this machine…')
    expect(runningLoadingLabel('tools', 'remote', false)).toBe(
      'Loading running commands and tool calls on remote devices…'
    )
    expect(runningLoadingLabel('threads', 'all', false)).toBe(
      'Loading running Threads on this machine and remote devices…'
    )
    expect(runningErrorTitle('commands', 'local')).toBe(
      'Could not load running commands on this machine'
    )
    expect(runningErrorTitle('threads', 'all')).toBe(
      'Could not load running Threads on this machine and remote devices'
    )
    expect(runningRefreshErrorText('tools')).toBe(
      'Could not refresh running tools. Showing the last result.'
    )
    expect(runningPartialHarnessWarning('threads', ['Dev box', 'Build box'])).toBe(
      'Some running Threads could not be refreshed: Dev box, Build box. Live events still apply; rows from these harnesses may be incomplete.'
    )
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
    expect(runningThreadPathForThread(thread('child/1', { spaceID: 'space/1' }))).toBe(
      '/s/space%2F1/t/child%2F1'
    )
    expect(runningThreadPathForThread(thread('no-space', { spaceID: undefined }))).toBeNull()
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
    expect(runningThreadContext(item.thread, spacesByID, 'laptop')).toBe('laptop · Clara · Repo')
  })
})

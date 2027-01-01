import { describe, expect, it } from 'vitest'
import type {
  PanelAgentInfo,
  PanelHarnessState,
  PanelLocalTransport,
  PanelOrchestrationControl,
  PanelPushInfo,
  PanelRelayTransport,
  PanelStorageEntry,
} from '@clara/shared-types'
import {
  buildHealth,
  harnessHealth,
  hubHealth,
  localHealth,
  orchestrationHealth,
  overviewHealth,
  pushHealth,
  relayHealth,
  storageHealth,
  storageHealthItem,
} from './health.ts'

function agent(patch: Partial<PanelAgentInfo> = {}): PanelAgentInfo {
  return {
    version: '0.1.0',
    protocol: 12,
    startedAt: '2026-01-01T00:00:00.000Z',
    uptimeMs: 60_000,
    pid: 4242,
    node: 'v22.0.0',
    platform: 'linux',
    arch: 'x64',
    memoryRssBytes: 128 * 1024 * 1024,
    configPath: '/tmp/clara/server.json',
    configDir: '/tmp/clara',
    pairedDevices: 1,
    stopped: false,
    container: false,
    ...patch,
  }
}

function harnessState(patch: Partial<PanelHarnessState> = {}): PanelHarnessState {
  return {
    configured: true,
    paired: 2,
    online: 2,
    desired: true,
    effective: true,
    ...patch,
  }
}

function local(patch: Partial<PanelLocalTransport> = {}): PanelLocalTransport {
  return {
    host: '127.0.0.1',
    port: 8788,
    url: 'ws://127.0.0.1:8788',
    connections: 0,
    desired: true,
    active: true,
    effective: true,
    ...patch,
  }
}

function relay(patch: Partial<PanelRelayTransport> = {}): PanelRelayTransport {
  return {
    configured: true,
    url: 'wss://relay.example',
    room: 'room-1',
    status: 'online',
    desired: true,
    effective: true,
    agentTokenConfigured: true,
    ...patch,
  }
}

function push(patch: Partial<PanelPushInfo> = {}): PanelPushInfo {
  return {
    enabled: true,
    desired: true,
    effective: true,
    subscriptions: 2,
    failing: 0,
    vapidConfigured: true,
    storageAvailable: true,
    ...patch,
  }
}

function orchestration(patch: Partial<PanelOrchestrationControl> = {}): PanelOrchestrationControl {
  return {
    desired: true,
    effective: true,
    state: 'local',
    url: 'http://127.0.0.1:8791',
    ...patch,
  }
}

function storage(status: PanelStorageEntry['status']): PanelStorageEntry {
  return {
    key: 'config',
    label: 'Config',
    path: '/tmp/config.json',
    exists: status !== 'missing',
    writable: true,
    status,
  }
}

describe('harnessHealth', () => {
  it('counts paired and online harnesses and warns about an unexpected offline one', () => {
    const item = harnessHealth(harnessState({ paired: 3, online: 2 }))
    expect(item.tone).toBe('warn')
    expect(item.status).toBe('2 of 3 online')
    expect(item.detail).toBe('1 offline')
  })

  it('separates no paired harness from all offline', () => {
    expect(harnessHealth(harnessState({ paired: 0, online: 0 }))).toMatchObject({
      tone: 'warn',
      status: 'Not configured',
    })
    expect(harnessHealth(harnessState({ paired: 2, online: 0 }))).toMatchObject({
      tone: 'warn',
      status: 'All offline',
    })
  })

  it('keeps a disabled harness idle', () => {
    expect(harnessHealth(harnessState({ effective: false, desired: false }))).toMatchObject({
      tone: 'idle',
      status: 'Disabled',
    })
  })

  it('stays calm when every offline harness is expected to be down', () => {
    const item = harnessHealth(harnessState({ paired: 2, online: 0 }), [
      { online: false, notifyWhenOffline: false },
      { online: false, notifyWhenOffline: false },
    ])
    expect(item).toMatchObject({
      tone: 'idle',
      status: 'Expected offline',
      detail: '2 paired, offline by choice',
    })
  })

  it('warns when some offline harnesses are not expected to be down', () => {
    const item = harnessHealth(harnessState({ paired: 2, online: 0 }), [
      { online: false, notifyWhenOffline: false },
      { online: false, notifyWhenOffline: true },
    ])
    expect(item).toMatchObject({
      tone: 'warn',
      status: 'All offline',
    })
  })

  it('keeps an expected offline harness out of the warning while another is online', () => {
    const item = harnessHealth(harnessState({ paired: 2, online: 1 }), [
      { online: true, notifyWhenOffline: true },
      { online: false, notifyWhenOffline: false },
    ])
    expect(item).toMatchObject({
      tone: 'ok',
      status: '1 of 2 online',
      detail: '1 expected offline',
    })
  })

  it('warns when a connected adapter cannot reach its harness', () => {
    const item = harnessHealth(harnessState({ paired: 2, online: 2, unreachable: 1 }), [
      { online: true, harnessReachable: true },
      {
        online: true,
        harnessReachable: false,
        label: 'OpenCode',
        harnessError: 'The harness did not answer its health check',
      },
    ])
    expect(item).toMatchObject({
      tone: 'warn',
      status: '2 of 2 online · 1 unreachable',
    })
    expect(item.detail).toContain('OpenCode')
    expect(item.detail).toContain('did not answer')
  })

  it('uses the snapshot unreachable count when connection rows are not supplied', () => {
    const item = harnessHealth(harnessState({ paired: 2, online: 2, unreachable: 1 }))
    expect(item).toMatchObject({
      tone: 'warn',
      status: '2 of 2 online · 1 unreachable',
    })
    expect(item.detail).toContain('cannot reach its harness')
  })

  it('keeps a muted unreachable harness out of the warning', () => {
    const item = harnessHealth(harnessState({ paired: 1, online: 1, unreachable: 1 }), [
      { online: true, harnessReachable: false, notifyWhenOffline: false },
    ])
    expect(item).toMatchObject({ tone: 'ok', status: '1 of 1 online' })
  })
  it('keeps lifecycle offline quiet and excludes it from warning counts', () => {
    const item = harnessHealth(harnessState({ paired: 2, online: 0 }), [
      {
        online: false,
        lifecycle: {
          state: 'offline',
          desired: 'stopped',
          since: '2026-01-01T00:00:00.000Z',
        },
      },
      {
        online: false,
        lifecycle: {
          state: 'offline',
          desired: 'stopped',
          since: '2026-01-01T00:00:00.000Z',
        },
      },
    ])
    expect(item).toMatchObject({
      tone: 'idle',
      status: 'Offline',
      detail: '2 paired, offline by choice',
    })
  })

  it('treats lifecycle starting and stopping as neutral progress', () => {
    const starting = harnessHealth(harnessState({ paired: 1, online: 0 }), [
      {
        online: false,
        lifecycle: {
          state: 'starting',
          desired: 'running',
          since: '2026-01-01T00:00:00.000Z',
        },
      },
    ])
    expect(starting).toMatchObject({ tone: 'idle', status: 'Starting' })

    const mixed = harnessHealth(harnessState({ paired: 2, online: 1 }), [
      {
        online: true,
        lifecycle: {
          state: 'online',
          desired: 'running',
          since: '2026-01-01T00:00:00.000Z',
        },
      },
      {
        online: false,
        lifecycle: {
          state: 'stopping',
          desired: 'stopped',
          since: '2026-01-01T00:00:00.000Z',
        },
      },
    ])
    expect(mixed.tone).toBe('ok')
    expect(mixed.status).toBe('1 of 2 online · 1 stopping')
  })

  it('counts lifecycle errors as bad and names their reason', () => {
    const item = harnessHealth(harnessState({ paired: 2, online: 1 }), [
      {
        online: true,
        label: 'OpenCode',
        lifecycle: {
          state: 'online',
          desired: 'running',
          since: '2026-01-01T00:00:00.000Z',
        },
      },
      {
        online: false,
        label: 'Claude Code',
        lifecycle: {
          state: 'error',
          desired: 'stopped',
          reason: 'stop_failed',
          since: '2026-01-01T00:00:00.000Z',
        },
      },
    ])
    expect(item).toMatchObject({
      tone: 'bad',
      status: '1 of 2 online · 1 error',
    })
    expect(item.detail).toContain('Claude Code: The stop command failed.')
  })
})

describe('localHealth', () => {
  it('counts socket connections while listening', () => {
    const item = localHealth(local({ connections: 3 }))
    expect(item.tone).toBe('ok')
    expect(item.detail).toContain('3 socket connections')
  })

  it('marks a desired but unavailable listener as bad', () => {
    expect(localHealth(local({ active: false, error: 'EADDRINUSE' }))).toMatchObject({
      tone: 'bad',
      detail: 'EADDRINUSE',
    })
  })

  it('keeps a disabled transport idle', () => {
    expect(localHealth(local({ desired: false, active: false })).tone).toBe('idle')
  })
})

describe('relayHealth', () => {
  it('maps relay states to readable tones', () => {
    expect(relayHealth(relay()).tone).toBe('ok')
    expect(relayHealth(relay({ status: 'reconnecting' })).tone).toBe('warn')
    expect(relayHealth(relay({ status: 'offline' })).tone).toBe('bad')
    expect(relayHealth(relay({ status: 'disabled', desired: false })).tone).toBe('idle')
  })

  it('calls out a local-only hub', () => {
    expect(relayHealth(relay({ status: 'disabled', configured: false })).status).toBe(
      'Not configured'
    )
  })
})

describe('pushHealth', () => {
  it('warns about failing deliveries', () => {
    expect(pushHealth(push({ failing: 2 }))).toMatchObject({
      tone: 'warn',
      status: 'Degraded',
    })
  })

  it('treats a reported error as bad and a disabled feature as idle', () => {
    expect(pushHealth(push({ error: 'VAPID missing' })).tone).toBe('bad')
    expect(pushHealth(push({ desired: false, effective: false })).tone).toBe('idle')
  })

  it('keeps storage failures separate from a missing VAPID key', () => {
    const result = pushHealth(push({ storageAvailable: false, storageError: 'EACCES' }))
    expect(result).toMatchObject({ tone: 'warn', status: 'Storage error', detail: 'EACCES' })
  })
})

describe('orchestrationHealth', () => {
  it('reports a healthy local service', () => {
    expect(orchestrationHealth(orchestration())).toMatchObject({
      tone: 'ok',
      status: 'Running',
      tab: 'plugins',
    })
  })

  it('flags a port conflict and keeps a stopped service idle', () => {
    expect(orchestrationHealth(orchestration({ effective: false, state: 'foreign' })).tone).toBe(
      'bad'
    )
    expect(orchestrationHealth(orchestration({ effective: false, state: 'stopped' })).tone).toBe(
      'idle'
    )
  })
})

describe('storageHealth', () => {
  it('counts errors and warnings independently', () => {
    const result = storageHealth([
      storage('ok'),
      storage('warn'),
      storage('missing'),
      storage('error'),
    ])
    expect(result.tone).toBe('bad')
    expect(result.errors).toBe(1)
    expect(result.warnings).toBe(2)
  })

  it('stays idle when nothing was reported', () => {
    expect(storageHealth([])).toMatchObject({ tone: 'idle', label: 'No entries' })
  })
})

describe('hubHealth', () => {
  it('summarizes an active hub with its platform, process, and version', () => {
    const item = hubHealth(agent())
    expect(item).toMatchObject({
      key: 'hub',
      label: 'Hub',
      tab: 'settings',
      tone: 'ok',
      status: 'Connections active',
    })
    expect(item.detail).toContain('linux/x64')
    expect(item.detail).toContain('pid 4242')
    expect(item.detail).toContain('v0.1.0')
  })

  it('keeps an offline hub idle and names the container process', () => {
    const item = hubHealth(agent({ stopped: true, container: true }))
    expect(item).toMatchObject({ tone: 'idle', status: 'Connections inactive' })
    expect(item.detail).toContain('container')
  })
})

describe('buildHealth', () => {
  it('returns one item for each health surface', () => {
    const snapshot = {
      harness: harnessState(),
      local: local(),
      relay: relay(),
      push: push(),
      controls: {
        stopped: false,
        features: [],
        monitoring: { enabled: true },
        sync: { enabled: true, intervalMs: 30_000 },
        orchestration: orchestration(),
      },
      storage: [storage('ok')],
    } as unknown as Parameters<typeof buildHealth>[0]

    expect(buildHealth(snapshot).map((item) => item.key)).toEqual([
      'harness',
      'local',
      'relay',
      'push',
      'orchestration',
    ])
  })
})

describe('overviewHealth', () => {
  it('leads with the hub and orders the overview strip', () => {
    const snapshot = {
      agent: agent(),
      harness: harnessState(),
      local: local(),
      relay: relay(),
      push: push(),
      controls: {
        stopped: false,
        features: [],
        monitoring: { enabled: true },
        sync: { enabled: true, intervalMs: 30_000 },
        orchestration: orchestration(),
      },
      storage: [storage('ok')],
    } as unknown as Parameters<typeof overviewHealth>[0]

    expect(overviewHealth(snapshot).map((item) => item.key)).toEqual([
      'hub',
      'local',
      'relay',
      'harness',
      'push',
      'orchestration',
      'storage',
    ])
  })
})

describe('storageHealthItem', () => {
  it('opens Network and carries the storage summary', () => {
    const item = storageHealthItem([storage('ok'), storage('warn')])
    expect(item).toMatchObject({
      key: 'storage',
      label: 'Storage',
      tab: 'connections',
      tone: 'warn',
      status: '1 warning',
    })
    expect(item.detail).toContain('1 warning')
  })
})

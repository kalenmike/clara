import { describe, expect, it } from 'vitest'
import {
  PANEL_API_VERSION,
  type PanelHarness,
  type PanelSnapshot,
  type PanelStorageEntry,
} from '@clara/shared-types'
import { buildNotifications } from './notifications.ts'
import { isPanelTab } from './tabs.ts'

function harness(overrides: Partial<PanelHarness> = {}): PanelHarness {
  return {
    id: 'harness-a',
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'local',
    online: true,
    requiredProtocolVersion: 2,
    protocolVersion: 2,
    outdated: false,
    credentialConfigured: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function storage(overrides: Partial<PanelStorageEntry> = {}): PanelStorageEntry {
  return {
    key: 'database',
    label: 'Database',
    path: '/home/clara/.config/clara/state.db',
    exists: true,
    writable: true,
    status: 'ok',
    ...overrides,
  }
}

function snapshot(overrides: Partial<PanelSnapshot> = {}): PanelSnapshot {
  return {
    harnessPairings: [],
    apiVersion: PANEL_API_VERSION,
    generatedAt: '2026-01-01T00:00:00.000Z',
    agent: {
      version: '0.1.0',
      protocol: 2,
      startedAt: '2026-01-01T00:00:00.000Z',
      uptimeMs: 1_000,
      pid: 1,
      node: '22',
      platform: 'linux',
      arch: 'x64',
      memoryRssBytes: 1,
      configPath: '/home/clara/.config/clara/config.json',
      configDir: '/home/clara/.config/clara',
      pairedDevices: 1,
      stopped: false,
      container: false,
    },
    auth: { username: 'owner', role: 'superadmin' },
    config: {
      localHost: { value: '127.0.0.1', source: 'default' },
      localPort: { value: 8788, source: 'default' },
      relayUrl: { value: null, source: 'none' },
      relayRoom: { value: null, source: 'none' },
      pairingBaseUrl: { value: 'http://127.0.0.1:8080', source: 'default' },
      vapidSubject: { value: 'mailto:owner@example.com', source: 'default' },
    },
    harness: { configured: true, paired: 1, online: 1, desired: true, effective: true },
    harnesses: [harness()],
    local: {
      host: '127.0.0.1',
      port: 8788,
      url: 'ws://127.0.0.1:8788',
      connections: 1,
      desired: true,
      active: true,
      effective: true,
    },
    relay: {
      configured: false,
      status: 'disabled',
      desired: false,
      effective: false,
      agentTokenConfigured: false,
    },
    clients: [],
    devices: [],
    push: {
      enabled: false,
      desired: false,
      effective: false,
      subscriptions: 0,
      failing: 0,
      vapidConfigured: false,
      storageAvailable: true,
    },
    controls: {
      stopped: false,
      features: [],
      monitoring: { enabled: false },
      sync: { enabled: false, intervalMs: 30_000 },
      orchestration: { desired: false, effective: false, state: 'stopped', url: '' },
    },
    storage: [],
    events: [],
    traffic: {
      enabled: false,
      windowMs: 60_000,
      warmup: false,
      totals: {
        bytesIn: 0,
        bytesOut: 0,
        framesIn: 0,
        framesOut: 0,
        requests: 0,
        sessionsOpened: 0,
        sessionsClosed: 0,
      },
      rate: {
        windowMs: 60_000,
        bytesInPerSecond: 0,
        bytesOutPerSecond: 0,
        requestsPerMinute: 0,
        errorsPerMinute: 0,
      },
      errors: {
        handshake: 0,
        crypto: 0,
        orphan: 0,
        dropped: 0,
        refused: 0,
        limited: 0,
        upstream: 0,
        expired: 0,
        misrouted: 0,
      },
      peak: { bytesIn: 0, bytesOut: 0, requests: 0, errors: 0 },
      series: [],
      byTransport: {
        local: { bytesIn: 0, bytesOut: 0, framesIn: 0, framesOut: 0, requests: 0 },
        relay: { bytesIn: 0, bytesOut: 0, framesIn: 0, framesOut: 0, requests: 0 },
      },
      spike: [],
    },
    ...overrides,
  }
}

describe('buildNotifications', () => {
  it('reports nothing for a healthy hub', () => {
    expect(buildNotifications(snapshot())).toEqual([])
  })

  it('reports a failed snapshot refresh as an error', () => {
    expect(buildNotifications(snapshot(), 'Panel API timed out')).toEqual([
      {
        id: 'snapshot-error',
        tone: 'error',
        title: 'Live hub status is unavailable',
        detail: 'Panel API timed out',
        target: 'overview',
        action: 'Open overview',
      },
    ])
  })

  it('points stopped connections at the overview', () => {
    const items = buildNotifications(
      snapshot({ controls: { ...snapshot().controls, stopped: true } })
    )
    expect(items).toContainEqual(
      expect.objectContaining({
        id: 'connections-stopped',
        tone: 'warning',
        target: 'overview',
      })
    )
  })

  it('reports each current outdated adapter and skips forgotten rows', () => {
    const items = buildNotifications(
      snapshot({
        harnesses: [
          harness({ id: 'harness-a', outdated: true, protocolVersion: 1 }),
          harness({ id: 'harness-b', label: 'Claude Code', outdated: true }),
          harness({ id: 'harness-c', label: 'Pi', outdated: true, forgottenAt: '2026-01-01' }),
        ],
      })
    )

    const outdated = items.filter((item) => item.id.startsWith('adapter-outdated:'))
    expect(outdated).toHaveLength(2)
    expect(outdated[0]).toMatchObject({
      id: 'adapter-outdated:harness-a',
      tone: 'warning',
      target: 'devices',
    })
    expect(outdated[0]?.detail).toContain('protocol 1')
    expect(outdated[1]?.title).toContain('Claude Code')
  })

  it('turns health failures into notifications with their owning tab', () => {
    const items = buildNotifications(
      snapshot({
        local: {
          ...snapshot().local,
          active: false,
          effective: false,
          desired: true,
          error: 'bind failed',
        },
        push: {
          ...snapshot().push,
          enabled: true,
          desired: true,
          effective: true,
          subscriptions: 4,
          failing: 2,
          vapidConfigured: true,
        },
        controls: {
          ...snapshot().controls,
          orchestration: {
            desired: true,
            effective: false,
            state: 'foreign',
            url: 'http://127.0.0.1:8789',
            error: 'port in use',
          },
        },
      })
    )

    expect(items).toContainEqual(
      expect.objectContaining({
        id: 'health:local',
        tone: 'error',
        target: 'connections',
        detail: 'bind failed',
      })
    )
    expect(items).toContainEqual(
      expect.objectContaining({
        id: 'health:push',
        tone: 'warning',
        target: 'connections',
      })
    )
    expect(items).toContainEqual(
      expect.objectContaining({
        id: 'health:orchestration',
        tone: 'error',
        target: 'plugins',
        action: 'Open plugins',
      })
    )
  })

  it('reports unhealthy storage and ignores healthy entries', () => {
    const items = buildNotifications(
      snapshot({
        storage: [
          storage(),
          storage({
            key: 'subscriptions',
            label: 'Push subscriptions',
            status: 'error',
            detail: 'unreadable',
          }),
          storage({ key: 'secret-key', label: 'Secret key', status: 'missing' }),
        ],
      })
    )

    const storageItems = items.filter((item) => item.id.startsWith('storage:'))
    expect(storageItems).toEqual([
      expect.objectContaining({
        id: 'storage:subscriptions',
        tone: 'error',
        target: 'connections',
      }),
      expect.objectContaining({
        id: 'storage:secret-key',
        tone: 'warning',
        target: 'connections',
      }),
    ])
  })

  it('reports each online harness that is unreachable, with its host and error', () => {
    const items = buildNotifications(
      snapshot({
        harnesses: [
          harness({
            id: 'harness-a',
            label: 'Studio',
            kind: 'opencode',
            harnessReachable: false,
            harnessError: 'The harness did not answer its health check',
            host: { hostname: 'studio', installMethod: 'ssh' },
          }),
        ],
      })
    )

    const item = items.find((entry) => entry.id === 'harness-unreachable:harness-a')
    expect(item).toMatchObject({
      id: 'harness-unreachable:harness-a',
      tone: 'warning',
      target: 'devices',
      action: 'Open devices',
      title: 'OpenCode is unreachable on Studio',
    })
    expect(item?.detail).toContain('connected to the hub')
    expect(item?.detail).toContain('studio · SSH')
    expect(item?.detail).toContain('did not answer its health check')
    expect(item?.detail).toContain('retry')
  })

  it('does not repeat an identical adapter and harness label', () => {
    const items = buildNotifications(
      snapshot({ harnesses: [harness({ harnessReachable: false })] })
    )
    expect(items.find((entry) => entry.id === 'harness-unreachable:harness-a')).toMatchObject({
      title: 'OpenCode is unreachable',
    })
  })

  it('keeps a muted or forgotten unreachable harness quiet', () => {
    const items = buildNotifications(
      snapshot({
        harnesses: [
          harness({ id: 'harness-a', harnessReachable: false, notifyWhenOffline: false }),
          harness({
            id: 'harness-b',
            label: 'Claude Code',
            kind: 'claude',
            harnessReachable: false,
            forgottenAt: '2026-01-01',
          }),
        ],
      })
    )

    expect(items.filter((item) => item.id.startsWith('harness-unreachable:'))).toEqual([])
  })

  it('clears the unreachable notification when reachability recovers', () => {
    const unreachable = buildNotifications(
      snapshot({
        harnesses: [harness({ harnessReachable: false })],
      })
    )
    expect(unreachable.some((item) => item.id === 'harness-unreachable:harness-a')).toBe(true)

    const recovered = buildNotifications(
      snapshot({
        harnesses: [harness({ harnessReachable: true })],
      })
    )
    expect(recovered.some((item) => item.id === 'harness-unreachable:harness-a')).toBe(false)
  })

  it('keeps every notification target navigable', () => {
    const items = buildNotifications(
      snapshot({
        controls: { ...snapshot().controls, stopped: true },
        harnesses: [harness({ outdated: true })],
        storage: [storage({ status: 'warn' })],
      }),
      'stale'
    )

    expect(items.length).toBeGreaterThan(0)
    for (const item of items) expect(isPanelTab(item.target)).toBe(true)
  })
})

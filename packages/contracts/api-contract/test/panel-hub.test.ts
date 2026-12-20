import { describe, expect, it } from 'vitest'
import {
  CLARA_PANEL_SESSION_HEADER,
  claraHubLogsSchema,
  claraHubStatusSchema,
  claraPanelAuthInfoSchema,
  claraPanelAuthStatusSchema,
  claraPanelLoginRequestSchema,
  claraPanelLoginResultSchema,
  claraPanelLogoutResultSchema,
  claraPanelPasswordChangeRequestSchema,
  claraPanelSetupRequestSchema,
} from '../src/index.ts'

const hubStatus = {
  apiVersion: 21,
  generatedAt: '2026-12-20T00:00:00.000Z',
  agent: {
    version: '0.1.0',
    protocol: 1,
    startedAt: '2026-12-20T00:00:00.000Z',
    uptimeMs: 1_000,
    pid: 42,
    node: 'v22.0.0',
    platform: 'linux',
    arch: 'x64',
    memoryRssBytes: 1_024,
    configPath: '/tmp/clara/config.json',
    configDir: '/tmp/clara',
    pairedDevices: 1,
    stopped: false,
    container: false,
  },
  config: {
    localHost: { value: '127.0.0.1', source: 'default' },
    localAccess: { value: 'loopback', source: 'default' },
    localBindHost: { value: '', source: 'default' },
    localPort: { value: 8788, source: 'default' },
    relayUrl: { value: null, source: 'none' },
    relayRoom: { value: null, source: 'none' },
    pairingBaseUrl: { value: 'http://127.0.0.1:8788', source: 'default' },
    vapidSubject: { value: '', source: 'none' },
  },
  harness: {
    configured: true,
    paired: 1,
    online: 1,
    desired: true,
    effective: true,
  },
  harnesses: [
    {
      id: 'harness-1',
      harnessId: 'h1',
      kind: 'opencode',
      label: 'OpenCode',
      transport: 'local',
      online: true,
      requiredProtocolVersion: 1,
      outdated: false,
      credentialConfigured: true,
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
  ],
  harnessPairings: [],
  local: {
    host: '127.0.0.1',
    port: 8788,
    url: 'ws://127.0.0.1:8788/ws',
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
  clients: [
    {
      sid: 's1',
      transport: 'local',
      kind: 'device',
      connectedAt: '2026-12-20T00:00:00.000Z',
      lastSeenAt: '2026-12-20T00:00:00.000Z',
      idleMs: 0,
      requests: 0,
      holdPhone: false,
    },
  ],
  devices: [
    {
      id: 'd1',
      label: 'Laptop',
      fingerprint: 'fp',
      createdAt: '2026-12-20T00:00:00.000Z',
      liveSessions: 1,
    },
  ],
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
    features: [{ name: 'opencode', configured: true, desired: true, effective: true }],
    monitoring: { enabled: false },
    sync: { enabled: true, intervalMs: 30_000 },
    orchestration: { desired: false, effective: false, state: 'stopped', url: '' },
    history: {
      enabled: false,
      archiveSealDays: 0,
      retentionDays: 0,
      maintenance: { status: 'succeeded', lastRunAt: 1 },
    },
    cases: {
      enabled: false,
      target: 'thread',
      adapterId: '',
      provider: '',
      model: '',
      userTurnThreshold: 2,
      assistantMessageInterval: 4,
    },
    routing: {
      workspace: '/work',
      scopes: [
        {
          scopeType: 'workspace',
          scopeId: '',
          adapter: 'opencode',
          provider: 'ollama',
          model: 'model',
          updatedAt: '2026-12-20T00:00:00.000Z',
        },
      ],
    },
  },
  storage: [
    {
      key: 'config',
      label: 'Server config',
      path: '/tmp/clara/config.json',
      exists: true,
      writable: true,
      status: 'ok',
    },
  ],
  traffic: {
    enabled: false,
    windowMs: 60_000,
    warmup: true,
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
}

describe('panel auth contract', () => {
  it('uses the tunnel session header constant', () => {
    expect(CLARA_PANEL_SESSION_HEADER).toBe('x-clara-panel-session')
  })

  it('validates panel auth status and users', () => {
    expect(
      claraPanelAuthStatusSchema.safeParse({
        authenticated: false,
        setupRequired: true,
        setupTokenRequired: false,
        resetPending: false,
      }).success
    ).toBe(true)
    expect(
      claraPanelAuthStatusSchema.safeParse({
        authenticated: true,
        user: { id: 'u1', username: 'admin', role: 'superadmin' },
      }).success
    ).toBe(true)
    expect(
      claraPanelAuthStatusSchema.safeParse({
        authenticated: true,
        user: { id: 'u1', username: 'admin', role: 'owner' },
      }).success
    ).toBe(false)
    expect(
      claraPanelAuthStatusSchema.safeParse({
        authenticated: true,
        setupRequired: false,
      }).success
    ).toBe(false)
    expect(
      claraPanelAuthInfoSchema.safeParse({ username: 'admin', role: 'superadmin' }).success
    ).toBe(true)
    expect(claraPanelAuthInfoSchema.safeParse({ username: '', role: 'superadmin' }).success).toBe(
      false
    )
  })

  it('validates panel auth requests and results', () => {
    expect(
      claraPanelLoginRequestSchema.safeParse({ username: 'admin', password: 'secret' }).success
    ).toBe(true)
    expect(
      claraPanelLoginRequestSchema.safeParse({
        username: 'admin',
        password: '',
        remember: true,
      }).success
    ).toBe(false)
    expect(
      claraPanelSetupRequestSchema.safeParse({
        token: 'setup-token',
        username: 'admin',
        password: 'secret',
        remember: false,
      }).success
    ).toBe(true)
    expect(
      claraPanelSetupRequestSchema.safeParse({ username: 'admin', password: 'secret' }).success
    ).toBe(true)
    expect(
      claraPanelSetupRequestSchema.safeParse({ username: '', password: 'secret' }).success
    ).toBe(false)
    expect(
      claraPanelPasswordChangeRequestSchema.safeParse({
        currentPassword: 'old-secret',
        newPassword: 'new-secret',
      }).success
    ).toBe(true)
    expect(
      claraPanelPasswordChangeRequestSchema.safeParse({
        currentPassword: 'old-secret',
        newPassword: '',
      }).success
    ).toBe(false)
    expect(
      claraPanelLoginResultSchema.safeParse({
        user: { id: 'u1', username: 'admin', role: 'superadmin' },
        token: 'session-token',
        maxAgeSeconds: 43_200,
        remember: false,
      }).success
    ).toBe(true)
    expect(
      claraPanelLoginResultSchema.safeParse({
        user: { id: 'u1', username: 'admin', role: 'superadmin' },
        token: 'session-token',
        maxAgeSeconds: -1,
        remember: false,
      }).success
    ).toBe(false)
    expect(claraPanelLogoutResultSchema.safeParse({ ok: true }).success).toBe(true)
    expect(claraPanelLogoutResultSchema.safeParse({ ok: false }).success).toBe(false)
  })
})

describe('hub status and logs contract', () => {
  it('validates hub log snapshots', () => {
    expect(
      claraHubLogsSchema.safeParse({
        generatedAt: '2026-12-20T00:00:00.000Z',
        events: [{ at: '2026-12-20T00:00:00.000Z', level: 'info', message: 'hub started' }],
      }).success
    ).toBe(true)
    expect(
      claraHubLogsSchema.safeParse({
        generatedAt: '2026-12-20T00:00:00.000Z',
        events: [{ at: '2026-12-20T00:00:00.000Z', level: 'debug', message: 'nope' }],
      }).success
    ).toBe(false)
  })

  it('validates the hub status snapshot without events or auth', () => {
    expect(claraHubStatusSchema.safeParse(hubStatus).success).toBe(true)
    const withoutPairings = { ...hubStatus }
    delete (withoutPairings as Partial<typeof hubStatus>).harnessPairings
    expect(claraHubStatusSchema.safeParse(withoutPairings).success).toBe(true)
    expect(claraHubStatusSchema.safeParse({ ...hubStatus, apiVersion: 'v21' }).success).toBe(false)
    const missingTraffic = { ...hubStatus }
    delete (missingTraffic as Partial<typeof hubStatus>).traffic
    expect(claraHubStatusSchema.safeParse(missingTraffic).success).toBe(false)
    expect(
      claraHubStatusSchema.safeParse({
        ...hubStatus,
        controls: {
          ...hubStatus.controls,
          features: [{ name: 'unknown', configured: false, desired: false, effective: false }],
        },
      }).success
    ).toBe(false)
  })

  it('accepts optional hub resources and relay deployment fields', () => {
    const rich = {
      ...hubStatus,
      harnesses: [
        {
          ...hubStatus.harnesses[0],
          host: { hostname: 'dev-box', installMethod: 'local' },
          resources: {
            sampledAt: '2026-12-20T00:00:00.000Z',
            platform: 'linux',
            arch: 'x64',
            cpu: { cores: 2, hostCores: 4, source: 'cgroup' },
            memory: { totalBytes: 1_000, freeBytes: 250, usedPercent: 75, source: 'cgroup' },
            disks: [
              {
                label: 'Adapter data',
                path: '/data',
                totalBytes: 100,
                freeBytes: 25,
                usedPercent: 75,
              },
            ],
          },
        },
      ],
      relay: {
        ...hubStatus.relay,
        cloudflare: {
          available: true,
          managed: false,
          envManaged: false,
          connected: false,
          tokenStored: false,
        },
      },
    }
    expect(claraHubStatusSchema.safeParse(rich).success).toBe(true)
  })
})

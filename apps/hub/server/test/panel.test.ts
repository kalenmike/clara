import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { HARNESS_PROTOCOL_VERSION } from '@clara/harness-protocol'
import { InstallRequestError } from '@clara/adapter-install'
import {
  encodeHarnessPairingCode,
  HARNESS_PAIRING_CODE_PREFIX,
  MAX_DEVICE_ALIAS_LENGTH,
  PANEL_API_VERSION,
  PROTOCOL_VERSION,
  type AdapterInstallJob,
  type AdapterInstallJobInput,
  type PanelConfigInfo,
  type PanelConfigMutationResponse,
  type PanelConfigUpdate,
  type AdapterInstallOffer,
  type AdapterInstallOfferInput,
  type PanelCasesCatalog,
  type PanelCasesControl,
  type PanelCasesUpdate,
  type PanelControls,
  type PanelInstallInfo,
  type PanelInstallTargets,
  type PanelMutationResponse,
  type PanelRelayUpdate,
  type PanelRoutingCatalog,
  type PanelRoutingControl,
  type PanelRoutingScope,
  type PanelRoutingUpdate,
  type PanelThreadsQuery,
  type PanelThreadsResponse,
  type PanelSnapshot,
} from '@clara/shared-types'
import {
  PanelControlError,
  type PanelCaseControl,
  type PanelControlService,
  type PanelRoutingControl as PanelRoutingControlService,
} from '../src/panel/controls.ts'
import type { InstallService } from '../src/panel/install-service.ts'
import { PanelAuth } from '../src/panel/auth.ts'
import { hashPassword } from '../src/panel/password.ts'
import type { PanelDataSource } from '../src/panel/runtime.ts'
import type { RegistryService } from '../src/registry/registry-service.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { PanelUserStore } from '../src/store/panel-users.ts'
import { startPanelStack, type PanelStack } from './support/panel-stack.ts'

const tempDirs: string[] = []
const servers: PanelStack[] = []
const databases: ClaraDatabase[] = []
const cookies = new WeakMap<PanelStack, string>()

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-panel-'))
  tempDirs.push(dir)
  return dir
}

function snapshot(): PanelSnapshot {
  return {
    apiVersion: PANEL_API_VERSION,
    generatedAt: new Date(0).toISOString(),
    agent: {
      version: '0.1.0',
      protocol: 2,
      startedAt: new Date(0).toISOString(),
      uptimeMs: 1,
      pid: 1,
      node: 'v22.22.0',
      platform: 'linux',
      arch: 'x64',
      memoryRssBytes: 1,
      configPath: '/tmp/config/server.json',
      configDir: '/tmp/config',
      pairedDevices: 0,
      stopped: false,
      container: false,
    },
    auth: { username: 'admin', role: 'superadmin' },
    config: {
      localHost: { value: '127.0.0.1', source: 'default' },
      localPort: { value: 8788, source: 'default' },
      relayUrl: { value: null, source: 'none' },
      relayRoom: { value: null, source: 'none' },
      pairingBaseUrl: { value: 'https://clara.example', source: 'default' },
      vapidSubject: { value: 'https://clara.local', source: 'default' },
    },
    harness: { configured: true, paired: 1, online: 1, desired: true, effective: true },
    harnessPairings: [],
    harnesses: [
      {
        id: 'harness-1',
        harnessId: 'harness-a',
        kind: 'opencode',
        label: 'Test OpenCode',
        transport: 'local',
        online: true,
        capabilities: {},
        protocolVersion: HARNESS_PROTOCOL_VERSION,
        requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
        outdated: false,
        credentialConfigured: true,
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString(),
      },
    ],
    local: {
      host: '127.0.0.1',
      port: 8788,
      url: 'ws://127.0.0.1:8788/ws',
      connections: 0,
      desired: true,
      active: true,
      effective: true,
    },
    relay: {
      configured: false,
      status: 'disabled',
      desired: true,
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
      features: [
        { name: 'opencode', configured: true, desired: true, effective: true },
        { name: 'local', configured: true, desired: true, effective: true },
        { name: 'relay', configured: false, desired: true, effective: false },
        { name: 'push', configured: false, desired: false, effective: false },
      ],
      monitoring: { enabled: true },
      sync: { enabled: true, intervalMs: 30_000 },
      orchestration: {
        desired: false,
        effective: false,
        state: 'stopped',
        url: 'http://127.0.0.1:8789',
      },
    },
    storage: [],
    events: [],
    traffic: {
      enabled: true,
      since: new Date(0).toISOString(),
      windowMs: 3_600_000,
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
  }
}

function source(): PanelDataSource {
  return { snapshot: async () => snapshot() }
}

type FakeControls = PanelControlService & {
  state: PanelControls
  config: PanelConfigInfo
  features: Array<{ feature: string; enabled: boolean }>
  stops: boolean[]
  monitorings: boolean[]
  syncs: Array<{ enabled: boolean; intervalMs: number }>
  orchestration: boolean[]
  histories: Array<
    boolean | { enabled?: boolean; archiveSealDays?: number; retentionDays?: number }
  >
  historyClears: Array<string | undefined>
  configs: PanelConfigUpdate[]
  relayUpdates: PanelRelayUpdate[]
  pushStorage: Array<'reload' | 'reset'>
  clears: number
  roomRegenerations: number
  devicePairings: unknown[]
  cancelledDevicePairings: string[]
  adapterOffers: AdapterInstallOfferInput[]
  cancelledHarnessPairings: string[]
}

function fakeControls(initial: Partial<PanelControls> = {}): FakeControls {
  const state: PanelControls = {
    stopped: false,
    features: [
      { name: 'opencode', configured: true, desired: true, effective: true },
      { name: 'local', configured: true, desired: true, effective: true },
      { name: 'relay', configured: false, desired: false, effective: false },
      { name: 'push', configured: false, desired: false, effective: false },
    ],
    monitoring: { enabled: true },
    sync: { enabled: true, intervalMs: 30_000 },
    history: { enabled: false, archiveSealDays: 30, retentionDays: 0 },
    orchestration: {
      desired: false,
      effective: false,
      state: 'stopped',
      url: 'http://127.0.0.1:8789',
    },
    ...initial,
  }
  const config: PanelConfigInfo = {
    localHost: { value: '127.0.0.1', source: 'default' },
    localPort: { value: 8788, source: 'default' },
    relayUrl: { value: null, source: 'none' },
    relayRoom: { value: null, source: 'none' },
    pairingBaseUrl: { value: 'https://clara.example', source: 'default' },
    vapidSubject: { value: 'https://clara.local', source: 'default' },
  }
  const features: Array<{ feature: string; enabled: boolean }> = []
  const stops: boolean[] = []
  const monitorings: boolean[] = []
  const syncs: Array<{ enabled: boolean; intervalMs: number }> = []
  const orchestration: boolean[] = []
  const histories: Array<
    boolean | { enabled?: boolean; archiveSealDays?: number; retentionDays?: number }
  > = []
  const historyClears: Array<string | undefined> = []
  const configs: PanelConfigUpdate[] = []
  const relayUpdates: PanelRelayUpdate[] = []
  const pushStorage: Array<'reload' | 'reset'> = []
  let clears = 0
  let roomRegenerations = 0
  const devicePairings: unknown[] = []
  const cancelledDevicePairings: string[] = []
  const adapterOffers: AdapterInstallOfferInput[] = []
  const cancelledHarnessPairings: string[] = []
  return {
    state,
    config,
    features,
    stops,
    monitorings,
    syncs,
    orchestration,
    histories,
    historyClears,
    configs,
    relayUpdates,
    pushStorage,
    get clears() {
      return clears
    },
    get roomRegenerations() {
      return roomRegenerations
    },
    devicePairings,
    cancelledDevicePairings,
    adapterOffers,
    cancelledHarnessPairings,
    controls: () => state,
    setFeature: async (feature, enabled) => {
      if (state.stopped) {
        throw Object.assign(new Error('The agent is stopped.'), {
          status: 409,
          code: 'agent_stopped',
        })
      }
      features.push({ feature, enabled })
      state.features = state.features.map((entry) =>
        entry.name === feature ? { ...entry, desired: enabled, effective: enabled } : entry
      )
      return state
    },
    setStopped: async (stopped) => {
      stops.push(stopped)
      state.stopped = stopped
      return state
    },
    setMonitoring: async (enabled) => {
      monitorings.push(enabled)
      state.monitoring = { enabled }
      return state
    },
    setSync: async (update) => {
      syncs.push(update)
      state.sync = { ...update }
      return state
    },
    setOrchestration: async (enabled) => {
      orchestration.push(enabled)
      state.orchestration = { ...state.orchestration, desired: enabled, effective: enabled }
      return state
    },
    setHistory: async (update) => {
      histories.push(update)
      if (typeof update === 'boolean') {
        state.history = { enabled: update, archiveSealDays: 30, retentionDays: 0 }
      } else {
        state.history = {
          enabled: update.enabled ?? state.history?.enabled ?? false,
          archiveSealDays: update.archiveSealDays ?? state.history?.archiveSealDays ?? 30,
          retentionDays: update.retentionDays ?? state.history?.retentionDays ?? 0,
        }
      }
      return state
    },
    clearHistory: async (threadID) => {
      historyClears.push(threadID)
      return { controls: state, cleared: threadID ? 1 : 2 }
    },
    reloadPushStorage: () => {
      pushStorage.push('reload')
      return { available: true, subscriptions: 0 }
    },
    resetPushStorage: () => {
      pushStorage.push('reset')
      return { available: true, subscriptions: 0 }
    },
    updateRelay: async (update) => {
      relayUpdates.push(update)
      config.relayUrl = { value: update.url ?? 'wss://relay.example', source: 'file' }
      config.relayRoom = { value: 'generated-room', source: 'generated' }
      return { config }
    },
    clearRelay: async () => {
      clears += 1
      return { config }
    },
    regenerateRelayRoom: async () => {
      roomRegenerations += 1
      return { config }
    },
    updateConfig: async (update) => {
      configs.push(update)
      if ('pairingBaseUrl' in update) {
        const value = update.pairingBaseUrl
        config.pairingBaseUrl = {
          value: value ?? 'http://127.0.0.1:8080',
          source: value ? 'file' : 'default',
        }
      }
      if ('vapidSubject' in update) {
        const value = update.vapidSubject
        config.vapidSubject = {
          value: value ?? 'https://clara.local',
          source: value ? 'file' : 'default',
        }
      }
      return config
    },
    createDevicePairing: async (value) => {
      devicePairings.push(value)
      return {
        pairing: {
          id: 'enroll',
          code: 'clara1_test',
          link: 'https://clara.example/#pair=test',
          wsUrl: 'ws://127.0.0.1:8788/ws',
          room: 'local',
          transport: 'local' as const,
          fingerprint: 'fp',
          expiresAt: new Date(0).toISOString(),
        },
      }
    },
    cancelDevicePairing: (id) => {
      cancelledDevicePairings.push(id)
    },
    createHarnessPairing: async () => ({
      pairing: {
        id: 'pair',
        kind: 'opencode',
        label: 'OpenCode',
        transport: 'docker',
        code: 'clara-harness1_test',
        wsUrl: 'ws://127.0.0.1:8788/ws',
        room: 'local',
        fingerprint: 'fp',
        expiresAt: new Date(0).toISOString(),
        createdAt: new Date(0).toISOString(),
      },
    }),
    createAdapterPairing: async (input: AdapterInstallOfferInput): Promise<AdapterInstallOffer> => {
      adapterOffers.push(input)
      return {
        pairing: {
          id: 'pair',
          kind: 'opencode',
          label: 'OpenCode',
          transport: 'docker',
          code: 'clara-harness1_test',
          wsUrl: 'ws://127.0.0.1:8788/ws',
          room: 'local',
          fingerprint: 'fp',
          expiresAt: new Date(0).toISOString(),
          createdAt: new Date(0).toISOString(),
        },
        manifest: {
          schemaVersion: 1,
          harness: 'opencode',
          version: '0.1.0',
          install: 'https://clara.example/adapters/opencode/install.sh',
          installSha256: 'a'.repeat(64),
          artifacts: {},
        },
        command:
          "curl -fsSL https://clara.example/adapters/opencode/install.sh | CLARA_ADAPTER_REGISTRY_URL='https://clara.example/adapters' sh -s -- --pair clara-harness1_test --no-runner",
        deepLink: 'clara://adapter?code=clara-harness1_test',
      }
    },
    cancelHarnessPairing: async (id) => {
      cancelledHarnessPairings.push(id)
    },
    testHarness: async () => ({
      ok: true,
      code: 'ok',
      latencyMs: 1,
      checkedAt: new Date(0).toISOString(),
    }),
    updateHarness: async () => ({ from: '0.1.0', to: '0.2.0' }),
    setHarnessOfflineAlerts: async () => ({
      harnesses: [],
      harness: { configured: true, paired: 1, online: 1, desired: true, effective: true },
    }),
    deleteHarness: async () => ({
      harnesses: [],
      harness: { configured: false, paired: 0, online: 0, desired: false, effective: false },
    }),
    forgetHarness: async () => ({
      harnesses: [],
      harness: { configured: false, paired: 0, online: 0, desired: false, effective: false },
    }),
    revokeDevice: () => undefined,
    setDeviceAlias: () => undefined,
    purgeDevice: () => undefined,
  }
}

type FakeCases = PanelCaseControl & {
  state: PanelCasesControl
  updates: PanelCasesUpdate[]
  catalogs: string[]
}

function fakeCases(initial: Partial<PanelCasesControl> = {}): FakeCases {
  const state: PanelCasesControl = {
    enabled: false,
    target: 'thread',
    adapterId: '',
    provider: '',
    model: '',
    userTurnThreshold: 3,
    assistantMessageInterval: 10,
    minSummaryIntervalMs: 120_000,
    ...initial,
  }
  const updates: PanelCasesUpdate[] = []
  const catalogs: string[] = []
  const catalog: PanelCasesCatalog = {
    adapterId: 'adapter-1',
    providers: [
      {
        id: 'opencode',
        name: 'OpenCode',
        models: [{ id: 'gpt-5', name: 'GPT-5', providerID: 'opencode', enabled: true }],
      },
    ],
  }
  return {
    state,
    updates,
    catalogs,
    read: () => state,
    update: async (update) => {
      updates.push(update)
      Object.assign(state, update)
      return state
    },
    catalog: async (adapterId) => {
      catalogs.push(adapterId)
      return { ...catalog, adapterId }
    },
  }
}

type FakeRouting = PanelRoutingControlService & {
  state: PanelRoutingControl
  updates: PanelRoutingUpdate[]
  catalogs: string[]
}

function fakeRouting(initial: Partial<PanelRoutingControl> = {}): FakeRouting {
  const state: PanelRoutingControl = {
    workspace: '/tmp/workspace',
    scopes: [
      {
        scopeType: 'workspace',
        scopeId: '/tmp/workspace',
        adapter: '',
        provider: '',
        model: '',
        updatedAt: new Date(0).toISOString(),
      },
      {
        scopeType: 'step',
        scopeId: 'plan',
        adapter: 'opencode',
        provider: 'openai',
        model: 'gpt-5',
        updatedAt: new Date(0).toISOString(),
      },
    ],
    ...initial,
  }
  const updates: PanelRoutingUpdate[] = []
  const catalogs: string[] = []
  const catalog: PanelRoutingCatalog = {
    kind: 'opencode',
    providers: [
      {
        id: 'opencode',
        name: 'OpenCode',
        models: [{ id: 'gpt-5', name: 'GPT-5', providerID: 'opencode', enabled: true }],
      },
    ],
  }

  const write = (update: PanelRoutingUpdate) => {
    updates.push(update)
    state.scopes = applyRoutingUpdate(state.scopes, update)
    return state
  }

  return {
    state,
    updates,
    catalogs,
    read: async () => state,
    update: async (update) => write(update),
    clear: async (scopeType, scopeId) => write({ scopeType, ...(scopeId ? { scopeId } : {}) }),
    catalog: async (kind) => {
      catalogs.push(kind)
      return { ...catalog, kind }
    },
  }
}

function applyRoutingUpdate(
  scopes: PanelRoutingScope[],
  update: PanelRoutingUpdate
): PanelRoutingScope[] {
  const scopeId = update.scopeType === 'workspace' ? '/tmp/workspace' : (update.scopeId ?? '')
  const withSelection = Boolean(update.adapter || update.provider || update.model)
  const next = scopes.filter(
    (scope) => !(scope.scopeType === update.scopeType && scope.scopeId === scopeId)
  )
  if (!withSelection) return next
  return [
    ...next,
    {
      scopeType: update.scopeType,
      scopeId,
      adapter: update.adapter ?? '',
      provider: update.provider ?? '',
      model: update.model ?? '',
      updatedAt: new Date(0).toISOString(),
    },
  ]
}

type FakeInstall = InstallService & {
  installTargets: PanelInstallTargets
  started: AdapterInstallJobInput[]
  cancelledJobs: string[]
  jobMap: Map<string, AdapterInstallJob>
  closed: boolean
  startError?: Error
}

function fakeInstall(refreshes: boolean[] = []): FakeInstall {
  const started: AdapterInstallJobInput[] = []
  const cancelledJobs: string[] = []
  const jobs = new Map<string, AdapterInstallJob>()
  const installTargets: PanelInstallTargets = {
    ssh: {
      available: true,
      hosts: [{ alias: 'build-box', hostname: 'build.example', user: 'dev' }],
    },
    docker: {
      available: false,
      reason: 'Docker is not available on this machine.',
      containers: [],
    },
  }
  let closed = false
  let sequence = 0
  const install = {
    installTargets,
    started,
    cancelledJobs,
    jobMap: jobs,
    startError: undefined as Error | undefined,
    get closed() {
      return closed
    },
    info: async (force = false): Promise<PanelInstallInfo> => {
      refreshes.push(force)
      return {
        enabled: true,
        available: true,
        registry: {
          provider: 'clara',
          checkedAt: new Date(0).toISOString(),
          sources: [],
          entries: [],
        },
      }
    },
    targets: async () => installTargets,
    job: (id: string) => jobs.get(id),
    cancel: (id: string) => {
      cancelledJobs.push(id)
      const job = jobs.get(id)
      if (!job || job.state !== 'running') return false
      jobs.set(id, { ...job, state: 'cancelled' })
      return true
    },
    start: async (input: AdapterInstallJobInput) => {
      started.push(input)
      if (install.startError) throw install.startError
      sequence += 1
      const job: AdapterInstallJob = {
        id: `job-${sequence}`,
        kind: input.kind,
        method: input.method,
        target:
          input.method === 'ssh'
            ? (input.host?.alias ?? input.host?.hostname ?? 'ssh')
            : input.method === 'docker'
              ? (input.container ?? 'docker')
              : 'this machine',
        state: 'running',
        startedAt: new Date(0).toISOString(),
        lines: [],
      }
      jobs.set(job.id, job)
      return job
    },
    close: () => {
      closed = true
    },
  } as unknown as FakeInstall
  return install
}

function pairingCode(kind = 'opencode', expiresAt = Date.now() + 60_000): string {
  return `${HARNESS_PAIRING_CODE_PREFIX}${encodeHarnessPairingCode({
    v: PROTOCOL_VERSION,
    role: 'adapter',
    kind,
    wsUrl: 'ws://127.0.0.1:8788/ws',
    room: 'local',
    enrollId: 'enroll-1',
    enrollToken: 'token',
    fingerprint: 'fp',
    expiresAt,
  })}`
}

async function start(
  assetsDir?: string,
  controls?: PanelControlService,
  sourceOverride?: PanelDataSource,
  install?: InstallService,
  registry?: RegistryService,
  cases?: PanelCaseControl,
  routing?: PanelRoutingControlService
): Promise<PanelStack> {
  const dir = tempDir()
  const db = openDatabase(join(dir, 'clara.db'))
  const users = new PanelUserStore(db)
  users.create('admin', await hashPassword('test-password'))
  const auth = new PanelAuth({ users, configDir: dir })
  const login = await auth.login('admin', 'test-password', 'test')
  const server = await startPanelStack({
    dir,
    backend: {
      source: sourceOverride ?? source(),
      controls,
      install,
      ...(registry ? { registry } : {}),
      ...(cases ? { cases } : {}),
      ...(routing ? { routing } : {}),
      auth,
    },
    proxy: assetsDir ? { assetsDir } : {},
  })
  servers.push(server)
  databases.push(db)
  cookies.set(server, `clara_panel_login=${login.token}`)
  return server
}

async function startSetup(onSetupComplete?: () => void): Promise<PanelStack> {
  const dir = tempDir()
  const db = openDatabase(join(dir, 'clara.db'))
  const auth = new PanelAuth({ users: new PanelUserStore(db), configDir: dir })
  const server = await startPanelStack({
    dir,
    backend: {
      source: source(),
      auth,
      onSetupComplete,
    },
  })
  servers.push(server)
  databases.push(db)
  return server
}

function get(server: PanelStack, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${server.url}${path}`, {
    ...init,
    headers: {
      ...(init.headers as Record<string, string> | undefined),
      cookie: cookies.get(server) ?? '',
    },
  })
}

function fetchPanel(server: PanelStack, path: string, init: RequestInit = {}): Promise<Response> {
  return get(server, path, init)
}

function post(
  server: PanelStack,
  path: string,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<Response> {
  return fetch(`${server.url}panel/api/v1/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-clara-panel': '1',
      ...headers,
      ...(cookies.get(server) ? { cookie: cookies.get(server) as string } : {}),
    },
    body: JSON.stringify(body),
  })
}

function put(
  server: PanelStack,
  path: string,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<Response> {
  return fetch(`${server.url}panel/api/v1/${path}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      'x-clara-panel': '1',
      ...headers,
      ...(cookies.get(server) ? { cookie: cookies.get(server) as string } : {}),
    },
    body: JSON.stringify(body),
  })
}

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close()
  for (const db of databases.splice(0)) closeDatabase(db)
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('panel server', () => {
  it('keeps health open and requires a login for the status API', async () => {
    const server = await start()

    const health = await fetch(`${server.url}health`)
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({
      ok: true,
      service: 'clara-panel',
      pid: process.pid,
      version: expect.any(String),
    })
    const backendHealth = await fetch(`${server.backendUrl}health`)
    expect(backendHealth.status).toBe(200)
    expect(await backendHealth.json()).toMatchObject({
      ok: true,
      service: 'clara-server',
      version: expect.any(String),
      protocol: PROTOCOL_VERSION,
      bindHost: '127.0.0.1',
    })

    const anonymous = await fetch(`${server.url}panel/api/v1/status`)
    expect(anonymous.status).toBe(401)

    const loginStatus = await fetch(`${server.url}panel/api/v1/login`)
    expect(loginStatus.status).toBe(200)
    expect(await loginStatus.json()).toMatchObject({ authenticated: false, setupRequired: false })

    const login = await fetch(`${server.url}panel/api/v1/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-clara-panel': '1',
      },
      body: JSON.stringify({ username: 'admin', password: 'test-password' }),
    })
    expect(login.status).toBe(200)
    expect(login.headers.get('set-cookie')).toContain('clara_panel_login=')
  })

  it('sets a long-lived cookie only for a remembered sign-in', async () => {
    const server = await start()
    const login = (remember?: boolean) =>
      fetch(`${server.url}panel/api/v1/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-clara-panel': '1' },
        body: JSON.stringify({ username: 'admin', password: 'test-password', remember }),
      })

    const remembered = await login(true)
    expect(remembered.status).toBe(200)
    expect(remembered.headers.get('set-cookie')).toContain('Max-Age=7776000')

    const tab = await login(false)
    expect(tab.status).toBe(200)
    expect(tab.headers.get('set-cookie')).toContain('Max-Age=43200')
  })

  it('rejects a non-boolean remember flag', async () => {
    const server = await start()
    const response = await fetch(`${server.url}panel/api/v1/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-clara-panel': '1' },
      body: JSON.stringify({ username: 'admin', password: 'test-password', remember: 'yes' }),
    })
    expect(response.status).toBe(400)
  })

  it('creates the owner without a token and starts the hub', async () => {
    let started = 0
    const server = await startSetup(() => {
      started += 1
    })

    const health = await fetch(`${server.backendUrl}health`)
    expect(await health.json()).toMatchObject({ setupRequired: true, setupTokenRequired: false })

    const blocked = await fetch(`${server.url}panel/api/v1/status`)
    expect(blocked.status).toBe(503)
    expect(await blocked.json()).toMatchObject({
      error: { code: 'setup_required' },
    })

    const loginStatus = await fetch(`${server.url}panel/api/v1/login`)
    expect(await loginStatus.json()).toMatchObject({
      authenticated: false,
      setupRequired: true,
      setupTokenRequired: false,
    })

    const created = await post(server, 'setup', {
      username: 'owner',
      password: 'a-long-password',
    })
    expect(created.status).toBe(200)
    expect(created.headers.get('set-cookie')).toContain('clara_panel_login=')
    expect(started).toBe(1)

    expect(await (await fetch(`${server.url}panel/api/v1/login`)).json()).toMatchObject({
      authenticated: false,
      setupRequired: false,
    })
  })

  it('routes harness mutations through the panel control service', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const pairing = await post(server, 'harnesses/pairings', {
      kind: 'opencode',
      label: 'OpenCode',
    })
    expect(pairing.status).toBe(200)

    const tested = await post(server, 'harnesses/harness-1/test', {})
    expect(tested.status).toBe(200)

    const updated = await post(server, 'harnesses/harness-1/update', {})
    expect(updated.status).toBe(200)
    expect(await updated.json()).toEqual({ from: '0.1.0', to: '0.2.0' })

    const alerts = await post(server, 'harnesses/harness-1/offline-alerts', { enabled: false })
    expect(alerts.status).toBe(200)
  })

  it('serves the adapter registry and issues setup offers', async () => {
    const controls = fakeControls()
    const refreshes: boolean[] = []
    const install = fakeInstall(refreshes)
    const server = await start(undefined, controls, undefined, install)

    const info = await get(server, 'panel/api/v1/install')
    expect(info.status).toBe(200)
    expect(await info.json()).toMatchObject({
      available: true,
      registry: { provider: 'clara' },
    })

    const refreshed = await get(server, 'panel/api/v1/install?refresh=true')
    expect(refreshed.status).toBe(200)

    const invalidRefresh = await get(server, 'panel/api/v1/install?refresh=maybe')
    expect(invalidRefresh.status).toBe(400)
    expect(refreshes).toEqual([false, true])

    const created = await post(server, 'install', {
      kind: 'opencode',
      method: 'ssh',
      transport: 'local',
      wsUrl: 'ws://192.168.1.20:8788/ws',
      opencodeUrl: 'http://127.0.0.1:4096',
    })
    expect(created.status).toBe(200)
    const body = (await created.json()) as {
      pairing: { kind: string }
      deepLink: string
      command: string
    }
    expect(body.pairing.kind).toBe('opencode')
    expect(body.deepLink).toBe('clara://adapter?code=clara-harness1_test')
    expect(body.command).toContain('--pair')
    expect(controls.adapterOffers).toEqual([
      {
        kind: 'opencode',
        method: 'ssh',
        transport: 'local',
        wsUrl: 'ws://192.168.1.20:8788/ws',
        opencodeUrl: 'http://127.0.0.1:4096',
      },
    ])

    const invalid = await post(server, 'install', { kind: 'opencode', transport: 'carrier-pigeon' })
    expect(invalid.status).toBe(400)
  })

  it('passes an optional Pi harness path to install offers', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls, undefined, fakeInstall())

    const created = await post(server, 'install', {
      kind: 'pi',
      transport: 'local',
      harnessPath: '/opt/My Tools/pi',
    })
    expect(created.status).toBe(200)
    expect(controls.adapterOffers).toEqual([
      { kind: 'pi', transport: 'local', harnessPath: '/opt/My Tools/pi' },
    ])

    const invalid = await post(server, 'install', {
      kind: 'pi',
      transport: 'local',
      harnessPath: '/tmp/pi\nrm -rf /',
    })
    expect(invalid.status).toBe(400)
    expect(controls.adapterOffers).toHaveLength(1)
  })

  it('lists and mutates registry sources through the panel', async () => {
    const calls: string[] = []
    const registrySource = {
      id: 'official',
      url: 'https://registry.test/v1',
      priority: 100,
      trusted: true,
      enabled: true,
      publicKeyConfigured: false,
      status: 'unsigned' as const,
      errors: [],
    }
    const registry = {
      sources: async (force = false) => {
        calls.push(`list:${force}`)
        return {
          path: '/tmp/clara/config.json',
          provider: 'clara' as const,
          checkedAt: new Date(0).toISOString(),
          sources: [registrySource],
        }
      },
      checkSource: async (id: string) => {
        calls.push(`check:${id}`)
        return { ...registrySource, id, status: 'ok' as const }
      },
      addSource: async (input: { id: string }) => {
        calls.push(`add:${input.id}`)
        return {
          path: '/tmp/clara/config.json',
          provider: 'clara' as const,
          checkedAt: new Date(0).toISOString(),
          sources: [registrySource, { ...registrySource, id: input.id }],
        }
      },
      updateSource: async (id: string, input: { priority?: number }) => {
        calls.push(`update:${id}:${input.priority}`)
        return {
          path: '/tmp/clara/config.json',
          provider: 'clara' as const,
          checkedAt: new Date(0).toISOString(),
          sources: [{ ...registrySource, priority: input.priority ?? 100 }],
        }
      },
      deleteSource: async (id: string) => {
        calls.push(`delete:${id}`)
        return {
          path: '/tmp/clara/config.json',
          provider: 'clara' as const,
          checkedAt: new Date(0).toISOString(),
          sources: [],
        }
      },
    } as unknown as RegistryService
    const server = await start(undefined, fakeControls(), undefined, undefined, registry)

    const listed = await fetchPanel(server, 'panel/api/v1/registries?refresh=true')
    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({
      path: '/tmp/clara/config.json',
      sources: [{ id: 'official', status: 'unsigned' }],
    })

    const added = await post(server, 'registries', {
      id: 'dev',
      url: 'http://127.0.0.1:8799/v1',
      priority: 1_000,
    })
    expect(added.status).toBe(200)
    const addedBody = (await added.json()) as { sources: Array<{ id: string }> }
    expect(addedBody.sources.map((entry) => entry.id)).toEqual(['official', 'dev'])

    const checked = await post(server, 'registries/dev/check', {})
    expect(checked.status).toBe(200)
    expect(await checked.json()).toMatchObject({ source: { id: 'dev', status: 'ok' } })

    const updated = await fetchPanel(server, 'panel/api/v1/registries/dev', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-clara-panel': '1' },
      body: JSON.stringify({ priority: 50 }),
    })
    expect(updated.status).toBe(200)

    const deleted = await fetchPanel(server, 'panel/api/v1/registries/dev', {
      method: 'DELETE',
      headers: { 'x-clara-panel': '1' },
    })
    expect(deleted.status).toBe(200)

    const forbidden = await fetchPanel(server, 'panel/api/v1/registries/dev', {
      method: 'DELETE',
    })
    expect(forbidden.status).toBe(403)

    expect(calls).toEqual(['list:true', 'add:dev', 'check:dev', 'update:dev:50', 'delete:dev'])
  })

  it('serves the store catalog and honours force refresh', async () => {
    const calls: boolean[] = []
    const catalog = {
      provider: 'clara' as const,
      checkedAt: new Date(0).toISOString(),
      packages: [
        {
          registryId: 'official',
          provider: 'clara',
          section: 'core' as const,
          product: 'clara',
          name: 'Clara',
          description: 'The Clara core command',
          latestVersion: '1.0.0',
          versions: ['1.0.0'],
          sourceCount: 1,
          priority: 100,
          trusted: true,
          signed: true,
          stale: false,
        },
      ],
      sources: [],
    }
    const registry = {
      catalog: async (force = false) => {
        calls.push(force)
        return catalog
      },
    } as unknown as RegistryService
    const server = await start(undefined, fakeControls(), undefined, undefined, registry)

    const listed = await fetchPanel(server, 'panel/api/v1/store')
    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({
      provider: 'clara',
      packages: [{ section: 'core', product: 'clara', latestVersion: '1.0.0' }],
    })

    const refreshed = await fetchPanel(server, 'panel/api/v1/store?refresh=true')
    expect(refreshed.status).toBe(200)

    expect(calls).toEqual([false, true])
  })

  it('rejects an invalid store refresh and non-read methods', async () => {
    const registry = {
      catalog: async () => ({
        provider: 'clara' as const,
        checkedAt: new Date(0).toISOString(),
        packages: [],
        sources: [],
      }),
    } as unknown as RegistryService
    const server = await start(undefined, fakeControls(), undefined, undefined, registry)

    const invalid = await fetchPanel(server, 'panel/api/v1/store?refresh=maybe')
    expect(invalid.status).toBe(400)

    const rejected = await fetchPanel(server, 'panel/api/v1/store', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-clara-panel': '1' },
      body: '{}',
    })
    expect(rejected.status).toBe(405)
  })

  it('passes the chosen registry source to an install offer', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls, undefined, fakeInstall())

    const created = await post(server, 'install', {
      kind: 'opencode',
      transport: 'local',
      registryId: 'dev',
    })
    expect(created.status).toBe(200)
    expect(controls.adapterOffers).toEqual([
      { kind: 'opencode', transport: 'local', registryId: 'dev' },
    ])
  })

  it('passes an SSH forward target to a forward install offer', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls, undefined, fakeInstall())

    const created = await post(server, 'install', {
      kind: 'opencode',
      method: 'ssh',
      transport: 'forward',
      forward: { alias: 'build-box', remotePort: 9123 },
    })
    expect(created.status).toBe(200)
    expect(controls.adapterOffers).toEqual([
      {
        kind: 'opencode',
        method: 'ssh',
        transport: 'forward',
        forward: { alias: 'build-box', remotePort: 9123 },
      },
    ])

    const invalid = await post(server, 'install', {
      kind: 'opencode',
      transport: 'forward',
      forward: { alias: 7 },
    })
    expect(invalid.status).toBe(400)
  })

  it('lists install targets discovered on the hub machine', async () => {
    const controls = fakeControls()
    const install = fakeInstall()
    const server = await start(undefined, controls, undefined, install)

    const listed = await get(server, 'panel/api/v1/install/targets')
    expect(listed.status).toBe(200)
    expect(await listed.json()).toEqual(install.installTargets)

    const head = await get(server, 'panel/api/v1/install/targets', { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')

    const rejected = await post(server, 'install/targets', {})
    expect(rejected.status).toBe(405)
    expect(rejected.headers.get('allow')).toBe('GET, HEAD')
  })

  it('starts adapter install jobs and returns them directly', async () => {
    const controls = fakeControls()
    const install = fakeInstall()
    const server = await start(undefined, controls, undefined, install)
    const code = pairingCode('opencode')

    const local = await post(server, 'install/jobs', {
      kind: 'opencode',
      method: 'local',
      pairingCode: code,
      opencodeUrl: 'http://127.0.0.1:4096/',
    })
    expect(local.status).toBe(200)
    expect(await local.json()).toMatchObject({
      id: 'job-1',
      kind: 'opencode',
      method: 'local',
      state: 'running',
    })
    expect(install.started.at(-1)).toEqual({
      kind: 'opencode',
      method: 'local',
      pairingCode: code,
      opencodeUrl: 'http://127.0.0.1:4096',
    })

    const ssh = await post(server, 'install/jobs', {
      kind: 'opencode',
      method: 'ssh',
      pairingCode: code,
      host: { alias: 'build-box' },
      registryId: ' dev ',
    })
    expect(ssh.status).toBe(200)
    expect(await ssh.json()).toMatchObject({ method: 'ssh', target: 'build-box' })
    expect(install.started.at(-1)).toEqual({
      kind: 'opencode',
      method: 'ssh',
      pairingCode: code,
      host: { alias: 'build-box' },
      registryId: 'dev',
    })

    const claudeCode = pairingCode('claude')
    const docker = await post(server, 'install/jobs', {
      kind: 'claude',
      method: 'docker',
      pairingCode: claudeCode,
      container: 'clara-adapter-claude',
      harnessPath: '/opt/claude',
    })
    expect(docker.status).toBe(200)
    expect(await docker.json()).toMatchObject({
      kind: 'claude',
      method: 'docker',
      target: 'clara-adapter-claude',
    })
    expect(install.started.at(-1)).toEqual({
      kind: 'claude',
      method: 'docker',
      pairingCode: claudeCode,
      container: 'clara-adapter-claude',
      harnessPath: '/opt/claude',
    })
  })

  it('rejects invalid adapter install job requests', async () => {
    const controls = fakeControls()
    const install = fakeInstall()
    const server = await start(undefined, controls, undefined, install)
    const code = pairingCode('opencode')

    const cases: Array<{ body: Record<string, unknown>; status: number; code: string }> = [
      {
        body: { kind: 'opencode', method: 'local', pairingCode: code, manifest: {} },
        status: 400,
        code: 'invalid_body',
      },
      {
        body: { kind: 'opencode', method: 'carrier-pigeon', pairingCode: code },
        status: 400,
        code: 'invalid_body',
      },
      {
        body: { kind: 'bad kind', method: 'local', pairingCode: code },
        status: 400,
        code: 'invalid_kind',
      },
      {
        body: { kind: 'opencode', method: 'local' },
        status: 400,
        code: 'invalid_pairing_code',
      },
      {
        body: { kind: 'opencode', method: 'local', pairingCode: 'not-a-code' },
        status: 400,
        code: 'invalid_pairing_code',
      },
      {
        body: {
          kind: 'opencode',
          method: 'local',
          pairingCode: pairingCode('opencode', Date.now() - 1_000),
        },
        status: 400,
        code: 'invalid_pairing_code',
      },
      {
        body: { kind: 'claude', method: 'local', pairingCode: code },
        status: 400,
        code: 'invalid_pairing_code',
      },
      {
        body: { kind: 'opencode', method: 'ssh', pairingCode: code },
        status: 400,
        code: 'invalid_ssh_target',
      },
      {
        body: { kind: 'opencode', method: 'ssh', pairingCode: code, host: { alias: 7 } },
        status: 400,
        code: 'invalid_body',
      },
      {
        body: {
          kind: 'opencode',
          method: 'ssh',
          pairingCode: code,
          host: { hostname: 'build.example', port: 0 },
        },
        status: 400,
        code: 'invalid_ssh_target',
      },
      {
        body: {
          kind: 'opencode',
          method: 'ssh',
          pairingCode: code,
          host: { alias: 'build-box' },
          container: 'box',
        },
        status: 400,
        code: 'invalid_body',
      },
      {
        body: { kind: 'opencode', method: 'docker', pairingCode: code },
        status: 400,
        code: 'invalid_container',
      },
      {
        body: {
          kind: 'opencode',
          method: 'docker',
          pairingCode: code,
          container: '--help',
        },
        status: 400,
        code: 'invalid_container',
      },
      {
        body: {
          kind: 'opencode',
          method: 'docker',
          pairingCode: code,
          container: 'box',
          host: { alias: 'build-box' },
        },
        status: 400,
        code: 'invalid_body',
      },
      {
        body: {
          kind: 'opencode',
          method: 'local',
          pairingCode: code,
          host: { alias: 'build-box' },
        },
        status: 400,
        code: 'invalid_body',
      },
      {
        body: {
          kind: 'opencode',
          method: 'local',
          pairingCode: code,
          container: 'box',
        },
        status: 400,
        code: 'invalid_body',
      },
      {
        body: {
          kind: 'opencode',
          method: 'local',
          pairingCode: code,
          opencodeUrl: 'file:///tmp/opencode',
        },
        status: 400,
        code: 'invalid_opencode_url',
      },
      {
        body: {
          kind: 'pi',
          method: 'local',
          pairingCode: pairingCode('pi'),
          harnessPath: '/tmp/pi\nrm -rf /',
        },
        status: 400,
        code: 'invalid_harness_path',
      },
      {
        body: { kind: 'opencode', method: 'local', pairingCode: code, registryId: 7 },
        status: 400,
        code: 'invalid_body',
      },
    ]

    for (const testCase of cases) {
      const response = await post(server, 'install/jobs', testCase.body)
      expect(response.status).toBe(testCase.status)
      expect(await response.json()).toMatchObject({ error: { code: testCase.code } })
    }
    expect(install.started).toHaveLength(0)
    expect(controls.cancelledHarnessPairings).toHaveLength(0)
  })

  it('requires the panel mutation header for adapter install jobs', async () => {
    const controls = fakeControls()
    const install = fakeInstall()
    const server = await start(undefined, controls, undefined, install)
    const code = pairingCode('opencode')

    const unheadered = await fetchPanel(server, 'panel/api/v1/install/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'opencode', method: 'local', pairingCode: code }),
    })
    expect(unheadered.status).toBe(403)
    expect(await unheadered.json()).toMatchObject({ error: { code: 'missing_panel_header' } })

    const started = await post(server, 'install/jobs', {
      kind: 'opencode',
      method: 'local',
      pairingCode: code,
    })
    const job = (await started.json()) as AdapterInstallJob
    const cancelled = await fetchPanel(server, `panel/api/v1/install/jobs/${job.id}`, {
      method: 'DELETE',
    })
    expect(cancelled.status).toBe(403)
    expect(install.started).toHaveLength(1)
    expect(install.cancelledJobs).toHaveLength(0)
  })

  it('reads and cancels adapter install jobs', async () => {
    const controls = fakeControls()
    const install = fakeInstall()
    const server = await start(undefined, controls, undefined, install)

    const started = await post(server, 'install/jobs', {
      kind: 'opencode',
      method: 'local',
      pairingCode: pairingCode(),
    })
    const job = (await started.json()) as AdapterInstallJob

    const read = await get(server, `panel/api/v1/install/jobs/${job.id}`)
    expect(read.status).toBe(200)
    expect(await read.json()).toEqual(job)

    const missing = await get(server, 'panel/api/v1/install/jobs/missing')
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({ error: { code: 'not_found' } })

    const cancelled = await fetchPanel(server, `panel/api/v1/install/jobs/${job.id}`, {
      method: 'DELETE',
      headers: { 'x-clara-panel': '1' },
    })
    expect(cancelled.status).toBe(200)
    expect(await cancelled.json()).toEqual({ ok: true })
    expect(install.cancelledJobs).toEqual([job.id])

    const again = await fetchPanel(server, `panel/api/v1/install/jobs/${job.id}`, {
      method: 'DELETE',
      headers: { 'x-clara-panel': '1' },
    })
    expect(again.status).toBe(404)
    expect(await again.json()).toMatchObject({ error: { code: 'not_found' } })

    const unknown = await fetchPanel(server, 'panel/api/v1/install/jobs/missing', {
      method: 'DELETE',
      headers: { 'x-clara-panel': '1' },
    })
    expect(unknown.status).toBe(404)

    const listed = await get(server, 'panel/api/v1/install/jobs')
    expect(listed.status).toBe(405)
    expect(listed.headers.get('allow')).toBe('POST')
  })

  it('cancels the pairing code when an install job fails to start', async () => {
    const controls = fakeControls()
    const install = fakeInstall()
    install.startError = new InstallRequestError(
      400,
      'invalid_ssh_target',
      'Enter a valid SSH hostname or IP'
    )
    const server = await start(undefined, controls, undefined, install)

    const response = await post(server, 'install/jobs', {
      kind: 'opencode',
      method: 'ssh',
      pairingCode: pairingCode('opencode'),
      host: { alias: 'build-box' },
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: { code: 'invalid_ssh_target', message: 'Enter a valid SSH hostname or IP' },
    })
    expect(controls.cancelledHarnessPairings).toEqual(['enroll-1'])
  })

  it('routes browser pairing through the panel control service', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const created = await post(server, 'devices/pairings', { localOnly: true })
    expect(created.status).toBe(200)
    expect(await created.json()).toMatchObject({
      pairing: { id: 'enroll', code: 'clara1_test', transport: 'local' },
    })
    expect(controls.devicePairings).toEqual([{ localOnly: true }])

    const cancelled = await fetch(`${server.url}panel/api/v1/devices/pairings/enroll`, {
      method: 'DELETE',
      headers: {
        'x-clara-panel': '1',
        cookie: cookies.get(server) ?? '',
      },
    })
    expect(cancelled.status).toBe(200)
    expect(await cancelled.json()).toEqual({ ok: true })
    expect(controls.cancelledDevicePairings).toEqual(['enroll'])
  })

  it('serves the read-only status snapshot', async () => {
    const server = await start()
    const response = await get(server, 'panel/api/v1/status')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('access-control-allow-origin')).toBeNull()
    const body = (await response.json()) as PanelSnapshot
    expect(body.apiVersion).toBe(PANEL_API_VERSION)
    expect(body.agent.version).toBe('0.1.0')
  })

  it('reads threads through the panel thread endpoint', async () => {
    const calls: PanelThreadsQuery[] = []
    const response: PanelThreadsResponse = {
      generatedAt: new Date(0).toISOString(),
      threads: [
        {
          id: 'ses-1',
          harnessID: 'harness-a',
          harnessLabel: 'Test OpenCode',
          harnessKind: 'opencode',
          title: 'Fix parser',
          state: 'running',
          directory: '/repo/demo',
          archived: false,
          snoozed: false,
          automation: false,
          createdAt: new Date(0).toISOString(),
          updatedAt: new Date(1_000).toISOString(),
        },
      ],
      harnesses: [
        {
          harnessID: 'harness-a',
          label: 'Test OpenCode',
          kind: 'opencode',
          online: true,
          ok: true,
          threadCount: 1,
          runningCount: 1,
        },
      ],
      truncated: false,
    }
    const server = await start(undefined, undefined, {
      snapshot: async () => snapshot(),
      threads: async (query) => {
        calls.push(query)
        return response
      },
    })

    const result = await get(
      server,
      'panel/api/v1/threads?harnessID=harness-a&running=true&archived=true&limit=50&q=parser'
    )
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual(response)
    expect(calls).toEqual([
      {
        harnessID: 'harness-a',
        runningOnly: true,
        includeArchived: true,
        search: 'parser',
        limit: 50,
      },
    ])

    const invalid = await get(server, 'panel/api/v1/threads?running=maybe')
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_query' } })
  })

  it('reads threads from a source whose methods live on its prototype', async () => {
    // A real PanelDataSource (PanelRuntime) keeps its state on the instance,
    // so its methods only work when the server calls them with a receiver.
    class PrototypeSource implements PanelDataSource {
      readonly calls: PanelThreadsQuery[] = []
      readonly response: PanelThreadsResponse = {
        generatedAt: new Date(0).toISOString(),
        threads: [],
        harnesses: [],
        truncated: false,
      }

      async snapshot(): Promise<PanelSnapshot> {
        return snapshot()
      }

      async threads(query: PanelThreadsQuery): Promise<PanelThreadsResponse> {
        this.calls.push(query)
        return this.response
      }
    }

    const source = new PrototypeSource()
    const server = await start(undefined, undefined, source)

    const status = await get(server, 'panel/api/v1/status')
    expect(status.status).toBe(200)

    const result = await get(server, 'panel/api/v1/threads?running=true')
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual(source.response)
    expect(source.calls).toEqual([{ runningOnly: true }])
  })

  it('reports thread monitoring as unavailable when the source has no monitor', async () => {
    const server = await start()
    const result = await get(server, 'panel/api/v1/threads')
    expect(result.status).toBe(503)
    expect(await result.json()).toMatchObject({ error: { code: 'threads_unavailable' } })
  })

  it('allows HEAD and rejects every mutating method', async () => {
    const server = await start()
    const head = await get(server, 'panel/api/v1/status', { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')

    const post = await get(server, 'panel/api/v1/status', { method: 'POST' })
    expect(post.status).toBe(405)
    expect(post.headers.get('allow')).toBe('GET, HEAD')
  })

  it('rejects a forged Host, origin, or cross-site fetch metadata', async () => {
    const server = await start()

    const forgedHost = await rawRequest(server.port, '/panel/api/v1/status', {
      host: 'evil.example:8790',
    })
    expect(forgedHost.status).toBe(403)

    const forgedOrigin = await rawRequest(server.port, '/panel/api/v1/status', {
      origin: 'https://evil.example',
    })
    expect(forgedOrigin.status).toBe(403)

    const crossSite = await rawRequest(server.port, '/panel/api/v1/status', {
      'sec-fetch-site': 'cross-site',
    })
    expect(crossSite.status).toBe(403)
  })

  it('serves the built panel with strict headers and hashed assets', async () => {
    const dir = tempDir()
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Clara agent</title>')
    writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log("panel")')
    writeFileSync(join(dir, 'favicon.svg'), '<svg></svg>')
    const server = await start(dir)

    const page = await fetch(server.url)
    expect(page.status).toBe(200)
    expect(page.headers.get('content-type')).toContain('text/html')
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(page.headers.get('x-frame-options')).toBe('DENY')
    expect(await page.text()).toContain('Clara agent')

    const asset = await fetch(`${server.url}assets/app-abc123.js`)
    expect(asset.status).toBe(200)
    expect(asset.headers.get('cache-control')).toContain('immutable')

    const icon = await fetch(`${server.url}favicon.svg`)
    expect(icon.status).toBe(200)
  })

  it('does not serve files outside the asset directory', async () => {
    const dir = tempDir()
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<!doctype html>')
    writeFileSync(join(dir, 'secret.ts'), 'do not serve')
    const server = await start(dir)

    const traversal = await rawRequest(server.port, '/assets/%2e%2e/secret.ts')
    expect(traversal.status).toBe(404)
    const unknown = await rawRequest(server.port, '/secret.ts')
    expect(unknown.status).toBe(404)
  })

  it('explains how to build the panel when assets are missing', async () => {
    const server = await start()
    const response = await fetch(server.url)
    expect(response.status).toBe(503)
    expect(await response.text()).toContain('pnpm build')
  })

  it('returns JSON for unknown API paths', async () => {
    const server = await start()
    const response = await get(server, 'panel/api/v1/unknown')
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('application/json')
  })

  it('rejects mutations without the panel header', async () => {
    const server = await start(undefined, fakeControls())
    const response = await fetchPanel(server, 'panel/api/v1/features', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ feature: 'relay', enabled: false }),
    })
    expect(response.status).toBe(403)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('missing_panel_header')
  })

  it('rejects mutations with the wrong content type', async () => {
    const server = await start(undefined, fakeControls())
    const response = await post(
      server,
      'features',
      { feature: 'relay', enabled: false },
      { 'content-type': 'text/plain' }
    )
    expect(response.status).toBe(415)
  })

  it('revokes a paired device without a JSON body', async () => {
    const revoked: string[] = []
    const controls = {
      ...fakeControls(),
      revokeDevice: (id: string) => {
        revoked.push(id)
        return { id }
      },
    }
    const server = await start(undefined, controls)

    const response = await get(server, 'panel/api/v1/devices/device-0000000000001', {
      method: 'DELETE',
      headers: { 'x-clara-panel': '1' },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: 'device-0000000000001' })
    expect(revoked).toEqual(['device-0000000000001'])

    const forbidden = await get(server, 'panel/api/v1/devices/device-0000000000001', {
      method: 'DELETE',
    })
    expect(forbidden.status).toBe(403)
    expect(revoked).toEqual(['device-0000000000001'])
  })

  it('sets and clears a paired device alias', async () => {
    const calls: Array<{ id: string; alias: string | null }> = []
    const controls = {
      ...fakeControls(),
      setDeviceAlias: (id: string, alias: string | null) => {
        calls.push({ id, alias })
        return { id, alias }
      },
    }
    const server = await start(undefined, controls)
    const path = 'panel/api/v1/devices/device-0000000000001'

    const renamed = await get(server, path, {
      method: 'PATCH',
      headers: { 'x-clara-panel': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ alias: 'Desk MacBook' }),
    })
    expect(renamed.status).toBe(200)
    expect(await renamed.json()).toEqual({
      id: 'device-0000000000001',
      alias: 'Desk MacBook',
    })

    const cleared = await get(server, path, {
      method: 'PATCH',
      headers: { 'x-clara-panel': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ alias: null }),
    })
    expect(cleared.status).toBe(200)
    expect(await cleared.json()).toEqual({ id: 'device-0000000000001', alias: null })
    expect(calls).toEqual([
      { id: 'device-0000000000001', alias: 'Desk MacBook' },
      { id: 'device-0000000000001', alias: null },
    ])
  })

  it('validates paired device alias mutations', async () => {
    const calls: Array<{ id: string; alias: string | null }> = []
    const controls = {
      ...fakeControls(),
      setDeviceAlias: (id: string, alias: string | null) => {
        calls.push({ id, alias })
        return undefined
      },
    }
    const server = await start(undefined, controls)
    const path = 'panel/api/v1/devices/device-0000000000001'
    const patch = (body: unknown, headers: Record<string, string>) =>
      get(server, path, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(body),
      })

    const missingHeader = await patch({ alias: 'Desk' }, { 'content-type': 'application/json' })
    expect(missingHeader.status).toBe(403)

    const wrongType = await patch(
      { alias: 'Desk' },
      {
        'x-clara-panel': '1',
        'content-type': 'text/plain',
      }
    )
    expect(wrongType.status).toBe(415)

    const unknownField = await patch(
      { alias: 'Desk', label: 'Other' },
      { 'x-clara-panel': '1', 'content-type': 'application/json' }
    )
    expect(unknownField.status).toBe(400)

    const missingAlias = await patch(
      {},
      { 'x-clara-panel': '1', 'content-type': 'application/json' }
    )
    expect(missingAlias.status).toBe(400)

    const invalidType = await patch(
      { alias: 42 },
      { 'x-clara-panel': '1', 'content-type': 'application/json' }
    )
    expect(invalidType.status).toBe(400)

    const tooLong = await patch(
      { alias: 'x'.repeat(MAX_DEVICE_ALIAS_LENGTH + 1) },
      { 'x-clara-panel': '1', 'content-type': 'application/json' }
    )
    expect(tooLong.status).toBe(400)
    expect(calls).toEqual([])

    const unknownDevice = await patch(
      { alias: 'Desk' },
      { 'x-clara-panel': '1', 'content-type': 'application/json' }
    )
    expect(unknownDevice.status).toBe(404)
    expect(calls).toEqual([{ id: 'device-0000000000001', alias: 'Desk' }])

    const wrongMethod = await get(server, path, {
      method: 'POST',
      headers: { 'x-clara-panel': '1' },
    })
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers.get('allow')).toBe('PATCH, DELETE')
  })

  it('purges a revoked device record', async () => {
    const purged: string[] = []
    const controls = {
      ...fakeControls(),
      purgeDevice: (id: string) => {
        purged.push(id)
        return { id }
      },
    }
    const server = await start(undefined, controls)

    const response = await fetchPanel(server, 'panel/api/v1/devices/device-0000000000001/purge', {
      method: 'POST',
      headers: { 'x-clara-panel': '1' },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: 'device-0000000000001' })
    expect(purged).toEqual(['device-0000000000001'])

    const forbidden = await fetchPanel(server, 'panel/api/v1/devices/device-0000000000001/purge', {
      method: 'POST',
    })
    expect(forbidden.status).toBe(403)
    expect(purged).toEqual(['device-0000000000001'])
  })

  it('rejects purging an active device', async () => {
    const controls = {
      ...fakeControls(),
      purgeDevice: () => {
        throw new PanelControlError(409, 'device_active', 'Revoke this device before deleting it')
      },
    }
    const server = await start(undefined, controls)

    const response = await fetchPanel(server, 'panel/api/v1/devices/device-0000000000001/purge', {
      method: 'POST',
      headers: { 'x-clara-panel': '1' },
    })
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: { code: 'device_active', message: 'Revoke this device before deleting it' },
    })
  })

  it('rejects an oversized mutation body', async () => {
    const server = await start(undefined, fakeControls())
    const response = await post(server, 'features', {
      feature: 'relay',
      enabled: false,
      padding: 'x'.repeat(9_000),
    })
    expect(response.status).toBe(413)
  })

  it('rejects unknown features and fields', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const unknownFeature = await post(server, 'features', { feature: 'admin', enabled: true })
    expect(unknownFeature.status).toBe(400)

    const unknownField = await post(server, 'features', {
      feature: 'relay',
      enabled: false,
      extra: true,
    })
    expect(unknownField.status).toBe(400)

    const wrongType = await post(server, 'agent', { stopped: 'yes' })
    expect(wrongType.status).toBe(400)
    expect(controls.features).toEqual([])
  })

  it('rejects feature changes while the agent is stopped', async () => {
    const controls = fakeControls({ stopped: true })
    const server = await start(undefined, controls)
    const response = await post(server, 'features', { feature: 'relay', enabled: true })
    expect(response.status).toBe(409)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('agent_stopped')
    expect(controls.features).toEqual([])
  })

  it('applies a feature change and returns the updated controls', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)
    const response = await post(server, 'features', { feature: 'relay', enabled: false })
    expect(response.status).toBe(200)
    const body = (await response.json()) as PanelMutationResponse
    expect(controls.features).toEqual([{ feature: 'relay', enabled: false }])
    expect(body.controls.features.find((entry) => entry.name === 'relay')).toMatchObject({
      desired: false,
      effective: false,
    })
  })

  it('stops and starts the agent through the mutation route', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const stopped = await post(server, 'agent', { stopped: true })
    expect(stopped.status).toBe(200)
    expect(((await stopped.json()) as PanelMutationResponse).controls.stopped).toBe(true)

    const started = await post(server, 'agent', { stopped: false })
    expect(started.status).toBe(200)
    expect(controls.stops).toEqual([true, false])
  })

  it('toggles traffic monitoring even while the agent is stopped', async () => {
    const controls = fakeControls({ stopped: true })
    const server = await start(undefined, controls)

    const off = await post(server, 'monitoring', { enabled: false })
    expect(off.status).toBe(200)
    expect(((await off.json()) as PanelMutationResponse).controls.monitoring).toEqual({
      enabled: false,
    })

    const on = await post(server, 'monitoring', { enabled: true })
    expect(on.status).toBe(200)
    expect(controls.monitorings).toEqual([false, true])
  })

  it('updates the global sync gate and interval even while the agent is stopped', async () => {
    const controls = fakeControls({ stopped: true })
    const server = await start(undefined, controls)

    const response = await post(server, 'sync', { enabled: false, intervalMs: 5_000 })
    expect(response.status).toBe(200)
    expect(((await response.json()) as PanelMutationResponse).controls.sync).toEqual({
      enabled: false,
      intervalMs: 5_000,
    })
    expect(controls.syncs).toEqual([{ enabled: false, intervalMs: 5_000 }])
  })

  it('rejects invalid sync settings', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    expect((await post(server, 'sync', { enabled: false, intervalMs: 1_000 })).status).toBe(400)
    expect((await post(server, 'sync', { enabled: false, intervalMs: 16 * 60_000 })).status).toBe(
      400
    )
    expect((await post(server, 'sync', { enabled: 'no', intervalMs: 5_000 })).status).toBe(400)
    expect(
      (await post(server, 'sync', { enabled: false, intervalMs: 5_000, extra: true })).status
    ).toBe(400)
    expect(controls.syncs).toEqual([])
  })

  it('rejects a monitoring body with an unknown or mistyped field', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const unknown = await post(server, 'monitoring', { enabled: true, extra: true })
    expect(unknown.status).toBe(400)

    const wrongType = await post(server, 'monitoring', { enabled: 'yes' })
    expect(wrongType.status).toBe(400)
    expect(controls.monitorings).toEqual([])
  })

  it('toggles retained history and rejects malformed requests', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const response = await post(server, 'history', { enabled: true })
    expect(response.status).toBe(200)
    expect(((await response.json()) as PanelMutationResponse).controls.history).toMatchObject({
      enabled: true,
      archiveSealDays: 30,
      retentionDays: 0,
    })
    expect(controls.histories).toEqual([true])

    const policy = await post(server, 'history', {
      archiveSealDays: 14,
      retentionDays: 30,
    })
    expect(policy.status).toBe(200)
    expect(((await policy.json()) as PanelMutationResponse).controls.history).toMatchObject({
      archiveSealDays: 14,
      retentionDays: 30,
    })
    expect(controls.histories).toEqual([true, { archiveSealDays: 14, retentionDays: 30 }])

    expect((await post(server, 'history', { enabled: 'yes' })).status).toBe(400)
    expect((await post(server, 'history', { archiveSealDays: -1 })).status).toBe(400)
    expect((await post(server, 'history', { retentionDays: 1.5 })).status).toBe(400)
    expect((await post(server, 'history', {})).status).toBe(400)
    expect((await post(server, 'history', { enabled: true, extra: true })).status).toBe(400)
    expect(controls.histories).toHaveLength(2)
  })

  it('clears all or one thread of retained history through the panel', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const all = await post(server, 'history/clear', {})
    expect(all.status).toBe(200)
    expect(await all.json()).toMatchObject({ cleared: 2 })
    expect(controls.historyClears).toEqual([undefined])

    const one = await post(server, 'history/clear', { threadID: 'thread-1' })
    expect(one.status).toBe(200)
    expect(await one.json()).toMatchObject({ cleared: 1 })
    expect(controls.historyClears).toEqual([undefined, 'thread-1'])

    expect((await post(server, 'history/clear', { threadID: '' })).status).toBe(400)
    expect((await post(server, 'history/clear', { threadID: 1 })).status).toBe(400)
    expect((await post(server, 'history/clear', { extra: true })).status).toBe(400)
    expect(controls.historyClears).toEqual([undefined, 'thread-1'])
  })

  it('toggles orchestration and rejects malformed requests', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const response = await post(server, 'orchestration', { enabled: true })
    expect(response.status).toBe(200)
    expect(((await response.json()) as PanelMutationResponse).controls.orchestration).toMatchObject(
      { desired: true, effective: true }
    )
    expect(controls.orchestration).toEqual([true])

    expect((await post(server, 'orchestration', { enabled: 'yes' })).status).toBe(400)
    expect((await post(server, 'orchestration', { enabled: true, extra: true })).status).toBe(400)
    expect(controls.orchestration).toEqual([true])
  })

  it('updates the file-backed config values', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const web = await post(server, 'config', { pairingBaseUrl: 'https://clara.example' })
    expect(web.status).toBe(200)
    expect(((await web.json()) as PanelConfigMutationResponse).config.pairingBaseUrl).toEqual({
      value: 'https://clara.example',
      source: 'file',
    })

    const vapid = await post(server, 'config', { vapidSubject: 'mailto:ops@example.com' })
    expect(vapid.status).toBe(200)
    expect(((await vapid.json()) as PanelConfigMutationResponse).config.vapidSubject).toEqual({
      value: 'mailto:ops@example.com',
      source: 'file',
    })

    const local = await post(server, 'config', {
      localAccess: 'custom',
      localBindHost: '192.168.1.20',
    })
    expect(local.status).toBe(200)
    expect(controls.configs).toEqual([
      { pairingBaseUrl: 'https://clara.example' },
      { vapidSubject: 'mailto:ops@example.com' },
      { localAccess: 'custom', localBindHost: '192.168.1.20' },
    ])
  })

  it('clears file-backed config values with null', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const response = await post(server, 'config', { pairingBaseUrl: null, vapidSubject: null })
    expect(response.status).toBe(200)
    const body = (await response.json()) as PanelConfigMutationResponse
    expect(body.config.pairingBaseUrl).toEqual({
      value: 'http://127.0.0.1:8080',
      source: 'default',
    })
    expect(body.config.vapidSubject).toEqual({
      value: 'https://clara.local',
      source: 'default',
    })
  })

  it('rejects malformed config mutations', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    expect((await post(server, 'config', {})).status).toBe(400)
    expect((await post(server, 'config', { pairingBaseUrl: 1 })).status).toBe(400)
    expect((await post(server, 'config', { vapidSubject: 1 })).status).toBe(400)
    expect((await post(server, 'config', { localAccess: 'carrier-pigeon' })).status).toBe(400)
    expect((await post(server, 'config', { localBindHost: 1 })).status).toBe(400)
    expect((await post(server, 'config', { extra: true })).status).toBe(400)
    expect(
      (await post(server, 'config', { adapterRegistryUrl: 'https://old.example/adapters' })).status
    ).toBe(400)
    expect(controls.configs).toEqual([])
  })

  it('reloads and resets push subscription storage', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const reload = await post(server, 'push', { action: 'reload' })
    expect(reload.status).toBe(200)
    expect(await reload.json()).toEqual({
      storage: { available: true, subscriptions: 0 },
    })

    const reset = await post(server, 'push', { action: 'reset' })
    expect(reset.status).toBe(200)
    expect(await reset.json()).toEqual({
      storage: { available: true, subscriptions: 0 },
    })

    expect((await post(server, 'push', { action: 'nope' })).status).toBe(400)
    expect((await post(server, 'push', { action: 'reset', extra: true })).status).toBe(400)
    expect(controls.pushStorage).toEqual(['reload', 'reset'])
  })

  it('maps an environment override to a conflict', async () => {
    const controls = fakeControls()
    controls.updateConfig = async () => {
      throw Object.assign(new Error('locked'), { status: 409, code: 'env_override' })
    }
    const server = await start(undefined, controls)

    const response = await post(server, 'config', { pairingBaseUrl: 'https://clara.example' })
    expect(response.status).toBe(409)
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe('env_override')
  })

  it('saves, regenerates, and clears the relay through dedicated routes', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    const saved = await post(server, 'relay', {
      url: 'https://relay.example',
      agentToken: 'agent-token',
    })
    expect(saved.status).toBe(200)
    expect(controls.relayUpdates).toEqual([
      {
        url: 'https://relay.example',
        agentToken: 'agent-token',
      },
    ])

    const room = await post(server, 'relay/room', {})
    expect(room.status).toBe(200)
    expect(controls.roomRegenerations).toBe(1)

    const cleared = await fetch(`${server.url}panel/api/v1/relay`, {
      method: 'DELETE',
      headers: {
        'x-clara-panel': '1',
        ...(cookies.get(server) ? { cookie: cookies.get(server) as string } : {}),
      },
    })
    expect(cleared.status).toBe(200)
    expect(controls.clears).toBe(1)
  })

  it('rejects a room value and malformed relay mutations', async () => {
    const controls = fakeControls()
    const server = await start(undefined, controls)

    expect(
      (await post(server, 'relay', { url: 'wss://relay.example', room: 'simple-name' })).status
    ).toBe(400)
    expect((await post(server, 'relay', { agentToken: '' })).status).toBe(400)
    expect((await post(server, 'relay', { agentToken: 1 })).status).toBe(400)
    expect((await post(server, 'relay', {})).status).toBe(400)
    expect((await post(server, 'relay', { room: 'simple-name' })).status).toBe(400)
    expect(controls.relayUpdates).toEqual([])
  })

  it('maps relay environment overrides to a conflict', async () => {
    const controls = fakeControls()
    controls.updateRelay = async () => {
      throw new PanelControlError(409, 'env_override', 'locked')
    }
    const server = await start(undefined, controls)

    const response = await post(server, 'relay', { url: 'wss://panel.example' })
    expect(response.status).toBe(409)
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe('env_override')
  })
})

describe('panel case settings', () => {
  it('reads and updates Case settings through the optional control', async () => {
    const cases = fakeCases({ enabled: true })
    const server = await start(undefined, undefined, undefined, undefined, undefined, cases)

    const read = await get(server, 'panel/api/v1/cases')
    expect(read.status).toBe(200)
    expect(await read.json()).toEqual({ cases: cases.state })

    const updated = await post(server, 'cases', {
      enabled: true,
      target: 'fixed',
      adapterId: 'adapter-1',
      provider: 'opencode',
      model: 'gpt-5',
      userTurnThreshold: 4,
      assistantMessageInterval: 12,
      minSummaryIntervalMs: 60_000,
    })
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({
      cases: {
        target: 'fixed',
        adapterId: 'adapter-1',
        provider: 'opencode',
        model: 'gpt-5',
        userTurnThreshold: 4,
        assistantMessageInterval: 12,
        minSummaryIntervalMs: 60_000,
      },
    })
    expect(cases.updates.at(-1)).toMatchObject({
      target: 'fixed',
      adapterId: 'adapter-1',
      provider: 'opencode',
      model: 'gpt-5',
    })
  })

  it('clears the fixed fields when the target follows the thread', async () => {
    const cases = fakeCases({
      enabled: true,
      target: 'fixed',
      adapterId: 'adapter-1',
      provider: 'opencode',
      model: 'gpt-5',
    })
    const server = await start(undefined, undefined, undefined, undefined, undefined, cases)

    const response = await post(server, 'cases', { target: 'thread' })
    expect(response.status).toBe(200)
    expect(cases.updates.at(-1)).toMatchObject({
      target: 'thread',
      adapterId: '',
      provider: '',
      model: '',
    })
  })

  it('rejects a fixed target without an adapter, provider, and model', async () => {
    const cases = fakeCases()
    const server = await start(undefined, undefined, undefined, undefined, undefined, cases)

    for (const body of [
      { target: 'fixed' },
      { target: 'fixed', adapterId: 'adapter-1' },
      { target: 'fixed', adapterId: 'adapter-1', provider: 'opencode' },
    ]) {
      expect((await post(server, 'cases', body)).status).toBe(400)
    }
    expect(cases.updates).toEqual([])
  })

  it('rejects non-positive thresholds, unknown fields, and an empty edit', async () => {
    const cases = fakeCases()
    const server = await start(undefined, undefined, undefined, undefined, undefined, cases)

    expect((await post(server, 'cases', { userTurnThreshold: 0 })).status).toBe(400)
    expect((await post(server, 'cases', { userTurnThreshold: -1 })).status).toBe(400)
    expect((await post(server, 'cases', { assistantMessageInterval: 0 })).status).toBe(400)
    expect((await post(server, 'cases', { minSummaryIntervalMs: 1.5 })).status).toBe(400)
    expect((await post(server, 'cases', { target: 'thread', extra: true })).status).toBe(400)
    expect((await post(server, 'cases', { target: 'neither' })).status).toBe(400)
    expect((await post(server, 'cases', {})).status).toBe(400)
    expect(cases.updates).toEqual([])
  })

  it('serves the adapter catalog on demand', async () => {
    const cases = fakeCases()
    const server = await start(undefined, undefined, undefined, undefined, undefined, cases)

    const response = await get(server, 'panel/api/v1/cases/catalog?adapterId=adapter-1')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      adapterId: 'adapter-1',
      providers: [{ id: 'opencode', models: [{ id: 'gpt-5' }] }],
    })
    expect(cases.catalogs).toEqual(['adapter-1'])

    expect((await get(server, 'panel/api/v1/cases/catalog')).status).toBe(400)
    expect((await post(server, 'cases/catalog', {})).status).toBe(405)
  })

  it('reports Case management as unavailable without the optional control', async () => {
    const server = await start()

    expect((await get(server, 'panel/api/v1/cases')).status).toBe(503)
    expect((await post(server, 'cases', { enabled: true })).status).toBe(503)
    expect((await get(server, 'panel/api/v1/cases/catalog?adapterId=adapter-1')).status).toBe(503)
  })
})

describe('panel routing settings', () => {
  it('reads the routing scopes and updates the workspace default', async () => {
    const routing = fakeRouting()
    const server = await start(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      routing
    )

    const read = await get(server, 'panel/api/v1/routing')
    expect(read.status).toBe(200)
    expect(await read.json()).toEqual(routing.state)

    const updated = await put(server, 'routing', {
      workspace: '/tmp/workspace',
      scopeType: 'workspace',
      adapter: 'opencode',
      provider: 'opencode',
      model: 'gpt-5',
    })
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({
      workspace: '/tmp/workspace',
      scopes: expect.arrayContaining([
        expect.objectContaining({
          scopeType: 'workspace',
          scopeId: '/tmp/workspace',
          adapter: 'opencode',
          provider: 'opencode',
          model: 'gpt-5',
        }),
      ]),
    })
    expect(routing.updates.at(-1)).toMatchObject({
      workspace: '/tmp/workspace',
      scopeType: 'workspace',
      adapter: 'opencode',
      provider: 'opencode',
      model: 'gpt-5',
    })
  })

  it('clears a workspace default and a named scope with empty selections', async () => {
    const routing = fakeRouting()
    const server = await start(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      routing
    )

    const workspace = await put(server, 'routing', {
      scopeType: 'workspace',
      adapter: '',
      provider: '',
      model: '',
    })
    expect(workspace.status).toBe(200)
    expect(
      routing.state.scopes.some(
        (scope) =>
          scope.scopeType === 'workspace' && (scope.adapter || scope.provider || scope.model)
      )
    ).toBe(false)
    expect(routing.updates.at(-1)).toMatchObject({
      scopeType: 'workspace',
      adapter: '',
      provider: '',
      model: '',
    })

    const step = await put(server, 'routing', { scopeType: 'step', scopeId: 'plan' })
    expect(step.status).toBe(200)
    expect(
      routing.state.scopes.some((scope) => scope.scopeType === 'step' && scope.scopeId === 'plan')
    ).toBe(false)
    expect(routing.updates.at(-1)).toEqual({ scopeType: 'step', scopeId: 'plan' })
  })

  it('rejects an invalid scope type, a missing scope id, unknown fields, and an empty edit', async () => {
    const routing = fakeRouting()
    const server = await start(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      routing
    )

    for (const body of [
      {},
      { scopeType: 'neither' },
      { scopeType: 'step' },
      { scopeType: 'workspace', extra: true },
      { scopeType: 'workspace', adapter: 1 },
    ]) {
      expect((await put(server, 'routing', body)).status).toBe(400)
    }
    expect(routing.updates).toEqual([])
  })

  it('serves the harness kind catalog on demand', async () => {
    const routing = fakeRouting()
    const server = await start(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      routing
    )

    const response = await get(server, 'panel/api/v1/routing/catalog?adapterId=opencode')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      kind: 'opencode',
      providers: [{ id: 'opencode', models: [{ id: 'gpt-5' }] }],
    })
    expect(routing.catalogs).toEqual(['opencode'])

    expect((await get(server, 'panel/api/v1/routing/catalog')).status).toBe(400)
    expect((await put(server, 'routing/catalog', {})).status).toBe(405)
  })

  it('reports routing as unavailable without the optional control', async () => {
    const server = await start()

    expect((await get(server, 'panel/api/v1/routing')).status).toBe(503)
    expect((await put(server, 'routing', { scopeType: 'workspace' })).status).toBe(503)
    expect((await get(server, 'panel/api/v1/routing/catalog?adapterId=opencode')).status).toBe(503)
  })

  it('maps an unreachable engine to 503', async () => {
    const routing = fakeRouting()
    routing.read = async () => {
      throw new PanelControlError(503, 'routing_unavailable', 'orchestration is stopped')
    }
    routing.update = async () => {
      throw new PanelControlError(503, 'routing_unavailable', 'orchestration is stopped')
    }
    const server = await start(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      routing
    )

    const read = await get(server, 'panel/api/v1/routing')
    expect(read.status).toBe(503)
    expect(((await read.json()) as { error: { code: string } }).error.code).toBe(
      'routing_unavailable'
    )
    expect((await put(server, 'routing', { scopeType: 'workspace' })).status).toBe(503)
  })
})

function rawRequest(
  port: number,
  path: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: string }> {
  return new Promise((resolvePromise, reject) => {
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers: { host: `127.0.0.1:${port}`, ...headers },
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          resolvePromise({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      }
    )
    request.on('error', reject)
    request.end()
  })
}

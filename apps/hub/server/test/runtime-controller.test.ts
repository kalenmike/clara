import { createServer, type Server } from 'node:http'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentInfo } from '@clara/shared-types'
import { generateKey, generateSecretKey, loadSecretKey } from '@clara/crypto'
import { decodeHarnessPairingCode, decodePairingCode } from '@clara/shared-types'
import type { ServerConfig } from '../src/config.ts'
import { HarnessEventHub } from '../src/harness/events.ts'
import { HarnessManager } from '../src/harness/manager.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import { HarnessStore } from '../src/harness/store.ts'
import { HistoryMetadataStore } from '../src/history/store.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import type { PushService } from '../src/push/service.ts'
import type { InstallService } from '../src/panel/install-service.ts'
import { AgentStoppedError, RuntimeController } from '../src/runtime/controller.ts'
import { FORWARD_READY_MARKER } from '../src/ssh/commands.ts'
import { SshLinkService } from '../src/ssh/service.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { DeviceStore } from '../src/store/devices.ts'
import { hasRelayCredentials } from '../src/store/relay.ts'
import type { SecretKeyInfo } from '../src/store/secret-key.ts'
import { SettingsStore } from '../src/store/settings.ts'
import type { PanelOrchestrationControl } from '@clara/shared-types'
import type { LocalServiceControl } from '../src/api/context.ts'

const orchestration = vi.hoisted(() => ({
  read: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
}))

vi.mock('../src/orchestration/service.ts', () => ({
  readOrchestrationControl: orchestration.read,
  startOrchestration: orchestration.start,
  stopOrchestration: orchestration.stop,
}))

function stoppedControl(desired = false, error?: string): PanelOrchestrationControl {
  return {
    desired,
    effective: false,
    state: 'stopped',
    url: 'http://127.0.0.1:8789',
    ...(error ? { error } : {}),
  }
}

const tempDirs: string[] = []
const controllers: RuntimeController[] = []
const servers: Server[] = []
const ENV_KEYS = [
  'CLARA_PAIRING_BASE_URL',
  'CLARA_VAPID_SUBJECT',
  'CLARA_SERVER_CONTAINER',
] as const
let savedEnv: Record<string, string | undefined> = {}

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-controller-'))
  tempDirs.push(dir)
  return dir
}

function config(port: number, relay?: ServerConfig['relay']): ServerConfig {
  const dir = tempDir()
  const sources: ServerConfig['sources'] = {
    localHost: 'default',
    localBindHost: 'default',
    localPort: 'default',
    relayUrl: relay ? 'file' : 'none',
    relayRoom: relay ? 'file' : 'none',
    agentToken: relay ? 'file' : 'none',
    pairingBaseUrl: 'default',
  }
  return {
    local: { host: '127.0.0.1', bindHost: '127.0.0.1', port },
    ...(relay ? { relay } : {}),
    pairingBaseUrl: 'https://clara.example',
    configDir: dir,
    configPath: join(dir, 'server.json'),
    dataDir: dir,
    dbPath: join(dir, 'clara.db'),
    registriesPath: join(dir, 'config.json'),
    registries: [],
    registryCacheDir: join(dir, 'cache', 'registry'),
    sources,
  }
}

const info: AgentInfo = { version: 'test', protocol: 2 }

const AGENT_TOKEN = 'a'.repeat(43)
const TOKEN_FORMAT_ERROR =
  'The relay token must be at least 32 characters with no spaces or commas. Use the generated value or `openssl rand -base64 32`.'

async function createController(
  port = 0,
  options: {
    openCodeUrl?: string
    push?: PushService
    relay?: ServerConfig['relay']
    install?: InstallService
    adapterVersion?: string
    sshLinks?: (config: ServerConfig) => SshLinkService
    labService?: () => LocalServiceControl | undefined
    /** Wires the database-backed services, such as retained history. */
    withDatabase?: boolean
  } = {}
): Promise<{
  controller: RuntimeController
  settings: SettingsStore
  harness: HarnessManager
  devices: DeviceStore
  info: AgentInfo
  serverConfig: ServerConfig
  secretKey: SecretKeyInfo
  db: ClaraDatabase
  close: () => Promise<void>
}> {
  const serverConfig = config(port, options.relay)
  const db = openDatabase(serverConfig.dbPath)
  const settings = new SettingsStore(db)
  const controllerInfo: AgentInfo = { ...info }
  const secretKey = await loadSecretKey(generateSecretKey())
  const secretKeyInfo = { key: secretKey, version: 1, source: 'generated' as const }
  const devices = new DeviceStore({ db, key: secretKey, keyVersion: 1 })
  const harnessStore = new HarnessStore({
    db,
    key: secretKey,
    keyVersion: 1,
  })
  const pairing = await harnessStore.createPairing({ kind: 'opencode', label: 'Test OpenCode' })
  await harnessStore.enroll({
    pairId: pairing.id,
    pairToken: pairing.token,
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'Test OpenCode',
    adapterId: 'adapter-a',
    key: generateKey(),
    adapterVersion: options.adapterVersion ?? '0.1.0',
    protocolVersion: 1,
    capabilities: {},
    transport: 'local',
  })
  void options.openCodeUrl
  const projects = new SpaceStore(db)
  const harness = new HarnessManager(harnessStore, new HarnessMetadataStore(db, projects), projects)
  await harness.load()
  const sshLinks = options.sshLinks?.(serverConfig)
  const controller = new RuntimeController({
    config: serverConfig,
    harness,
    info: controllerInfo,
    settings,
    devices,
    startedAt: Date.now(),
    apiToken: 'test-token',
    secretKey: secretKeyInfo,
    ...(options.withDatabase ? { database: db } : {}),
    ...(options.push ? { push: options.push } : {}),
    ...(options.install ? { install: options.install } : {}),
    ...(options.labService ? { labService: options.labService } : {}),
    ...(sshLinks ? { sshLinks } : {}),
    log: () => undefined,
  })
  controllers.push(controller)
  return {
    controller,
    settings,
    harness,
    devices,
    info: controllerInfo,
    serverConfig,
    secretKey: secretKeyInfo,
    db,
    close: async () => {
      await controller.close()
      closeDatabase(db)
    },
  }
}

const installManifestFixture = {
  schemaVersion: 1 as const,
  harness: 'opencode',
  version: '1.0.0',
  install: 'https://clara.example/adapters/opencode/install.sh',
  installSha256: 'a'.repeat(64),
  artifacts: {},
}

function fakeInstall(
  options: {
    updateVersion?: string
    updateRegistryId?: string
    updateSourceUrl?: string
    onManifest?: (kind: string, registryId?: string) => void
    onLatestManifest?: (kind: string) => void
  } = {}
): InstallService {
  const updateVersion = options.updateVersion ?? installManifestFixture.version
  const updateRegistryId = options.updateRegistryId ?? 'official'
  const updateSourceUrl = options.updateSourceUrl ?? 'https://registry.test/v1'
  const resolved = (kind: string) => ({
    kind,
    registryId: updateRegistryId,
    provider: 'clara',
    sourceUrl: updateSourceUrl,
    manifestUrl: `${updateSourceUrl}/providers/clara/adapters/${kind}/index.json`,
    manifest: { ...installManifestFixture, version: updateVersion, harness: kind },
    installUrl: installManifestFixture.install,
    candidate: {} as never,
  })
  return {
    info: async () => ({
      enabled: true,
      available: true,
      registry: {
        provider: 'clara',
        checkedAt: new Date(0).toISOString(),
        sources: [],
        entries: [],
      },
    }),
    manifest: async (kind: string, registryId?: string) => {
      options.onManifest?.(kind, registryId)
      return resolved(kind)
    },
    latestManifest: async (kind: string) => {
      options.onLatestManifest?.(kind)
      return resolved(kind)
    },
    command: (
      manifest: { harness?: string },
      code: string,
      opencodeUrl?: string,
      _sourceUrl?: string,
      harnessPath?: string
    ) =>
      `install ${code}${opencodeUrl ? ` ${opencodeUrl}` : ''}${
        harnessPath
          ? ` ${manifest.harness === 'claude' ? '--claude-path' : '--pi-path'} ${harnessPath}`
          : ''
      }`,
    deepLink: (code: string, kind?: string) =>
      `clara://adapter?code=${code}${kind ? `&kind=${kind}` : ''}`,
    close: () => undefined,
  } as unknown as InstallService
}

beforeEach(() => {
  savedEnv = {}
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key]
  for (const key of ENV_KEYS) delete process.env[key]
  orchestration.read.mockImplementation(async (desired: boolean, error?: string) =>
    stoppedControl(desired, error)
  )
  orchestration.start.mockResolvedValue(undefined)
  orchestration.stop.mockResolvedValue(undefined)
})

afterEach(async () => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  for (const controller of controllers.splice(0)) await controller.close()
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('RuntimeController', () => {
  it('starts desired transports and reports effective state', async () => {
    const { controller, close } = await createController()
    await controller.start()
    try {
      const controls = controller.controls()
      expect(controls.stopped).toBe(false)
      expect(controller.canProxy()).toBe(true)
      expect(controls.features.find((entry) => entry.name === 'opencode')).toMatchObject({
        configured: true,
        desired: true,
        effective: true,
      })
      expect(controls.features.find((entry) => entry.name === 'local')).toMatchObject({
        desired: true,
        effective: true,
      })
    } finally {
      await close()
    }
  })

  it('starts the shared harness event hub even when push is off', async () => {
    const { controller, close } = await createController()
    await controller.start()
    try {
      expect(controller.push).toBeUndefined()
      expect(controller.eventHubRunning).toBe(true)
      await controller.setStopped(true)
      expect(controller.eventHubRunning).toBe(false)
    } finally {
      await close()
    }
  })

  it('toggles traffic monitoring without stopping the agent', async () => {
    const { controller, settings, close } = await createController()
    await controller.start()
    try {
      expect(controller.controls().monitoring).toEqual({ enabled: true })
      expect(controller.traffic.enabled).toBe(true)

      await controller.setMonitoring(false)
      expect(settings.getMonitoring()).toBe(false)
      expect(controller.traffic.enabled).toBe(false)
      expect(controller.controls().monitoring).toEqual({ enabled: false })

      await controller.setStopped(true)
      await controller.setMonitoring(true)
      expect(controller.controls().monitoring).toEqual({ enabled: true })
      expect(controller.traffic.enabled).toBe(true)
    } finally {
      await close()
    }
  })

  it('persists and broadcasts the client sync gate and interval', async () => {
    const { controller, settings, info, close } = await createController()
    await controller.start()
    try {
      expect(controller.controls().sync).toEqual({ enabled: true, intervalMs: 30_000 })

      await controller.setSync({ enabled: false, intervalMs: 5_000 })
      expect(settings.getSync()).toEqual({ enabled: false, intervalMs: 5_000 })
      expect(controller.controls().sync).toEqual({ enabled: false, intervalMs: 5_000 })
      expect(info).toMatchObject({ syncEnabled: false, syncIntervalMs: 5_000 })
    } finally {
      await close()
    }
  })

  it('persists retained history policy controls', async () => {
    const { controller, settings, close } = await createController()
    await controller.start()
    try {
      expect(controller.controls().history).toMatchObject({
        enabled: false,
        archiveSealDays: 30,
        retentionDays: 0,
      })

      const updated = await controller.setHistory({
        enabled: true,
        archiveSealDays: 7,
        retentionDays: 45,
      })
      expect(updated.history).toMatchObject({
        enabled: true,
        archiveSealDays: 7,
        retentionDays: 45,
      })
      expect(settings.getHistoryEnabled()).toBe(true)
      expect(settings.getHistoryPolicy()).toEqual({ archiveSealDays: 7, retentionDays: 45 })
      await expect(controller.clearHistory()).rejects.toMatchObject({
        status: 503,
        code: 'history_unavailable',
      })
    } finally {
      await close()
    }
  })

  it('stops and restarts the local listener without losing its socket set', async () => {
    const { controller, close } = await createController()
    await controller.start()
    try {
      expect(
        controller.controls().features.find((entry) => entry.name === 'local')?.effective
      ).toBe(true)
      await controller.setFeature('local', false)
      expect(controller.controls().features.find((entry) => entry.name === 'local')).toMatchObject({
        desired: false,
        effective: false,
      })

      await controller.setFeature('local', true)
      expect(controller.controls().features.find((entry) => entry.name === 'local')).toMatchObject({
        desired: true,
        effective: true,
      })
    } finally {
      await close()
    }
  })

  it('stops every transport without overwriting the desired values', async () => {
    const { controller, settings, close } = await createController()
    await controller.start()
    try {
      await controller.setFeature('local', false)
      await controller.setFeature('push', false)

      const stopped = await controller.setStopped(true)
      expect(stopped.stopped).toBe(true)
      expect(stopped.features.every((entry) => entry.effective === false)).toBe(true)
      expect(controller.canProxy()).toBe(false)
      expect(settings.getFeature('local')).toBe(false)
      expect(settings.getFeature('push')).toBe(false)

      await expect(controller.setFeature('relay', true)).rejects.toBeInstanceOf(AgentStoppedError)

      const started = await controller.setStopped(false)
      expect(started.stopped).toBe(false)
      expect(started.features.find((entry) => entry.name === 'opencode')?.effective).toBe(true)
      expect(started.features.find((entry) => entry.name === 'local')).toMatchObject({
        desired: false,
        effective: false,
      })
      expect(settings.getFeature('local')).toBe(false)
    } finally {
      await close()
    }
  })

  it('falls back to an ephemeral port when the preferred listener is busy', async () => {
    const blocker = createServer()
    servers.push(blocker)
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve))
    const address = blocker.address()
    if (!address || typeof address === 'string') throw new Error('No port for the blocker')

    const { controller, settings, close } = await createController(address.port)
    await controller.start()
    try {
      const local = controller.controls().features.find((entry) => entry.name === 'local')
      expect(local).toMatchObject({ desired: true, effective: true })
      expect(controller.localPort).toBeTypeOf('number')
      expect(controller.localPort).not.toBe(address.port)
      expect(settings.getFeature('local')).toBe(true)
    } finally {
      await close()
    }
  })

  it('starts and stops orchestration and broadcasts the effective flag', async () => {
    orchestration.read.mockImplementation(async (desired: boolean) => ({
      desired,
      effective: desired,
      state: desired ? 'local' : 'stopped',
      url: 'http://127.0.0.1:8789',
    }))
    const { controller, settings, info, close } = await createController()
    await controller.start()
    try {
      const controls = await controller.setOrchestration(true)
      expect(orchestration.start).toHaveBeenCalledOnce()
      expect(settings.getOrchestration()).toBe(true)
      expect(info.orchestration).toBe(true)
      expect(controls.orchestration).toMatchObject({ desired: true, effective: true })

      const stopped = await controller.setOrchestration(false)
      expect(orchestration.stop).toHaveBeenCalledOnce()
      expect(settings.getOrchestration()).toBe(false)
      expect(info.orchestration).toBe(false)
      expect(stopped.orchestration).toMatchObject({ desired: false, effective: false })
    } finally {
      await close()
    }
  })

  it('does not block startup on orchestration and surfaces a background failure', async () => {
    let rejectStart: ((cause: unknown) => void) | undefined
    orchestration.start.mockImplementation(
      () =>
        new Promise<void>((_, reject) => {
          rejectStart = reject
        })
    )
    orchestration.read.mockImplementation(async (desired: boolean, error?: string) =>
      stoppedControl(desired, error)
    )
    const localControl: LocalServiceControl = {
      paths: {
        configDir: '/tmp/clara-test/config',
        dataDir: '/tmp/clara-test/data',
        stateFile: '/tmp/clara-test/data/services.json',
        controlRequestFile: '/tmp/clara-test/data/control.request',
        controlResultFile: '/tmp/clara-test/data/control.result',
      },
      env: {},
      containerized: false,
    }
    const { controller, settings, close } = await createController(0, {
      labService: () => localControl,
    })
    settings.setOrchestration(true)
    try {
      await controller.start()
      expect(orchestration.start).toHaveBeenCalledWith(localControl)
      expect(controller.controls().orchestration).toMatchObject({ desired: true, effective: false })

      if (!rejectStart) throw new Error('orchestration start was not invoked')
      rejectStart(new Error('engine failed'))
      await vi.waitFor(() => {
        expect(controller.controls().orchestration.error).toBe('engine failed')
      })
      expect(orchestration.read).toHaveBeenLastCalledWith(true, 'engine failed')
    } finally {
      await close()
    }
  })

  it('keeps orchestration enabled when an external instance cannot be stopped', async () => {
    orchestration.read.mockImplementation(async (desired: boolean) => ({
      desired,
      effective: true,
      state: 'external',
      url: 'http://127.0.0.1:8789',
    }))
    orchestration.stop.mockRejectedValue(
      Object.assign(new Error('started outside this data directory'), {
        status: 409,
        code: 'orchestrator_external',
      })
    )
    const { controller, settings, close } = await createController()
    settings.setOrchestration(true)
    await controller.start()
    try {
      await expect(controller.setOrchestration(false)).rejects.toThrow(
        'started outside this data directory'
      )
      expect(settings.getOrchestration()).toBe(true)
    } finally {
      await close()
    }
  })

  it('only starts the panel and database when the stored state is stopped', async () => {
    const { controller, settings, close } = await createController()
    settings.setStopped(true)
    await controller.start()
    try {
      const controls = controller.controls()
      expect(controls.stopped).toBe(true)
      expect(controls.features.every((entry) => entry.effective === false)).toBe(true)
      expect(controller.canProxy()).toBe(false)
    } finally {
      await close()
    }
  })

  it('reads and changes thread resume over the API', async () => {
    const { controller, serverConfig, settings, close } = await createController(0, {
      withDatabase: true,
    })
    try {
      await controller.start()
      const send = (method: string, path = '', body?: unknown) =>
        fetch(`http://127.0.0.1:${serverConfig.local.port}/v1/thread-resume${path}`, {
          method,
          headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })
      expect(await (await send('GET')).json()).toEqual({ enabled: false })
      expect((await send('PATCH', '', { enabled: 'yes' })).status).toBe(400)
      expect(await (await send('PATCH', '', { enabled: true })).json()).toEqual({ enabled: true })
      expect(settings.getThreadResume()).toBe(true)
      expect((await send('POST', '/client-opened')).status).toBe(204)
    } finally {
      await close()
    }
  })

  it('returns overdue snoozes over the API while the harness is offline', async () => {
    const { controller, serverConfig, harness, db, close } = await createController(0, {
      withDatabase: true,
    })
    const publish = vi.spyOn(HarnessEventHub.prototype, 'publish')
    try {
      harness.metadata.setSnoozed('harness-a', 's1', true)
      const threadID = harness.metadata.publicIdForThread('harness-a', 's1')!
      db.prepare('UPDATE clara_threads SET snoozed_at = ? WHERE id = ?').run(
        Date.now() - 45 * 60_000,
        threadID
      )
      const history = new HistoryMetadataStore(db)
      history.ensurePending({ threadID, harnessID: 'harness-a', harnessThreadID: 's1' })
      db.prepare('UPDATE history_threads SET snoozed_at = 1 WHERE thread_id = ?').run(threadID)

      await controller.start()
      expect(harness.metadata.thread('harness-a', 's1').snoozedAt).toBeDefined()

      const patch = (durationMs: number) =>
        fetch(`http://127.0.0.1:${serverConfig.local.port}/v1/snooze`, {
          method: 'PATCH',
          headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
          body: JSON.stringify({ durationMs }),
        })
      expect((await patch(5 * 60_000)).status).toBe(400)
      expect(publish).not.toHaveBeenCalled()

      const response = await patch(30 * 60_000)
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ durationMs: 30 * 60_000 })
      expect(harness.metadata.thread('harness-a', 's1')).toMatchObject({
        unreadAt: expect.any(Number),
      })
      expect(harness.metadata.thread('harness-a', 's1').snoozedAt).toBeUndefined()
      expect(
        db.prepare('SELECT snoozed_at FROM history_threads WHERE thread_id = ?').get(threadID)
      ).toEqual({ snoozed_at: null })
      expect(publish).toHaveBeenCalledExactlyOnceWith({
        harnessID: 'harness-a',
        event: expect.objectContaining({
          type: 'thread.metadata.updated',
          data: expect.objectContaining({ threadID: 's1' }),
        }),
      })
    } finally {
      publish.mockRestore()
      await close()
    }
  })

  it('reads and changes YOLO over the API', async () => {
    const { controller, serverConfig, close } = await createController(0, { withDatabase: true })
    try {
      await controller.start()
      const yolo = (init?: RequestInit) =>
        fetch(`http://127.0.0.1:${serverConfig.local.port}/v1/yolo`, {
          ...init,
          headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
        })
      expect(await (await yolo()).json()).toEqual({ enabled: false })
      expect((await yolo({ method: 'PATCH', body: '{"enabled":"yes"}' })).status).toBe(400)
      const changed = await yolo({ method: 'PATCH', body: '{"enabled":true}' })
      expect(await changed.json()).toEqual({ enabled: true })
      expect(await (await yolo()).json()).toEqual({ enabled: true })
    } finally {
      await close()
    }
  })

  it('persists a panel web URL and updates the running config', async () => {
    const { controller, serverConfig, close } = await createController()
    try {
      const updated = await controller.updateConfig({ pairingBaseUrl: 'https://clara.example/' })
      expect(updated.pairingBaseUrl).toEqual({
        value: 'https://clara.example',
        source: 'file',
      })
      const saved = JSON.parse(readFileSync(serverConfig.configPath, 'utf8'))
      expect(saved.pairingBaseUrl).toBe('https://clara.example')

      const cleared = await controller.updateConfig({ pairingBaseUrl: null })
      expect(cleared.pairingBaseUrl).toEqual({
        value: 'http://127.0.0.1:8080',
        source: 'default',
      })
      const after = JSON.parse(readFileSync(serverConfig.configPath, 'utf8'))
      expect(after.pairingBaseUrl).toBeUndefined()
    } finally {
      await close()
    }
  })

  it('rejects an invalid panel web URL', async () => {
    const { controller, close } = await createController()
    try {
      await expect(
        controller.updateConfig({ pairingBaseUrl: 'ftp://example.com' })
      ).rejects.toMatchObject({
        status: 400,
        code: 'invalid_pairing_base_url',
      })
    } finally {
      await close()
    }
  })

  it('updates and persists the local access mode', async () => {
    const { controller, serverConfig, close } = await createController()
    try {
      const local = await controller.updateConfig({ localAccess: 'lan' })
      expect(local.localAccess).toEqual({ value: 'lan', source: 'file' })
      expect(serverConfig.localBindHosts).toEqual(['0.0.0.0'])
      expect(serverConfig.local.bindHost).toBe('0.0.0.0')
      expect(JSON.parse(readFileSync(serverConfig.configPath, 'utf8')).local.access).toBe('lan')

      serverConfig.sources.localAccess = 'env'
      await expect(controller.updateConfig({ localAccess: 'loopback' })).rejects.toMatchObject({
        status: 409,
        code: 'env_override',
      })
    } finally {
      await close()
    }
  })

  it('refuses to edit a web URL locked by the environment', async () => {
    const { controller, serverConfig, close } = await createController()
    serverConfig.sources.pairingBaseUrl = 'env'
    try {
      await expect(
        controller.updateConfig({ pairingBaseUrl: 'https://panel.example' })
      ).rejects.toMatchObject({
        status: 409,
        code: 'env_override',
      })
    } finally {
      await close()
    }
  })

  it('saves a panel relay target with a generated room and sealed tokens', async () => {
    const { controller, settings, serverConfig, secretKey, close } = await createController()
    settings.setFeature('relay', false)
    try {
      const updated = await controller.updateRelay({
        url: 'https://relay.example',
        agentToken: AGENT_TOKEN,
      })

      expect(updated.config.relayUrl).toEqual({ value: 'wss://relay.example', source: 'file' })
      expect(updated.config.relayRoom.value).toBeTruthy()
      expect(updated.config.relayRoom.source).toBe('generated')
      expect(serverConfig.relay).toMatchObject({
        url: 'wss://relay.example',
        room: updated.config.relayRoom.value,
        agentToken: AGENT_TOKEN,
      })

      const saved = JSON.parse(readFileSync(serverConfig.configPath, 'utf8'))
      expect(saved.relay).toEqual({
        url: 'wss://relay.example',
        room: updated.config.relayRoom.value,
      })
      expect(saved.relay.agentToken).toBeUndefined()

      const raw = readFileSync(join(serverConfig.configDir, 'relay-credentials.json'), 'utf8')
      expect(raw).not.toContain(AGENT_TOKEN)
      expect(hasRelayCredentials(serverConfig.configDir)).toBe(true)
      expect(secretKey.version).toBe(1)
    } finally {
      await close()
    }
  })

  it('rejects a relay token that is too short or contains a comma', async () => {
    const { controller, settings, close } = await createController()
    settings.setFeature('relay', false)
    try {
      const invalid = [
        'a'.repeat(31),
        'a'.repeat(513),
        `${'a'.repeat(21)} ${'a'.repeat(21)}`,
        `${'a'.repeat(42)},`,
      ]
      for (const agentToken of invalid) {
        await expect(
          controller.updateRelay({
            url: 'https://relay.example',
            agentToken,
          })
        ).rejects.toMatchObject({
          status: 400,
          code: 'invalid_relay_token',
          message: TOKEN_FORMAT_ERROR,
        })
      }
    } finally {
      await close()
    }
  })

  it('starts local-only when the relay hub token is missing', async () => {
    const { controller, close } = await createController(0, {
      relay: { url: 'wss://relay.example', room: 'room-1', agentToken: '' },
    })
    await controller.start()
    try {
      const relay = controller.controls().features.find((entry) => entry.name === 'relay')
      expect(relay).toMatchObject({ desired: true, effective: false })
      expect(relay?.error).toMatch(/token is missing/i)
      expect(controller.relayTransport).toBeUndefined()

      const pairing = await controller.createDevicePairing({ localOnly: false })
      expect(pairing.pairing).toMatchObject({ room: 'local', transport: 'local' })
      expect(pairing.pairing.link).toContain('127.0.0.1:8080')

      await expect(
        controller.createHarnessPairing({ kind: 'opencode', label: 'Test', transport: 'relay' })
      ).rejects.toMatchObject({ status: 400, code: 'relay_tokens_required' })
    } finally {
      await close()
    }
  })

  it('keeps an environment hub token out of the sealed store', async () => {
    const { controller, settings, serverConfig, close } = await createController()
    settings.setFeature('relay', false)
    serverConfig.relay = {
      url: 'wss://panel.example',
      room: 'room-1',
      agentToken: AGENT_TOKEN,
    }
    serverConfig.sources.agentToken = 'env'
    serverConfig.sources.relayRoom = 'generated'
    try {
      const updated = await controller.updateRelay({ url: 'https://relay.example' })
      expect(updated.config.relayUrl).toEqual({ value: 'wss://relay.example', source: 'file' })
      expect(serverConfig.relay?.agentToken).toBe(AGENT_TOKEN)
      expect(serverConfig.sources.agentToken).toBe('env')
      expect(hasRelayCredentials(serverConfig.configDir)).toBe(false)
    } finally {
      await close()
    }
  })

  it('rejects a panel relay URL while the environment sets it', async () => {
    const { controller, settings, serverConfig, close } = await createController()
    settings.setFeature('relay', false)
    serverConfig.relay = {
      url: 'wss://env.example',
      room: 'env-room',
      agentToken: 'env-agent',
    }
    serverConfig.sources.relayUrl = 'env'
    serverConfig.sources.relayRoom = 'env'
    serverConfig.sources.agentToken = 'env'
    try {
      await expect(
        controller.updateRelay({ url: 'wss://panel.example', agentToken: 'agent' })
      ).rejects.toMatchObject({ status: 409, code: 'env_override' })
    } finally {
      await close()
    }
  })

  it('clears a panel relay target and its sealed token', async () => {
    const { controller, settings, serverConfig, close } = await createController()
    settings.setFeature('relay', false)
    try {
      await controller.updateRelay({
        url: 'wss://relay.example',
        agentToken: AGENT_TOKEN,
      })
      expect(hasRelayCredentials(serverConfig.configDir)).toBe(true)

      await controller.clearRelay()
      expect(serverConfig.relay).toBeUndefined()
      expect(serverConfig.sources.relayUrl).toBe('none')
      expect(hasRelayCredentials(serverConfig.configDir)).toBe(false)
      expect(JSON.parse(readFileSync(serverConfig.configPath, 'utf8')).relay).toBeUndefined()
    } finally {
      await close()
    }
  })

  it('regenerates only the relay room', async () => {
    const { controller, settings, serverConfig, close } = await createController()
    settings.setFeature('relay', false)
    try {
      const first = await controller.updateRelay({
        url: 'wss://relay.example',
        agentToken: AGENT_TOKEN,
      })
      const firstRoom = first.config.relayRoom.value
      const second = await controller.regenerateRelayRoom()
      expect(second.config.relayRoom.value).not.toBe(firstRoom)
      expect(second.config.relayRoom.source).toBe('generated')
      expect(serverConfig.relay?.url).toBe('wss://relay.example')
      expect(serverConfig.relay?.room).toBe(second.config.relayRoom.value)
      expect(JSON.parse(readFileSync(serverConfig.configPath, 'utf8')).relay).toEqual({
        url: 'wss://relay.example',
        room: second.config.relayRoom.value,
      })
    } finally {
      await close()
    }
  })

  it('persists a panel VAPID contact and applies it to push', async () => {
    const push = { setSubject: vi.fn() } as unknown as PushService
    const { controller, serverConfig, close } = await createController(0, { push })
    try {
      const updated = await controller.updateConfig({ vapidSubject: 'mailto:ops@example.com' })
      expect(updated.vapidSubject).toEqual({
        value: 'mailto:ops@example.com',
        source: 'file',
      })
      expect(push.setSubject).toHaveBeenCalledWith('mailto:ops@example.com')
      const saved = JSON.parse(readFileSync(join(serverConfig.configDir, 'vapid.json'), 'utf8'))
      expect(saved.subject).toBe('mailto:ops@example.com')

      const cleared = await controller.updateConfig({ vapidSubject: null })
      expect(cleared.vapidSubject).toEqual({
        value: 'https://clara.local',
        source: 'default',
      })
      expect(push.setSubject).toHaveBeenLastCalledWith('https://clara.local')
    } finally {
      await close()
    }
  })

  it('follows a custom HTTPS web URL with the default VAPID contact', async () => {
    const push = { setSubject: vi.fn() } as unknown as PushService
    const { controller, close } = await createController(0, { push })
    try {
      const updated = await controller.updateConfig({
        pairingBaseUrl: 'https://clara.example',
      })
      expect(updated.pairingBaseUrl).toEqual({
        value: 'https://clara.example',
        source: 'file',
      })
      expect(updated.vapidSubject).toEqual({
        value: 'https://clara.example',
        source: 'file',
      })
      expect(push.setSubject).toHaveBeenCalledWith('https://clara.example')
    } finally {
      await close()
    }
  })

  it('follows a custom HTTPS web URL when vapid.json still holds the default', async () => {
    const push = { setSubject: vi.fn() } as unknown as PushService
    const { controller, serverConfig, close } = await createController(0, { push })
    try {
      writeFileSync(
        join(serverConfig.configDir, 'vapid.json'),
        JSON.stringify({ subject: 'https://clara.local' }),
        { mode: 0o600 }
      )

      const updated = await controller.updateConfig({
        pairingBaseUrl: 'https://clara.example',
      })
      expect(updated.vapidSubject).toEqual({
        value: 'https://clara.example',
        source: 'file',
      })
      expect(push.setSubject).toHaveBeenCalledWith('https://clara.example')
    } finally {
      await close()
    }
  })

  it('leaves the default VAPID contact alone for an HTTP web URL', async () => {
    const push = { setSubject: vi.fn() } as unknown as PushService
    const { controller, close } = await createController(0, { push })
    try {
      const updated = await controller.updateConfig({
        pairingBaseUrl: 'http://127.0.0.1:9090',
      })
      expect(updated.pairingBaseUrl).toEqual({
        value: 'http://127.0.0.1:9090',
        source: 'file',
      })
      expect(updated.vapidSubject).toEqual({
        value: 'https://clara.local',
        source: 'default',
      })
      expect(push.setSubject).not.toHaveBeenCalled()
    } finally {
      await close()
    }
  })

  it('does not overwrite a custom VAPID contact when the web URL changes', async () => {
    const push = { setSubject: vi.fn() } as unknown as PushService
    const { controller, close } = await createController(0, { push })
    try {
      await controller.updateConfig({ vapidSubject: 'mailto:ops@example.com' })
      const updated = await controller.updateConfig({
        pairingBaseUrl: 'https://clara.example',
      })
      expect(updated.vapidSubject).toEqual({
        value: 'mailto:ops@example.com',
        source: 'file',
      })
      expect(push.setSubject).toHaveBeenLastCalledWith('mailto:ops@example.com')
    } finally {
      await close()
    }
  })

  it('refuses to edit a VAPID contact locked by the environment', async () => {
    process.env.CLARA_VAPID_SUBJECT = 'https://env.example'
    const { controller, close } = await createController()
    try {
      await expect(
        controller.updateConfig({ vapidSubject: 'mailto:ops@example.com' })
      ).rejects.toMatchObject({
        status: 409,
        code: 'env_override',
      })
    } finally {
      await close()
    }
  })

  it('rejects an invalid VAPID contact', async () => {
    const { controller, close } = await createController()
    try {
      await expect(
        controller.updateConfig({ vapidSubject: 'http://example.com' })
      ).rejects.toMatchObject({
        status: 400,
        code: 'invalid_vapid_subject',
      })
    } finally {
      await close()
    }
  })

  it('keeps live sessions when the harness connection registers or clears', async () => {
    const { controller, harness, close } = await createController()
    const reset = vi.spyOn(controller.agent, 'reset')
    try {
      await harness.setLive('harness-a', async () => Response.json({ protocol: 1 }), 'local')
      expect(harness.connection('harness-a')?.online).toBe(true)
      expect(reset).not.toHaveBeenCalled()

      await harness.clearLive('harness-a')
      expect(harness.connection('harness-a')?.online).toBe(false)
      expect(reset).not.toHaveBeenCalled()
    } finally {
      await close()
    }
  })

  it('updates an adapter from the newest source and sends the source override', async () => {
    const latestManifestCalls: string[] = []
    const manifestCalls: Array<[string, string | undefined]> = []
    const install = fakeInstall({
      updateVersion: '2.0.0',
      updateRegistryId: 'dev',
      updateSourceUrl: 'https://dev.test/v1',
      onLatestManifest: (kind) => latestManifestCalls.push(kind),
      onManifest: (kind, registryId) => manifestCalls.push([kind, registryId]),
    })
    const { controller, harness, close } = await createController(0, { install })
    const updateBodies: unknown[] = []
    try {
      await harness.setLive(
        'harness-a',
        async (request) => {
          const path = new URL(request.url).pathname
          if (path === '/harness/v1/info') {
            return Response.json({
              protocol: 1,
              adapter: { name: 'opencode', version: '0.1.0' },
              harness: { kind: 'opencode' },
              capabilities: { maintenance: { update: true } },
            })
          }
          if (request.method === 'POST' && path === '/harness/v1/maintenance/update') {
            updateBodies.push(await request.json())
            return Response.json({ accepted: true, from: '0.1.0', to: '2.0.0' }, { status: 202 })
          }
          return new Response(null, { status: 404 })
        },
        'local'
      )

      const connection = harness.connection('harness-a')
      if (!connection) throw new Error('missing test harness connection')
      await expect(controller.updateHarness(connection.id)).resolves.toEqual({
        from: '0.1.0',
        to: '2.0.0',
      })
      expect(latestManifestCalls).toEqual(['opencode'])
      expect(manifestCalls).toEqual([])
      expect(updateBodies).toEqual([
        {
          version: '2.0.0',
          source: {
            registryId: 'dev',
            registryUrl: 'https://dev.test/v1',
            provider: 'clara',
            section: 'adapters',
          },
        },
      ])
    } finally {
      await close()
    }
  })

  it('refuses a lower candidate as already current', async () => {
    const install = fakeInstall({ updateVersion: '0.1.0', updateRegistryId: 'dev' })
    const { controller, harness, close } = await createController(0, {
      install,
      adapterVersion: '0.2.0',
    })
    let updated = false
    try {
      await harness.setLive(
        'harness-a',
        async (request) => {
          const path = new URL(request.url).pathname
          if (path === '/harness/v1/info') {
            return Response.json({
              protocol: 1,
              adapter: { name: 'opencode', version: '0.2.0' },
              harness: { kind: 'opencode' },
              capabilities: { maintenance: { update: true } },
            })
          }
          if (request.method === 'POST' && path === '/harness/v1/maintenance/update') {
            updated = true
          }
          return new Response(null, { status: 404 })
        },
        'local'
      )

      const connection = harness.connection('harness-a')
      if (!connection) throw new Error('missing test harness connection')
      await expect(controller.updateHarness(connection.id)).rejects.toMatchObject({
        status: 409,
        code: 'already_current',
      })
      expect(updated).toBe(false)
    } finally {
      await close()
    }
  })
})

it('creates a one-time browser pairing code and cancels it', async () => {
  const { controller, devices, close } = await createController(8788)
  try {
    const created = await controller.createDevicePairing({})
    expect(created.pairing).toMatchObject({
      transport: 'local',
      room: 'local',
      wsUrl: 'ws://127.0.0.1:8788/ws',
    })
    expect(created.pairing.link).toContain('https://clara.example/#pair=')
    expect(decodePairingCode(created.pairing.code)).toMatchObject({
      wsUrl: 'ws://127.0.0.1:8788/ws',
      room: 'local',
    })
    expect(await devices.findPairingToken(created.pairing.id)).toBeDefined()

    controller.cancelDevicePairing(created.pairing.id)
    expect(await devices.findPairingToken(created.pairing.id)).toBeUndefined()

    await expect(controller.createDevicePairing({ localOnly: 'yes' })).rejects.toMatchObject({
      status: 400,
      code: 'invalid_local_only',
    })
  } finally {
    await close()
  }
})

it('serves access routes through the controller and revokes all stored devices immediately', async () => {
  const removeByDevice = vi.fn()
  const push = { setSubject: vi.fn(), removeByDevice } as unknown as PushService
  const { controller, devices, close } = await createController(8788, { push })
  const apiRequest = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set('authorization', 'Bearer test-token')
    return controller.apiApp.fetch(new Request(`http://127.0.0.1${path}`, { ...init, headers }))
  }
  try {
    const token = await devices.createPairingToken()
    await devices.enrollDevice({
      pairingTokenId: token.id,
      deviceId: 'device-0000000000001',
      key: generateKey(),
      label: 'Desk',
      transport: 'local',
      deviceClass: 'desktop',
    })
    const secondToken = await devices.createPairingToken()
    await devices.enrollDevice({
      pairingTokenId: secondToken.id,
      deviceId: 'device-0000000000002',
      key: generateKey(),
      label: 'Phone',
      transport: 'relay',
      deviceClass: 'mobile',
    })

    const listed = await apiRequest('/v1/devices')
    expect(listed.status).toBe(200)
    const devicesBody = (await listed.json()) as {
      generatedAt: string
      devices: Array<{ id: string; liveSessions: number; alias?: string }>
    }
    expect(devicesBody.generatedAt).toEqual(expect.any(String))
    expect(devicesBody.devices).toMatchObject([
      { id: 'device-0000000000001', label: 'Desk', transport: 'local', liveSessions: 0 },
      { id: 'device-0000000000002', label: 'Phone', transport: 'relay', liveSessions: 0 },
    ])

    const clients = await apiRequest('/v1/clients')
    expect(clients.status).toBe(200)
    expect(await clients.json()).toMatchObject({
      schemaVersion: 2,
      activePairedDevices: 2,
      connectedPairedDevices: 0,
    })

    const renamed = await apiRequest('/v1/devices/device-0000000000001', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ alias: '  Studio  ' }),
    })
    expect(renamed.status).toBe(200)
    expect(await renamed.json()).toEqual({
      id: 'device-0000000000001',
      alias: 'Studio',
    })

    const revoked = await controller.revokeDevice('device-0000000000002')
    expect(revoked?.id).toBe('device-0000000000002')
    removeByDevice.mockClear()

    const all = await apiRequest('/v1/devices/revoke-all', { method: 'POST' })
    expect(all.status).toBe(200)
    expect(await all.json()).toEqual({ revoked: 1 })
    expect(controller.pairedDevices()).toBe(0)
    expect(controller.devices()).toMatchObject([
      { id: 'device-0000000000001', revokedAt: expect.any(Number) },
      { id: 'device-0000000000002', revokedAt: expect.any(Number) },
    ])
    expect(removeByDevice).toHaveBeenCalledWith('device-0000000000001')
    expect(removeByDevice).toHaveBeenCalledWith('device-0000000000002')

    const after = await apiRequest('/v1/devices')
    expect(after.status).toBe(200)
    expect(await after.json()).toMatchObject({
      devices: [
        { id: 'device-0000000000001', revokedAt: expect.any(String) },
        { id: 'device-0000000000002', revokedAt: expect.any(String) },
      ],
    })
  } finally {
    await close()
  }
})

it('harness pairing follows the install transport and honours a URL override', async () => {
  const { controller, close } = await createController(8788, {
    relay: { url: 'wss://relay.example', room: 'room-1', agentToken: AGENT_TOKEN },
  })
  try {
    const local = await controller.createHarnessPairing({
      kind: 'opencode',
      label: 'OpenCode',
    })
    expect(local.pairing.transport).toBe('local')
    expect(decodeHarnessPairingCode(local.pairing.code)?.wsUrl).toBe('ws://127.0.0.1:8788/ws')

    const overridden = await controller.createHarnessPairing({
      kind: 'opencode',
      label: 'OpenCode',
      transport: 'local',
      wsUrl: 'ws://192.168.1.20:8788/ws',
    })
    expect(decodeHarnessPairingCode(overridden.pairing.code)?.wsUrl).toBe(
      'ws://192.168.1.20:8788/ws'
    )

    // A host-process hub cannot serve the Docker network, so a container
    // pairing needs an explicit address unless the hub exposes one.
    const dockerOnHost = await controller.createHarnessPairing({
      kind: 'opencode',
      label: 'OpenCode',
      transport: 'docker',
      wsUrl: 'ws://172.17.0.1:8788/ws',
    })
    expect(dockerOnHost.pairing.transport).toBe('docker')
    expect(decodeHarnessPairingCode(dockerOnHost.pairing.code)?.wsUrl).toBe(
      'ws://172.17.0.1:8788/ws'
    )

    await expect(
      controller.createHarnessPairing({
        kind: 'opencode',
        label: 'OpenCode',
        transport: 'docker',
      })
    ).rejects.toMatchObject({ status: 400, code: 'ws_url_required' })

    process.env.CLARA_SERVER_CONTAINER = '1'
    const docker = await controller.createHarnessPairing({
      kind: 'opencode',
      label: 'OpenCode',
      transport: 'docker',
    })
    expect(docker.pairing.transport).toBe('docker')
    expect(decodeHarnessPairingCode(docker.pairing.code)?.wsUrl).toBe('ws://server:8788/ws')

    await expect(
      controller.createHarnessPairing({
        kind: 'opencode',
        label: 'OpenCode',
        transport: 'relay',
        wsUrl: 'wss://another.example/room/other',
      })
    ).rejects.toMatchObject({ status: 400, code: 'relay_url_fixed' })

    await expect(
      controller.createHarnessPairing({
        kind: 'opencode',
        label: 'OpenCode',
        transport: 'local',
        wsUrl: 'https://not-a-websocket.example',
      })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_ws_url' })
  } finally {
    await close()
  }
})

it('adapter offers carry an explicit transport and direct address', async () => {
  const { controller, close } = await createController(8788, { install: fakeInstall() })
  try {
    const local = await controller.createAdapterPairing({
      kind: 'opencode',
      method: 'local',
      transport: 'local',
      opencodeUrl: 'http://127.0.0.1:4096',
    })
    expect(local.pairing.transport).toBe('local')
    expect(local.command).toBe(`install ${local.pairing.code} http://127.0.0.1:4096`)
    expect(decodeHarnessPairingCode(local.pairing.code)?.wsUrl).toBe('ws://127.0.0.1:8788/ws')

    // A remote install can use a direct address without a relay.
    const remote = await controller.createAdapterPairing({
      kind: 'opencode',
      method: 'ssh',
      transport: 'local',
      wsUrl: 'ws://192.168.1.20:8788/ws',
    })
    expect(remote.pairing.transport).toBe('local')
    expect(decodeHarnessPairingCode(remote.pairing.code)?.wsUrl).toBe('ws://192.168.1.20:8788/ws')

    await expect(
      controller.createAdapterPairing({ kind: 'opencode', method: 'ssh' })
    ).rejects.toMatchObject({ status: 400, code: 'ws_url_required' })

    const pi = await controller.createAdapterPairing({
      kind: 'pi',
      method: 'local',
      transport: 'local',
      harnessPath: '/opt/My Tools/pi',
    })
    expect(pi.command).toBe(`install ${pi.pairing.code} --pi-path /opt/My Tools/pi`)

    const claude = await controller.createAdapterPairing({
      kind: 'claude',
      method: 'local',
      transport: 'local',
      harnessPath: '/opt/My Tools/claude',
    })
    expect(claude.command).toBe(`install ${claude.pairing.code} --claude-path /opt/My Tools/claude`)

    await expect(
      controller.createAdapterPairing({
        kind: 'pi',
        method: 'local',
        transport: 'local',
        harnessPath: '/tmp/pi\nrm -rf /',
      })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_harness_path' })
  } finally {
    await close()
  }
})

it('refuses a forward pairing when the SSH forward is not ready', async () => {
  const { controller, harness, serverConfig, close } = await createController(8788, {
    install: fakeInstall(),
    sshLinks: (config) =>
      new SshLinkService({
        config,
        connections: () => [],
        localPort: () => 9999,
        retryBaseMs: 60_000,
        spawn: (input) => {
          queueMicrotask(() => {
            input.onExit({ code: 255, signal: null, error: 'connection refused' })
          })
          return { kill: () => undefined }
        },
        runCommand: async () => ({
          stdout: JSON.stringify({ kind: 'opencode', running: true, service: 'process' }),
          stderr: '',
          exitCode: 0,
        }),
        log: () => undefined,
      }),
  })
  try {
    const pairingsBefore = harness.listPairings().length
    await expect(
      controller.createAdapterPairing({
        kind: 'opencode',
        method: 'ssh',
        transport: 'forward',
        forward: { alias: 'build-box', remotePort: 9123 },
      })
    ).rejects.toMatchObject({
      status: 409,
      code: 'ssh_forward_unavailable',
      message: expect.stringMatching(/build-box.*connection refused/i),
    })
    expect(harness.listPairings()).toHaveLength(pairingsBefore)
    const links = controller.sshLinks!.list().links
    expect(links).toHaveLength(1)
    expect(links[0]).toMatchObject({ alias: 'build-box', state: 'error', reachable: false })
    expect(links[0]?.error).toContain('connection refused')
    const saved = JSON.parse(
      readFileSync(join(serverConfig.configDir, 'ssh-links.json'), 'utf8')
    ) as { links: Array<{ adapterFingerprints: string[] }> }
    expect(saved.links[0]?.adapterFingerprints).toEqual([])
  } finally {
    await close()
  }
})

it('auto-creates and reuses one SSH host link for forward pairings', async () => {
  const spawned: string[][] = []
  const { controller, serverConfig, close } = await createController(8788, {
    install: fakeInstall(),
    sshLinks: (config) =>
      new SshLinkService({
        config,
        connections: () => [],
        localPort: () => 9999,
        spawn: (input) => {
          spawned.push(input.args)
          let exited = false
          queueMicrotask(() => {
            if (!exited) input.onLine(FORWARD_READY_MARKER, 'stdout')
          })
          return {
            kill: (signal) => {
              if (exited) return
              exited = true
              input.onExit({ code: 0, signal: signal ?? 'SIGTERM' })
            },
          }
        },
        runCommand: async () => ({
          stdout: JSON.stringify({ kind: 'opencode', running: true, service: 'process' }),
          stderr: '',
          exitCode: 0,
        }),
        log: () => undefined,
      }),
  })
  try {
    await expect(
      controller.createAdapterPairing({
        kind: 'opencode',
        method: 'ssh',
        transport: 'forward',
      })
    ).rejects.toMatchObject({ status: 400, code: 'forward_target_required' })

    const offer = await controller.createAdapterPairing({
      kind: 'opencode',
      method: 'ssh',
      transport: 'forward',
      forward: { alias: 'build-box', remotePort: 9123 },
    })
    expect(offer.pairing.transport).toBe('forward')
    expect(offer.pairing.installMethod).toBe('ssh')
    expect(offer.pairing.wsUrl).toBe('ws://127.0.0.1:9123/ws')
    expect(decodeHarnessPairingCode(offer.pairing.code)?.wsUrl).toBe('ws://127.0.0.1:9123/ws')
    expect(decodeHarnessPairingCode(offer.pairing.code)?.room).toBe('local')
    expect(offer.command).toBe(`install ${offer.pairing.code}`)
    expect(spawned).toHaveLength(1)
    expect(spawned[0]).toContain('127.0.0.1:9123:127.0.0.1:9999')
    const links = controller.sshLinks!.list().links
    expect(links).toHaveLength(1)
    expect(links[0]).toMatchObject({
      alias: 'build-box',
      remotePort: 9123,
      desired: 'up',
      state: 'open',
      reachable: true,
    })

    // A second forward pairing for the same host reuses the link and port.
    const second = await controller.createAdapterPairing({
      kind: 'claude',
      method: 'ssh',
      transport: 'forward',
      forward: { alias: 'build-box', remotePort: 9300 },
    })
    expect(second.pairing.transport).toBe('forward')
    expect(second.pairing.wsUrl).toBe('ws://127.0.0.1:9123/ws')
    const piForward = await controller.createAdapterPairing({
      kind: 'pi',
      method: 'ssh',
      transport: 'forward',
      forward: { alias: 'build-box', remotePort: 9300 },
      harnessPath: '/opt/My Tools/pi',
    })
    expect(piForward.command).toBe(`install ${piForward.pairing.code} --pi-path /opt/My Tools/pi`)
    const reused = controller.sshLinks!.list().links
    expect(reused).toHaveLength(1)
    expect(reused[0]?.id).toBe(links[0]?.id)
    expect(reused[0]?.remotePort).toBe(9123)
    expect(spawned).toHaveLength(1)
    const saved = JSON.parse(
      readFileSync(join(serverConfig.configDir, 'ssh-links.json'), 'utf8')
    ) as { links: Array<{ adapterFingerprints: string[] }> }
    expect(saved.links).toHaveLength(1)
    expect(saved.links[0]?.adapterFingerprints).toEqual(
      expect.arrayContaining([offer.pairing.fingerprint, second.pairing.fingerprint])
    )

    await expect(
      controller.createAdapterPairing({
        kind: 'opencode',
        method: 'ssh',
        transport: 'forward',
        forward: { alias: 'build-box', remotePort: 9123 },
        wsUrl: 'ws://127.0.0.1:9123',
      })
    ).rejects.toMatchObject({
      status: 400,
      code: 'ws_url_fixed',
      message: expect.stringContaining('ws://127.0.0.1:9123/ws'),
    })
    const explicit = await controller.createAdapterPairing({
      kind: 'opencode',
      method: 'ssh',
      transport: 'forward',
      forward: { alias: 'build-box', remotePort: 9123 },
      wsUrl: 'ws://127.0.0.1:9123/ws',
    })
    expect(explicit.pairing.wsUrl).toBe('ws://127.0.0.1:9123/ws')
    await expect(
      controller.createAdapterPairing({
        kind: 'opencode',
        method: 'ssh',
        transport: 'forward',
        forward: {},
      })
    ).rejects.toMatchObject({ status: 400, code: 'invalid_ssh_target' })

    // An SSH install paired Direct does not create or reuse a forward link.
    await controller.createAdapterPairing({
      kind: 'opencode',
      method: 'ssh',
      transport: 'local',
      wsUrl: 'ws://127.0.0.1:8788/ws',
    })
    expect(controller.sshLinks!.list().links).toHaveLength(1)

    // The forward setup mode is accepted by the generic pairing path too.
    const direct = await controller.createHarnessPairing({
      kind: 'opencode',
      label: 'OpenCode',
      transport: 'forward',
      wsUrl: 'ws://127.0.0.1:9123',
      method: 'ssh',
    })
    expect(direct.pairing.transport).toBe('forward')
    expect(direct.pairing.wsUrl).toBe('ws://127.0.0.1:9123')
  } finally {
    await close()
  }
})

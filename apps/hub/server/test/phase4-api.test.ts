import type { ClaraHarnessRunnerDetails } from '@clara/api-contract'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  claraAdapterInstallJobInputSchema,
  claraHarnessMutationResponseSchema,
  claraHostAdapterActionResponseSchema,
  claraInstallHarnessesSchema,
  claraInstallInfoSchema,
  claraInterfacesResponseSchema,
  claraRunnerReportSchema,
  claraServicesResponseSchema,
} from '@clara/api-contract'
import type {
  AdapterInstallJob,
  AdapterInstallJobInput,
  PanelHarnessMutationResponse,
  PanelHarnessTestResult,
  PanelHarnessUpdateResult,
  PanelOrchestrationControl,
} from '@clara/shared-types'
import { InstallRequestError } from '@clara/adapter-install'
import {
  encodeHarnessPairingCode,
  HARNESS_PAIRING_CODE_PREFIX,
  PROTOCOL_VERSION,
} from '@clara/shared-types'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies, HarnessControlSource } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import {
  HostActionService,
  type HostCommandResult,
  type HostCommandRunner,
} from '../src/host/actions.ts'
import { PanelControlError } from '../src/panel/controls.ts'
import type { InstallService } from '../src/panel/install-service.ts'

const AUTH = { authorization: 'Bearer secret' }
const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-phase4-api-'))
  tempDirs.push(dir)
  return dir
}

function createTestApi(extra: Partial<ApiDependencies> = {}) {
  const deps: ApiDependencies = {
    harness: {
      configured: false,
      generation: 1,
      list: () => [],
      listAll: () => [],
      lastError: undefined,
    } as unknown as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
    ...extra,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}, authorized = true): Request {
  const headers = new Headers(init.headers)
  if (authorized && !headers.has('authorization')) {
    headers.set('authorization', AUTH.authorization)
  }
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

function jsonRequest(path: string, method: string, value?: unknown): Request {
  return request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  })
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

type FakeInstall = {
  started: AdapterInstallJobInput[]
  cancelledJobs: string[]
  jobs: Map<string, AdapterInstallJob>
  startError?: Error
  refreshes: boolean[]
  info: (force?: boolean) => Promise<unknown>
  targets: () => Promise<unknown>
  start: (input: AdapterInstallJobInput) => Promise<AdapterInstallJob>
  job: (id: string) => AdapterInstallJob | undefined
  cancel: (id: string) => boolean
}

function fakeInstall(): FakeInstall {
  const started: AdapterInstallJobInput[] = []
  const cancelledJobs: string[] = []
  const jobs = new Map<string, AdapterInstallJob>()
  const refreshes: boolean[] = []
  let sequence = 0
  const install = {
    started,
    cancelledJobs,
    jobs,
    refreshes,
    startError: undefined as Error | undefined,
    info: async (force = false) => {
      refreshes.push(force)
      return {
        enabled: true,
        available: true,
        registry: {
          provider: 'clara' as const,
          checkedAt: new Date(0).toISOString(),
          sources: [],
          entries: [],
        },
      }
    },
    targets: async () => ({
      ssh: {
        available: true,
        hosts: [{ alias: 'build-box', hostname: 'build.example', user: 'dev' }],
      },
      docker: { available: false, reason: 'Docker unavailable', containers: [] },
    }),
    harnesses: async () => [
      { kind: 'claude', installed: true, version: '2.1.325' },
      { kind: 'pi', installed: false },
    ],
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
    job: (id: string) => jobs.get(id),
    cancel: (id: string) => {
      cancelledJobs.push(id)
      const job = jobs.get(id)
      if (!job || job.state !== 'running') return false
      jobs.set(id, { ...job, state: 'cancelled' })
      return true
    },
  } as unknown as FakeInstall
  return install
}

function harnessControl(calls: string[]): HarnessControlSource {
  const mutation = (): PanelHarnessMutationResponse => ({
    harnesses: [],
    harness: { configured: true, paired: 0, online: 0, desired: true, effective: true },
  })
  const test: PanelHarnessTestResult = {
    ok: true,
    code: 'ok',
    latencyMs: 1,
    checkedAt: new Date(0).toISOString(),
  }
  const update: PanelHarnessUpdateResult = { from: '0.1.0', to: '0.2.0' }
  return {
    testHarness: async (id) => {
      calls.push(`test:${id}`)
      return test
    },
    updateHarness: async (id) => {
      calls.push(`update:${id}`)
      return update
    },
    harnessRunner: async (id) => {
      calls.push(`runner:${id}`)
      return { state: 'running', enabled: true, pid: 42, workspaces: ['/work/app'] }
    },
    harnessRunnerAction: async (id, action) => {
      calls.push(`runner:${id}:${action}`)
      return {
        state: action === 'stop' ? 'stopped' : 'running',
        enabled: action === 'start',
        workspaces: [],
      }
    },
    harnessRunnerDetails: async (id) => {
      calls.push(`runner:${id}:details`)
      return runnerDetails()
    },
    stopHarnessRunnerWorkspace: async (id, workspace) => {
      calls.push(`runner:${id}:stop:${workspace}`)
      return runnerDetails()
    },
    harnessRunnerLogs: async (id, tail) => {
      calls.push(`runner:${id}:logs:${tail}`)
      return { path: '/tmp/runner.log', lines: [], truncated: false }
    },
    setHarnessOfflineAlerts: async (id, enabled) => {
      calls.push(`alerts:${id}:${enabled}`)
      return mutation()
    },
    forgetHarness: async (id) => {
      calls.push(`forget:${id}`)
      if (id === 'missing') {
        throw new PanelControlError(404, 'harness_not_found', 'That harness no longer exists')
      }
      return mutation()
    },
    deleteHarness: async (id) => {
      calls.push(`delete:${id}`)
      return mutation()
    },
  }
}

describe('Phase 4 install, harness, and orchestration hub APIs', () => {
  it('serves install info and targets and validates refresh', async () => {
    const install = fakeInstall()
    const app = createTestApi({ install: () => install as unknown as InstallService })

    const info = await app.fetch(request('/v1/install'))
    expect(info.status).toBe(200)
    expect(claraInstallInfoSchema.parse(await info.json())).toMatchObject({ available: true })

    const refreshed = await app.fetch(request('/v1/install?refresh=true'))
    expect(refreshed.status).toBe(200)
    expect(install.refreshes).toEqual([false, true])

    const invalid = await app.fetch(request('/v1/install?refresh=maybe'))
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_query' } })

    const targets = await app.fetch(request('/v1/install/targets'))
    expect(targets.status).toBe(200)
    expect(await targets.json()).toMatchObject({
      ssh: { hosts: [{ alias: 'build-box', hostname: 'build.example', user: 'dev' }] },
      docker: { available: false },
    })
  })

  it('reports the harnesses on the hub machine', async () => {
    const app = createTestApi({ install: () => fakeInstall() as unknown as InstallService })
    const response = await app.fetch(request('/v1/install/harnesses'))
    expect(response.status).toBe(200)
    expect(claraInstallHarnessesSchema.parse(await response.json())).toEqual({
      harnesses: [
        { kind: 'claude', installed: true, version: '2.1.325' },
        { kind: 'pi', installed: false },
      ],
    })
  })

  it('starts, reads, and cancels adapter install jobs', async () => {
    const install = fakeInstall()
    const cancelledPairings: string[] = []
    const app = createTestApi({
      install: () => install as unknown as InstallService,
      access: {
        cancelAdapterPairing: async (id) => {
          cancelledPairings.push(id)
        },
      },
    })

    const created = await app.fetch(
      jsonRequest('/v1/install/jobs', 'POST', {
        kind: 'opencode',
        method: 'local',
        pairingCode: pairingCode(),
        opencodeUrl: 'http://127.0.0.1:4096/',
        registryId: ' dev ',
      })
    )
    expect(created.status).toBe(200)
    const job = (await created.json()) as AdapterInstallJob
    expect(job).toMatchObject({ id: 'job-1', state: 'running' })
    expect(install.started[0]).toMatchObject({ registryId: 'dev', kind: 'opencode' })

    const read = await app.fetch(request(`/v1/install/jobs/${job.id}`))
    expect(read.status).toBe(200)
    expect(await read.json()).toEqual(job)

    const missing = await app.fetch(request('/v1/install/jobs/missing'))
    expect(missing.status).toBe(404)

    const cancelled = await app.fetch(request(`/v1/install/jobs/${job.id}`, { method: 'DELETE' }))
    expect(cancelled.status).toBe(200)
    expect(await cancelled.json()).toEqual({ ok: true })
    expect(install.cancelledJobs).toEqual([job.id])

    const again = await app.fetch(request(`/v1/install/jobs/${job.id}`, { method: 'DELETE' }))
    expect(again.status).toBe(404)
    expect(cancelledPairings).toEqual([])
  })

  it('rejects invalid install job inputs and cancels the pairing on start failure', async () => {
    const install = fakeInstall()
    const cancelled: string[] = []
    const app = createTestApi({
      install: () => install as unknown as InstallService,
      access: {
        cancelAdapterPairing: async (id) => {
          cancelled.push(id)
        },
      },
    })
    const cases: Array<{ body: Record<string, unknown>; status: number; code: string }> = [
      {
        body: { kind: 'opencode', method: 'local', pairingCode: pairingCode(), manifest: {} },
        status: 400,
        code: 'invalid_body',
      },
      {
        body: { kind: 'opencode', method: 'carrier-pigeon', pairingCode: pairingCode() },
        status: 400,
        code: 'invalid_body',
      },
      {
        body: { kind: 'bad kind', method: 'local', pairingCode: pairingCode() },
        status: 400,
        code: 'invalid_kind',
      },
      {
        body: { kind: 'opencode', method: 'local', pairingCode: 'not-a-code' },
        status: 400,
        code: 'invalid_pairing_code',
      },
      {
        body: { kind: 'opencode', method: 'ssh', pairingCode: pairingCode() },
        status: 400,
        code: 'invalid_ssh_target',
      },
      {
        body: {
          kind: 'opencode',
          method: 'ssh',
          pairingCode: pairingCode(),
          host: { hostname: 'build.example', port: 0 },
        },
        status: 400,
        code: 'invalid_ssh_target',
      },
      {
        body: { kind: 'opencode', method: 'docker', pairingCode: pairingCode() },
        status: 400,
        code: 'invalid_container',
      },
      {
        body: {
          kind: 'opencode',
          method: 'local',
          pairingCode: pairingCode(),
          opencodeUrl: 'file:///tmp/opencode',
        },
        status: 400,
        code: 'invalid_opencode_url',
      },
    ]
    for (const testCase of cases) {
      const response = await app.fetch(jsonRequest('/v1/install/jobs', 'POST', testCase.body))
      expect(response.status, JSON.stringify(testCase.body)).toBe(testCase.status)
      expect(await response.json()).toMatchObject({ error: { code: testCase.code } })
    }
    expect(install.started).toHaveLength(0)

    install.startError = new InstallRequestError(
      400,
      'invalid_ssh_target',
      'Enter a valid SSH hostname or IP'
    )
    const failed = await app.fetch(
      jsonRequest('/v1/install/jobs', 'POST', {
        kind: 'opencode',
        method: 'ssh',
        pairingCode: pairingCode(),
        host: { alias: 'build-box' },
      })
    )
    expect(failed.status).toBe(400)
    expect(await failed.json()).toEqual({
      error: { code: 'invalid_ssh_target', message: 'Enter a valid SSH hostname or IP' },
    })
    expect(cancelled).toEqual(['enroll-1'])
    expect(
      claraAdapterInstallJobInputSchema.safeParse({
        kind: 'opencode',
        method: 'ssh',
        pairingCode: pairingCode(),
        host: { alias: 'build-box' },
      }).success
    ).toBe(true)
  })

  it('routes harness management actions and maps control errors', async () => {
    const calls: string[] = []
    const app = createTestApi({ harnessControl: () => harnessControl(calls) })

    const tested = await app.fetch(jsonRequest('/v1/harnesses/h1/test', 'POST'))
    expect(tested.status).toBe(200)
    expect(await tested.json()).toMatchObject({ ok: true, code: 'ok' })

    const updated = await app.fetch(jsonRequest('/v1/harnesses/h1/update', 'POST'))
    expect(updated.status).toBe(200)
    expect(await updated.json()).toEqual({ from: '0.1.0', to: '0.2.0' })

    const runner = await app.fetch(request('/v1/harnesses/h1/runner'))
    expect(runner.status).toBe(200)
    expect(await runner.json()).toMatchObject({ state: 'running', pid: 42 })

    const stopped = await app.fetch(jsonRequest('/v1/harnesses/h1/runner/stop', 'POST'))
    expect(stopped.status).toBe(200)
    expect(await stopped.json()).toMatchObject({ state: 'stopped', enabled: false })

    const details = await app.fetch(request('/v1/harnesses/h1/runner/details'))
    expect(await details.json()).toMatchObject({ machine: 'build-box' })
    const runnerLogs = await app.fetch(request('/v1/harnesses/h1/runner/logs?tail=5'))
    expect(runnerLogs.status).toBe(200)
    expect((await app.fetch(request('/v1/harnesses/h1/runner/logs?tail=0'))).status).toBe(400)
    const workspacePath = '/v1/harnesses/h1/runner/workspaces/stop'
    const oneStopped = await app.fetch(
      jsonRequest(workspacePath, 'POST', { workspace: '/work/app' })
    )
    expect(oneStopped.status).toBe(200)
    expect((await app.fetch(jsonRequest(workspacePath, 'POST', {}))).status).toBe(400)

    const badAction = await app.fetch(jsonRequest('/v1/harnesses/h1/runner/restart', 'POST'))
    expect(badAction.status).toBe(400)

    const alerts = await app.fetch(
      jsonRequest('/v1/harnesses/h1/offline-alerts', 'POST', { enabled: false })
    )
    expect(alerts.status).toBe(200)
    expect(claraHarnessMutationResponseSchema.parse(await alerts.json())).toMatchObject({
      harness: { configured: true },
    })

    const invalid = await app.fetch(
      jsonRequest('/v1/harnesses/h1/offline-alerts', 'POST', { enabled: 'no' })
    )
    expect(invalid.status).toBe(400)

    const forgotten = await app.fetch(jsonRequest('/v1/harnesses/h1/forget', 'POST'))
    expect(forgotten.status).toBe(200)
    const deleted = await app.fetch(request('/v1/harnesses/h1', { method: 'DELETE' }))
    expect(deleted.status).toBe(200)

    const missing = await app.fetch(jsonRequest('/v1/harnesses/missing/forget', 'POST'))
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({ error: { code: 'harness_not_found' } })
    expect(calls).toEqual([
      'test:h1',
      'update:h1',
      'runner:h1',
      'runner:h1:stop',
      'runner:h1:details',
      'runner:h1:logs:5',
      'runner:h1:stop:/work/app',
      'alerts:h1:false',
      'forget:h1',
      'delete:h1',
      'forget:missing',
    ])
  })

  it('reads and updates orchestration state', async () => {
    let state: PanelOrchestrationControl = {
      desired: false,
      effective: false,
      state: 'stopped',
      url: 'http://127.0.0.1:8789',
    }
    const updates: boolean[] = []
    const app = createTestApi({
      orchestration: () => ({
        read: () => state,
        update: async (enabled) => {
          updates.push(enabled)
          state = {
            desired: enabled,
            effective: enabled,
            state: enabled ? 'local' : 'stopped',
            url: state.url,
          }
          return state
        },
      }),
    })

    const read = await app.fetch(request('/v1/orchestration'))
    expect(read.status).toBe(200)
    expect(await read.json()).toMatchObject({ orchestration: { desired: false } })

    const update = await app.fetch(jsonRequest('/v1/orchestration', 'PUT', { enabled: true }))
    expect(update.status).toBe(200)
    expect(await update.json()).toMatchObject({
      orchestration: { desired: true, effective: true, state: 'local' },
    })
    expect(updates).toEqual([true])

    const invalid = await app.fetch(jsonRequest('/v1/orchestration', 'PUT', { enabled: 'yes' }))
    expect(invalid.status).toBe(400)
    const unknown = await app.fetch(
      jsonRequest('/v1/orchestration', 'PUT', { enabled: true, extra: true })
    )
    expect(unknown.status).toBe(400)
    expect(updates).toEqual([true])
  })

  it('rejects anonymous requests and keeps SSH retirement in the hub API', async () => {
    const app = createTestApi()
    const anonymous = await app.fetch(request('/v1/orchestration', {}, false))
    expect(anonymous.status).toBe(401)
    const unavailable = await app.fetch(request('/v1/orchestration'))
    expect(unavailable.status).toBe(503)
  })
})

function outputs() {
  const now = new Date(0).toISOString()
  const service = {
    name: 'engine' as const,
    desired: true,
    observed: 'running' as const,
    state: 'running' as const,
    reachable: true,
    url: 'http://127.0.0.1:8789',
    port: 8789,
    pid: 123,
    restarts: 0,
    managed: true,
    protocol: 2,
    expectedProtocol: 2,
    version: '0.1.0',
    actualVersion: '0.1.0',
    expectedVersion: '0.1.0',
    drift: false,
  }
  const hub = {
    ...service,
    name: 'hub' as const,
    url: 'http://127.0.0.1:8788',
    port: 8788,
  }
  return {
    services: {
      schemaVersion: 1 as const,
      generatedAt: now,
      version: '0.1.0',
      role: 'hub' as const,
      hub,
      services: [hub, service],
    },
    runner: {
      engine: { url: 'http://127.0.0.1:8789', reachable: true, error: null },
      hub: { enabled: true, base: '/home/work', wanted: [] },
      managers: { supervisorPid: 10, managerPid: null },
      device: {
        managed: null,
        lock: null,
        consumers: [],
        desired: [],
        disabled: [],
        log: '/tmp/runner.log',
      },
      runners: [],
    },
  }
}

function runnerDetails(): ClaraHarnessRunnerDetails {
  return {
    machine: 'build-box',
    engine: { url: 'http://127.0.0.1:8789', reachable: true, error: null },
    device: {
      managed: null,
      lock: null,
      consumers: [],
      desired: [],
      disabled: [],
      log: '/tmp/runner.log',
    },
    runners: [],
  }
}

function hostService(dirs: { configDir: string; dataDir: string }, calls: string[]) {
  const fixture = outputs()
  const runner: HostCommandRunner = async (args): Promise<HostCommandResult> => {
    calls.push(args.join(' '))
    if (args[0] === 'services' && args[1] === 'status') {
      return { code: 0, signal: null, stdout: JSON.stringify(fixture.services), stderr: '' }
    }
    if (args[0] === 'services' && args[2] === 'start') {
      return { code: 0, signal: null, stdout: '', stderr: '' }
    }
    if (args[0] === 'services' && args[2] === 'stop') {
      return { code: 1, signal: null, stdout: '', stderr: 'error: engine did not stop\n' }
    }
    if (args[0] === 'runners' && args[1] === 'status') {
      return { code: 0, signal: null, stdout: JSON.stringify(fixture.runner), stderr: '' }
    }
    if (
      args[0] === 'runners' &&
      (args[1] === 'start' || args[1] === 'stop' || args[1] === 'restart')
    ) {
      return { code: 0, signal: null, stdout: '', stderr: '' }
    }
    if (args[0] === 'interfaces') {
      return { code: 0, signal: null, stdout: '', stderr: '' }
    }
    if (args[0] === 'adapters') {
      if (args[1] === 'missing') {
        return {
          code: 1,
          signal: null,
          stdout: '',
          stderr: 'first line\nerror: missing adapter is not installed\n',
        }
      }
      return { code: 0, signal: null, stdout: '', stderr: '' }
    }
    return { code: 1, signal: null, stdout: '', stderr: 'unexpected command' }
  }
  return new HostActionService({ ...dirs, runner, command: 'clara' })
}

describe('Phase 4 host service, interface, and runner APIs', () => {
  it('serves service status, controls, and bounded logs through the host action service', async () => {
    const dir = tempDir()
    const dirs = { configDir: join(dir, 'config'), dataDir: join(dir, 'data') }
    mkdirSync(join(dirs.dataDir, 'logs'), { recursive: true })
    writeFileSync(join(dirs.dataDir, 'logs', 'engine.log'), 'one\ntwo\nthree\n')
    writeFileSync(join(dirs.dataDir, 'logs', 'voice.log'), 'voice ready\n')
    const calls: string[] = []
    const host = hostService(dirs, calls)
    const app = createTestApi({ hostActions: () => host })

    const listed = await app.fetch(request('/v1/services'))
    expect(listed.status).toBe(200)
    expect(claraServicesResponseSchema.parse(await listed.json())).toMatchObject({
      role: 'hub',
      services: [{ name: 'hub' }, { name: 'engine', desired: true }],
    })

    const started = await app.fetch(request('/v1/services/engine/start', { method: 'POST' }))
    expect(started.status).toBe(200)
    expect(calls).toContain('services engine start')
    expect(calls.at(-1)).toBe('services status --json')

    const failed = await app.fetch(request('/v1/services/engine/stop', { method: 'POST' }))
    expect(failed.status).toBe(502)
    expect(await failed.json()).toMatchObject({
      error: { code: 'host_action_failed', message: 'engine did not stop' },
    })

    const logs = await app.fetch(request('/v1/services/engine/logs?tail=2'))
    expect(logs.status).toBe(200)
    expect(await logs.json()).toMatchObject({
      name: 'engine',
      lines: ['two', 'three'],
      truncated: true,
    })

    const badTail = await app.fetch(request('/v1/services/engine/logs?tail=0'))
    expect(badTail.status).toBe(400)
    const missingLog = await app.fetch(request('/v1/services/lab/logs'))
    expect(missingLog.status).toBe(404)
    const voiceStarted = await app.fetch(request('/v1/services/voice/start', { method: 'POST' }))
    expect(voiceStarted.status).toBe(200)
    expect(calls).toContain('services voice start')
    const voiceLogs = await app.fetch(request('/v1/services/voice/logs'))
    expect(voiceLogs.status).toBe(200)
    expect(await voiceLogs.json()).toMatchObject({
      name: 'voice',
      lines: ['voice ready'],
    })
    const hubControl = await app.fetch(request('/v1/services/hub/start', { method: 'POST' }))
    expect(hubControl.status).toBe(400)
  })

  it('reads interface status and runs validated host interface actions', async () => {
    const dir = tempDir()
    const dirs = { configDir: join(dir, 'config'), dataDir: join(dir, 'data') }
    mkdirSync(dirs.configDir, { recursive: true })
    writeFileSync(
      join(dirs.configDir, 'desktop.json'),
      JSON.stringify({
        schemaVersion: 1,
        version: '1.2.3',
        platform: 'linux-x64',
        installedAt: new Date(0).toISOString(),
        path: '/home/user/.local/bin/clara-desktop',
        type: 'appimage',
      })
    )
    const calls: string[] = []
    const host = hostService(dirs, calls)
    const app = createTestApi({ hostActions: () => host })

    const listed = await app.fetch(request('/v1/interfaces'))
    expect(listed.status).toBe(200)
    expect(claraInterfacesResponseSchema.parse(await listed.json())).toMatchObject({
      interfaces: [
        { kind: 'desktop', installed: true, version: '1.2.3' },
        { kind: 'tui', installed: false },
      ],
    })

    const installed = await app.fetch(
      jsonRequest('/v1/interfaces/tui/install', 'POST', {
        registryId: 'official',
        version: '2.0.0',
      })
    )
    expect(installed.status).toBe(200)
    expect(calls).toContain('interfaces tui install --registry official --version 2.0.0')

    const invalid = await app.fetch(
      jsonRequest('/v1/interfaces/tui/uninstall', 'POST', { registryId: 'official' })
    )
    expect(invalid.status).toBe(400)
    expect(invalid.status).toBe(400)
  })

  it('serves runner status, actions, and logs', async () => {
    const dir = tempDir()
    const dirs = { configDir: join(dir, 'config'), dataDir: join(dir, 'data') }
    mkdirSync(join(dirs.dataDir, 'runner-managed'), { recursive: true })
    writeFileSync(join(dirs.dataDir, 'runner-managed', 'runner.log'), 'runner started\n')
    const calls: string[] = []
    const host = hostService(dirs, calls)
    const app = createTestApi({ hostActions: () => host })

    const status = await app.fetch(request('/v1/runners'))
    expect(status.status).toBe(200)
    expect(claraRunnerReportSchema.parse(await status.json())).toMatchObject({
      engine: { reachable: true },
      hub: { enabled: true },
    })

    const started = await app.fetch(
      jsonRequest('/v1/runners/start', 'POST', { workspace: '/tmp/work' })
    )
    expect(started.status).toBe(200)
    expect(calls).toContain('runners start --workspace /tmp/work')

    const restarted = await app.fetch(jsonRequest('/v1/runners/restart', 'POST', {}))
    expect(restarted.status).toBe(200)

    const badWorkspace = await app.fetch(jsonRequest('/v1/runners/start', 'POST', { extra: true }))
    expect(badWorkspace.status).toBe(400)

    const logs = await app.fetch(request('/v1/runners/logs?tail=1'))
    expect(logs.status).toBe(200)
    expect(await logs.json()).toMatchObject({
      lines: ['runner started'],
      truncated: false,
    })
  })

  it('starts and stops host adapters through the allowlisted CLI', async () => {
    const dir = tempDir()
    const dirs = { configDir: join(dir, 'config'), dataDir: join(dir, 'data') }
    const calls: string[] = []
    const host = hostService(dirs, calls)
    const app = createTestApi({ hostActions: () => host })

    const started = await app.fetch(request('/v1/adapters/opencode/start', { method: 'POST' }))
    expect(started.status).toBe(200)
    expect(claraHostAdapterActionResponseSchema.parse(await started.json())).toEqual({ ok: true })
    expect(calls.at(-1)).toBe('adapters opencode start')

    const stopped = await app.fetch(request('/v1/adapters/claude/stop', { method: 'POST' }))
    expect(stopped.status).toBe(200)
    expect(await stopped.json()).toEqual({ ok: true })
    expect(calls.at(-1)).toBe('adapters claude stop')

    const invalidKind = await app.fetch(request('/v1/adapters/bad.kind/start', { method: 'POST' }))
    expect(invalidKind.status).toBe(400)
    expect(await invalidKind.json()).toMatchObject({ error: { code: 'invalid_kind' } })

    const invalidAction = await app.fetch(
      request('/v1/adapters/opencode/restart', { method: 'POST' })
    )
    expect(invalidAction.status).toBe(400)
    expect(await invalidAction.json()).toMatchObject({ error: { code: 'bad_request' } })

    const failed = await app.fetch(request('/v1/adapters/missing/start', { method: 'POST' }))
    expect(failed.status).toBe(502)
    expect(await failed.json()).toEqual({
      error: { code: 'host_action_failed', message: 'missing adapter is not installed' },
    })
  })

  it('maps unavailable host commands to 503', async () => {
    const dir = tempDir()
    const runner: HostCommandRunner = async () => ({
      code: null,
      signal: null,
      stdout: '',
      stderr: '',
      error: 'ENOENT',
    })
    const host = new HostActionService({
      configDir: join(dir, 'config'),
      dataDir: join(dir, 'data'),
      runner,
      command: 'clara',
    })
    const app = createTestApi({ hostActions: () => host })
    const response = await app.fetch(request('/v1/services'))
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: { code: 'host_command_unavailable' } })
    const adapter = await app.fetch(request('/v1/adapters/opencode/start', { method: 'POST' }))
    expect(adapter.status).toBe(503)
    expect(await adapter.json()).toMatchObject({ error: { code: 'host_command_unavailable' } })
  })
})

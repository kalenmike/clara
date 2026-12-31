import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { JobRunnerError } from '../src/jobs.mjs'
import { RegistryError } from '../src/registry.mjs'
import { createDevConsoleServer } from '../src/server.mjs'
import { commandDisplay } from '../src/process.mjs'
import { TerminalOpenError } from '../src/terminal.mjs'
import { fakeSpawn, waitFor } from './helpers.mjs'

const servers = []
const tempDirs = []

afterEach(async () => {
  for (const entry of servers.splice(0)) await entry.server.close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makePublicDir() {
  const dir = mkdtempSync(join(tmpdir(), 'clara-dev-public-'))
  tempDirs.push(dir)
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><title>Clara Dev</title><h1>Clara Dev</h1>'
  )
  writeFileSync(join(dir, 'app.js'), 'export const ready = true\n')
  return dir
}

function makeHarness({ spawnImpl = fakeSpawn(() => ({ code: 0, stdout: '' })) } = {}) {
  let active = null
  let counter = 0
  const jobs = []
  const startCalls = []
  const registryStartCalls = []
  let registryStopCalls = 0
  let releaseRefreshCalls = 0
  let storageRefreshCalls = 0
  let registry = {
    url: 'http://127.0.0.1:8799/v1',
    configPath: '/tmp/config.json',
    storeDir: '/tmp/store',
    storeExists: true,
    storeUpdatedAt: null,
    serving: false,
    managed: false,
    state: 'stopped',
    pid: null,
    startedAt: null,
    lastExit: null,
    logs: [],
  }
  const now = () => Date.parse('2026-12-31T09:00:00Z')

  const publicJob = (job) => ({ ...job })
  const summary = (job) => ({
    id: job.id,
    actionID: job.actionID,
    label: job.label,
    status: job.status,
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    durationMs: job.durationMs,
    exitCode: job.exitCode,
    cancellable: job.cancellable,
    effect: job.effect,
  })

  const runner = {
    onChange: null,
    get active() {
      return active ? summary(active) : null
    },
    hasActive: () => active !== null,
    recent: () => jobs.slice(0, 10).map(summary),
    start(spec, meta) {
      if (active) throw new JobRunnerError('busy', 'busy')
      counter += 1
      startCalls.push({ spec, meta })
      active = {
        id: `job-${counter}`,
        actionID: meta.actionID,
        label: meta.label,
        status: 'running',
        startedAt: '2026-12-31T09:00:00.000Z',
        endedAt: null,
        durationMs: 0,
        exitCode: null,
        signal: null,
        cancellable: meta.cancellable,
        cancelling: false,
        effect: meta.effect,
        command: commandDisplay(spec),
        output: '',
      }
      jobs.unshift(active)
      this.onChange?.(publicJob(active))
      return publicJob(active)
    },
    get(id) {
      const job = jobs.find((entry) => entry.id === id)
      return job ? publicJob(job) : null
    },
    cancel(id) {
      if (!active || active.id !== id) throw new JobRunnerError('not running', 'not_running')
      if (!active.cancellable) throw new JobRunnerError('cannot cancel', 'not_cancellable')
      active.status = 'cancelled'
      active.endedAt = '2026-12-31T09:00:01.000Z'
      active.durationMs = 1_000
      const done = active
      active = null
      this.onChange?.(publicJob(done))
      return publicJob(done)
    },
    finishActive(status = 'succeeded', output = 'done') {
      if (!active) throw new Error('No active job')
      active.status = status
      active.endCode = status === 'succeeded' ? 0 : 1
      active.exitCode = status === 'succeeded' ? 0 : 1
      active.output = output
      active.endedAt = '2026-12-31T09:00:02.000Z'
      active.durationMs = 2_000
      const done = active
      active = null
      this.onChange?.(publicJob(done))
      return publicJob(done)
    },
    async shutdown() {},
  }

  const registryService = {
    onChange: null,
    async snapshot() {
      return registry
    },
    async start(spec) {
      registryStartCalls.push(spec)
      registry = { ...registry, state: 'starting', managed: true, pid: 5000, serving: false }
      this.onChange?.()
      return registry
    },
    async stop() {
      registryStopCalls += 1
      if (!registry.managed) {
        throw new RegistryError('registry is external', 'registry_external')
      }
      registry = { ...registry, state: 'stopped', managed: false, pid: null, serving: false }
      this.onChange?.()
      return registry
    },
    async shutdown() {},
  }

  const releaseCache = {
    onChange: null,
    snapshot: () => ({ state: 'ready', artifacts: [] }),
    async refresh() {
      releaseRefreshCalls += 1
      return { state: 'loading' }
    },
  }

  const storageCache = {
    onChange: null,
    snapshot: () => ({
      state: 'ready',
      checkedAt: '2026-12-31T09:00:00.000Z',
      totalBytes: 0,
      totalFiles: 0,
      locations: [],
    }),
    async refresh() {
      storageRefreshCalls += 1
      return { state: 'loading' }
    },
    shutdown() {},
  }

  const baseState = {
    checkout: {
      name: 'clara',
      root: '/repo',
      branch: 'main',
      commit: 'abc1234',
      subject: 'test',
      dirty: false,
      files: [],
      upstream: null,
    },
    clara: { installed: true, services: [] },
    versions: { local: [], installed: [] },
  }

  return {
    runner,
    registry: registryService,
    releaseCache,
    storageCache,
    spawnImpl,
    startCalls,
    registryStartCalls,
    get registryStopCalls() {
      return registryStopCalls
    },
    get releaseRefreshCalls() {
      return releaseRefreshCalls
    },
    get storageRefreshCalls() {
      return storageRefreshCalls
    },
    collectStateImpl: async ({ registrySnapshot, releaseSnapshot, storageSnapshot, activity }) => ({
      schemaVersion: 1,
      generatedAt: '2026-12-31T09:00:00.000Z',
      platform: 'linux',
      ...baseState,
      releases: releaseSnapshot,
      storage: storageSnapshot,
      registry: await registrySnapshot,
      activity,
    }),
  }
}

async function startServer(harness = makeHarness()) {
  const entry = createDevConsoleServer({
    root: process.cwd(),
    port: 0,
    token: 'test-token',
    platform: 'linux',
    publicDir: makePublicDir(),
    now: () => Date.parse('2026-12-31T09:00:00Z'),
    refreshMs: 50,
    stateIntervalMs: 0,
    releaseIntervalMs: 0,
    ...harness,
  })
  servers.push(entry)
  await entry.listen()
  return { console: entry, harness, base: entry.url }
}

function api(consoleServer, path, { method = 'GET', body, authorized = true, headers = {} } = {}) {
  return fetch(`${consoleServer.url}${path}`, {
    method,
    headers: {
      ...(authorized ? { 'x-clara-dev-token': consoleServer.token } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
}

function rawRequest(consoleServer, path, headers) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, consoleServer.url)
    const request = httpRequest(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers,
      },
      (response) => {
        response.resume()
        resolve(response.statusCode)
      }
    )
    request.on('error', reject)
    request.end()
  })
}

describe('dev console HTTP surface', () => {
  it('serves the page and protects API routes by host, origin, and token', async () => {
    const { console: entry } = await startServer()
    const page = await fetch(`${entry.url}/`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('Clara Dev')
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'")
    expect(page.headers.get('cache-control')).toBe('no-store')

    const bootstrap = await api(entry, '/api/bootstrap', { authorized: false })
    expect(bootstrap.status).toBe(200)
    expect(await bootstrap.json()).toMatchObject({
      token: 'test-token',
      refreshMs: 50,
      server: { port: Number(new URL(entry.url).port) },
    })

    expect((await api(entry, '/api/state', { authorized: false })).status).toBe(401)
    expect(
      (await api(entry, '/api/state', { headers: { 'x-clara-dev-token': 'wrong' } })).status
    ).toBe(401)
    const state = await api(entry, '/api/state')
    expect(state.status).toBe(200)
    expect(await state.json()).toMatchObject({
      checkout: { branch: 'main' },
      registry: { state: 'stopped' },
      activity: { active: null },
    })

    expect(
      await rawRequest(entry, '/api/state', {
        Host: 'attacker.example',
        'x-clara-dev-token': 'test-token',
      })
    ).toBe(403)
    expect(
      (
        await api(entry, '/api/actions/clara.start/run', {
          method: 'POST',
          body: { params: {} },
          headers: { origin: 'http://attacker.example' },
        })
      ).status
    ).toBe(403)
    expect((await api(entry, '/..%2fpackage.json')).status).toBe(403)
    expect((await api(entry, '/api/nope')).status).toBe(404)
  })

  it('opens a terminal only through the authenticated same-origin POST', async () => {
    const calls = []
    const { console: entry } = await startServer({
      ...makeHarness(),
      openTerminalImpl: async (options) => {
        calls.push(options)
        return { command: 'my-term', args: [], configured: true }
      },
    })
    expect(
      (await api(entry, '/api/terminal/open', { method: 'POST', authorized: false })).status
    ).toBe(401)
    expect(
      (
        await api(entry, '/api/terminal/open', {
          method: 'POST',
          headers: { origin: 'http://attacker.example' },
        })
      ).status
    ).toBe(403)
    expect((await api(entry, '/api/terminal/open')).status).toBe(404)

    const response = await api(entry, '/api/terminal/open', { method: 'POST' })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      opened: true,
      command: 'my-term',
      configured: true,
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].root).toBe(process.cwd())
  })

  it('reports an unavailable terminal as a service error', async () => {
    const { console: entry } = await startServer({
      ...makeHarness(),
      openTerminalImpl: async () => {
        throw new TerminalOpenError('No terminal could be opened. Set $TERMINAL.')
      },
    })
    const response = await api(entry, '/api/terminal/open', { method: 'POST' })
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      error: { code: 'terminal_unavailable', message: expect.stringContaining('$TERMINAL') },
    })
  })

  it('requires a matching preview before confirmed actions and consumes it once', async () => {
    const { console: entry, harness } = await startServer()
    const previewResponse = await api(entry, '/api/actions/check.all/preview', {
      method: 'POST',
      body: { params: {} },
    })
    expect(previewResponse.status).toBe(200)
    const preview = await previewResponse.json()
    expect(preview.command).toBe('pnpm check')
    expect(preview.effects).toContain('typecheck')

    const missing = await api(entry, '/api/actions/check.all/run', {
      method: 'POST',
      body: { params: {} },
    })
    expect(missing.status).toBe(409)
    expect((await missing.json()).error.code).toBe('preview_required')

    const mismatch = await api(entry, '/api/actions/clara.restart/run', {
      method: 'POST',
      body: { params: {}, previewID: preview.previewID },
    })
    expect(mismatch.status).toBe(409)

    const run = await api(entry, '/api/actions/check.all/run', {
      method: 'POST',
      body: { params: {}, previewID: preview.previewID },
    })
    expect(run.status).toBe(202)
    expect(await run.json()).toMatchObject({
      kind: 'job',
      job: { actionID: 'check.all', status: 'running', command: 'pnpm check' },
    })
    expect(harness.startCalls).toHaveLength(1)

    const busy = await api(entry, '/api/actions/check.typecheck/run', {
      method: 'POST',
      body: { params: {} },
    })
    expect(busy.status).toBe(409)
    expect((await busy.json()).error.code).toBe('busy')

    const cancelled = await api(entry, '/api/jobs/job-1/cancel', { method: 'POST' })
    expect(cancelled.status).toBe(200)
    expect((await cancelled.json()).job.status).toBe('cancelled')

    const reused = await api(entry, '/api/actions/check.all/run', {
      method: 'POST',
      body: { params: {}, previewID: preview.previewID },
    })
    expect(reused.status).toBe(409)
    expect((await reused.json()).error.message).toMatch(/already used/)
  })

  it('runs a release dry-run and returns its output in the preview', async () => {
    const spawnImpl = fakeSpawn(({ command, args }) => {
      expect(command).toBe('pnpm')
      expect(args).toContain('--dry-run')
      return { code: 0, stdout: 'Would run:\n  git tag -a v0.2.0\n' }
    })
    const harness = makeHarness({ spawnImpl })
    const { console: entry } = await startServer(harness)
    const previewResponse = await api(entry, '/api/actions/release.create/preview', {
      method: 'POST',
      body: { params: { channel: 'cli', bump: 'minor', version: '' } },
    })
    expect(previewResponse.status).toBe(200)
    const preview = await previewResponse.json()
    expect(preview.command).toBe('pnpm task release cli minor')
    expect(preview.output).toContain('git tag')
    expect(preview.warning).toContain('production')
    expect(spawnImpl.calls.some((call) => call.args.includes('--dry-run'))).toBe(true)

    const run = await api(entry, '/api/actions/release.create/run', {
      method: 'POST',
      body: {
        params: { channel: 'cli', bump: 'minor', version: '' },
        previewID: preview.previewID,
      },
    })
    expect(run.status).toBe(202)
    const started = await run.json()
    expect(started.job.command).toBe('pnpm task release cli minor')
    expect(harness.startCalls.at(-1).spec.args).not.toContain('--dry-run')
  })

  it('returns failed dry-run output without issuing a preview', async () => {
    const spawnImpl = fakeSpawn(() => ({ code: 1, stderr: 'working tree is dirty\n' }))
    const { console: entry } = await startServer(makeHarness({ spawnImpl }))
    const response = await api(entry, '/api/actions/release.registry/preview', {
      method: 'POST',
      body: { params: {} },
    })
    expect(response.status).toBe(422)
    const body = await response.json()
    expect(body.error.code).toBe('preview_failed')
    expect(body.error.output).toContain('working tree is dirty')
  })

  it('runs rebuild and serve as a job, then starts the managed registry', async () => {
    const harness = makeHarness()
    const { console: entry } = await startServer(harness)
    const previewResponse = await api(entry, '/api/actions/registry.startBuild/preview', {
      method: 'POST',
      body: { params: {} },
    })
    expect(previewResponse.status).toBe(200)
    const preview = await previewResponse.json()
    expect(preview).toMatchObject({
      command: 'pnpm task registry --build-only all',
      followUpCommand: 'pnpm task registry',
    })
    expect(preview.effects).toContain('as a job')
    expect(preview.warning).toBeUndefined()
    expect(preview.command).not.toContain('release')

    const run = await api(entry, '/api/actions/registry.startBuild/run', {
      method: 'POST',
      body: { params: {}, previewID: preview.previewID },
    })
    expect(run.status).toBe(202)
    const started = await run.json()
    expect(started).toMatchObject({
      kind: 'job',
      job: {
        actionID: 'registry.startBuild',
        status: 'running',
        cancellable: true,
        command: 'pnpm task registry --build-only all',
      },
    })
    expect(harness.registryStartCalls).toHaveLength(0)

    harness.runner.finishActive('succeeded', 'built\n')
    await waitFor(() => harness.registryStartCalls.length === 1)
    expect(harness.registryStartCalls[0]).toMatchObject({
      command: 'pnpm',
      args: ['task', 'registry'],
    })
    await waitFor(async () => {
      const response = await api(entry, '/api/state')
      const state = await response.json()
      return state.registry.managed ? state : null
    })
  })

  it('does not start the registry when the rebuild fails or is cancelled', async () => {
    const failedHarness = makeHarness()
    const { console: failedEntry } = await startServer(failedHarness)
    const failedPreviewResponse = await api(
      failedEntry,
      '/api/actions/registry.startBuild/preview',
      { method: 'POST', body: { params: {} } }
    )
    const failedPreview = await failedPreviewResponse.json()
    const failedRun = await api(failedEntry, '/api/actions/registry.startBuild/run', {
      method: 'POST',
      body: { params: {}, previewID: failedPreview.previewID },
    })
    expect(failedRun.status).toBe(202)
    failedHarness.runner.finishActive('failed', 'build failed\n')
    expect(failedHarness.registryStartCalls).toHaveLength(0)
    expect(
      (
        await api(failedEntry, '/api/actions/check.typecheck/run', {
          method: 'POST',
          body: { params: {} },
        })
      ).status
    ).toBe(202)

    const cancelledHarness = makeHarness()
    const { console: cancelledEntry } = await startServer(cancelledHarness)
    const cancelledPreviewResponse = await api(
      cancelledEntry,
      '/api/actions/registry.startBuild/preview',
      { method: 'POST', body: { params: {} } }
    )
    const cancelledPreview = await cancelledPreviewResponse.json()
    const cancelledRun = await api(cancelledEntry, '/api/actions/registry.startBuild/run', {
      method: 'POST',
      body: { params: {}, previewID: cancelledPreview.previewID },
    })
    expect(cancelledRun.status).toBe(202)
    const job = await cancelledRun.json()
    const cancel = await api(cancelledEntry, `/api/jobs/${job.job.id}/cancel`, {
      method: 'POST',
    })
    expect(cancel.status).toBe(200)
    expect(cancelledHarness.registryStartCalls).toHaveLength(0)
    expect(
      (
        await api(cancelledEntry, '/api/actions/check.typecheck/run', {
          method: 'POST',
          body: { params: {} },
        })
      ).status
    ).toBe(202)
  })

  it('broadcasts a notice when the follow-up registry start fails', async () => {
    const harness = makeHarness()
    harness.registry.start = async () => {
      throw new RegistryError('No registry config exists.', 'registry_config')
    }
    const { console: entry } = await startServer(harness)
    const controller = new AbortController()
    const stream = await fetch(`${entry.url}/api/events?token=${entry.token}`, {
      signal: controller.signal,
    })
    const reader = stream.body.getReader()
    try {
      const previewResponse = await api(entry, '/api/actions/registry.startBuild/preview', {
        method: 'POST',
        body: { params: {} },
      })
      const preview = await previewResponse.json()
      const run = await api(entry, '/api/actions/registry.startBuild/run', {
        method: 'POST',
        body: { params: {}, previewID: preview.previewID },
      })
      expect(run.status).toBe(202)
      harness.runner.finishActive('succeeded')

      let text = ''
      while (!text.includes('event: notice')) {
        const { value, done } = await reader.read()
        if (done) break
        text += Buffer.from(value).toString('utf8')
      }
      expect(text).toContain('event: notice')
      expect(text).toContain('Could not start registry')
      expect(text).toContain('No registry config exists.')
    } finally {
      controller.abort()
    }

    await waitFor(async () => {
      const response = await api(entry, '/api/actions/check.typecheck/run', {
        method: 'POST',
        body: { params: {} },
      })
      return response.status === 202
    })
  })

  it('keeps the action slot reserved while the rebuild hands off to the registry', async () => {
    const harness = makeHarness()
    let markStarted
    const followUpStarted = new Promise((resolve) => {
      markStarted = resolve
    })
    let release
    const followUpGate = new Promise((resolve) => {
      release = resolve
    })
    const originalStart = harness.registry.start.bind(harness.registry)
    harness.registry.start = async (spec) => {
      markStarted()
      await followUpGate
      return originalStart(spec)
    }
    const { console: entry } = await startServer(harness)
    const previewResponse = await api(entry, '/api/actions/registry.startBuild/preview', {
      method: 'POST',
      body: { params: {} },
    })
    const preview = await previewResponse.json()
    const run = await api(entry, '/api/actions/registry.startBuild/run', {
      method: 'POST',
      body: { params: {}, previewID: preview.previewID },
    })
    expect(run.status).toBe(202)
    harness.runner.finishActive('succeeded')
    await followUpStarted

    const blockedRun = await api(entry, '/api/actions/check.typecheck/run', {
      method: 'POST',
      body: { params: {} },
    })
    expect(blockedRun.status).toBe(409)
    expect((await blockedRun.json()).error.code).toBe('busy')
    expect(
      (
        await api(entry, '/api/actions/check.all/preview', {
          method: 'POST',
          body: { params: {} },
        })
      ).status
    ).toBe(409)

    release()
    await waitFor(() => harness.registryStartCalls.length === 1)
    await waitFor(async () => {
      const response = await api(entry, '/api/state')
      return (await response.json()).registry.managed
    })
    expect(
      (
        await api(entry, '/api/actions/check.typecheck/run', {
          method: 'POST',
          body: { params: {} },
        })
      ).status
    ).toBe(202)
  })

  it('starts and stops the managed registry without holding a job open', async () => {
    const { console: entry, harness } = await startServer()
    const start = await api(entry, '/api/actions/registry.start/run', {
      method: 'POST',
      body: { params: {} },
    })
    expect(start.status).toBe(200)
    expect(await start.json()).toMatchObject({
      kind: 'service',
      serviceID: 'dev-registry',
      registry: { state: 'starting', managed: true },
    })
    expect(harness.registryStartCalls).toHaveLength(1)

    const stop = await api(entry, '/api/actions/registry.stop/run', {
      method: 'POST',
      body: { params: {} },
    })
    expect(stop.status).toBe(200)
    expect((await stop.json()).registry.state).toBe('stopped')
    expect(harness.registryStopCalls).toBe(1)
  })

  it('refreshes cached storage sizes and exposes storage state', async () => {
    const harness = makeHarness()
    const { console: entry } = await startServer(harness)
    expect(harness.storageRefreshCalls).toBeGreaterThanOrEqual(1)

    expect(
      (await api(entry, '/api/storage/refresh', { method: 'POST', authorized: false })).status
    ).toBe(401)
    const before = harness.storageRefreshCalls
    const refresh = await api(entry, '/api/storage/refresh', { method: 'POST' })
    expect(refresh.status).toBe(202)
    expect(await refresh.json()).toEqual({ state: 'loading' })
    expect(harness.storageRefreshCalls).toBeGreaterThan(before)

    const state = await api(entry, '/api/state')
    expect(state.status).toBe(200)
    expect(await state.json()).toMatchObject({
      storage: { state: 'ready', totalBytes: 0, totalFiles: 0, locations: [] },
    })
  })

  it('refreshes release status and streams snapshots over SSE', async () => {
    const { console: entry, harness } = await startServer()
    const refresh = await api(entry, '/api/releases/refresh', { method: 'POST' })
    expect(refresh.status).toBe(202)
    expect(harness.releaseRefreshCalls).toBeGreaterThanOrEqual(1)

    const controller = new AbortController()
    const stream = await fetch(`${entry.url}/api/events?token=${entry.token}`, {
      signal: controller.signal,
    })
    expect(stream.status).toBe(200)
    expect(stream.headers.get('content-type')).toContain('text/event-stream')
    const reader = stream.body.getReader()
    let text = ''
    for (let index = 0; index < 5 && !text.includes('event: snapshot'); index += 1) {
      const { value, done } = await reader.read()
      if (done) break
      text += Buffer.from(value).toString('utf8')
    }
    controller.abort()
    expect(text).toContain('event: snapshot')
    expect(text).toContain('"schemaVersion":1')
  })
})

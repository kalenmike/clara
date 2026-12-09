import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

import { adapterSnapshot } from '../src/lib/rebuild/run.mjs'
import {
  deploymentModes,
  evaluateHealth,
  parseWorktreeList,
  primaryWorktree,
  recoveryPlan,
  restartPlan,
} from '../src/lib/rebuild/plan.mjs'
import {
  canSignal,
  parseFuserPid,
  parseLsofPids,
  parseSsListeners,
  positiveInt,
  probeServer,
  probeWeb,
} from '../src/lib/rebuild/probe.mjs'
import {
  isSnapshotStale,
  migrateState,
  readState,
  tail,
  writeState,
} from '../src/lib/rebuild/state.mjs'

const adapter = {
  opencode: {
    linked: true,
    agentInstalled: true,
    target: '/work/clara/apps/adapters/opencode/plugin',
  },
  mcp: { configured: true, configPath: '/home/user/.config/opencode/opencode.json' },
}

function state(overrides = {}) {
  return {
    schema: 1,
    createdAt: '2026-11-09T00:00:00.000Z',
    root: '/work/clara',
    orchestrator: {
      expected: true,
      healthy: true,
      state: 'local',
      mode: 'local',
      url: 'http://127.0.0.1:8789',
      workspace: '/work/clara',
    },
    lab: {
      expected: true,
      healthy: true,
      state: 'running',
      url: 'http://127.0.0.1:8791',
      port: 8791,
      workspace: '/work/clara',
      orchestrator: 'http://127.0.0.1:8789',
      connected: true,
    },
    server: {
      expected: true,
      healthy: true,
      state: 'running',
      panelPort: 8790,
      localPort: 8788,
      panel: { healthy: true, pid: 120 },
      local: { healthy: true },
    },
    web: {
      expected: true,
      healthy: true,
      state: 'running',
      mode: 'local',
      url: 'http://127.0.0.1:8080',
      port: 8080,
    },
    adapters: adapter,
    ...overrides,
  }
}

function observed(overrides = {}) {
  return {
    orchestrator: {
      expected: true,
      healthy: true,
      state: 'local',
      mode: 'local',
      url: 'http://127.0.0.1:8789',
      workspace: '/work/clara',
    },
    lab: {
      expected: true,
      healthy: true,
      state: 'running',
      url: 'http://127.0.0.1:8791',
      port: 8791,
      workspace: '/work/clara',
      connected: true,
    },
    server: {
      expected: true,
      healthy: true,
      state: 'running',
      panel: { healthy: true },
      local: { healthy: true },
    },
    web: {
      expected: true,
      healthy: true,
      state: 'running',
      mode: 'local',
      url: 'http://127.0.0.1:8080',
      port: 8080,
    },
    ...overrides,
  }
}

it('parses worktree porcelain and picks the primary checkout', () => {
  const worktrees = parseWorktreeList(`worktree /work/clara
HEAD 1111111111111111111111111111111111111111
branch refs/heads/main

worktree /work/clara-worktrees/rebuild-pipeline
HEAD 2222222222222222222222222222222222222222
branch refs/heads/task/rebuild-pipeline
`)
  expect(worktrees).toEqual([
    { path: '/work/clara', branch: 'main' },
    { path: '/work/clara-worktrees/rebuild-pipeline', branch: 'task/rebuild-pipeline' },
  ])
  expect(primaryWorktree(worktrees)).toBe('/work/clara')
})

it('restart plan restores only captured services, in order', () => {
  const plan = restartPlan(state(), { skip: [], manageExternal: false })
  expect(plan.services.map((service) => [service.name, service.action])).toEqual([
    ['web', 'restart'],
    ['lab', 'restart'],
    ['server', 'restart'],
    ['orchestrator', 'restart'],
  ])
})

it('restart plan leaves stopped services alone', () => {
  const plan = restartPlan(
    state({
      web: { expected: false, healthy: false, state: 'stopped' },
      lab: { expected: false, healthy: false, state: 'stopped' },
      server: { expected: false, healthy: false, state: 'stopped' },
      orchestrator: { expected: false, healthy: false, state: 'unreachable' },
    })
  )
  expect(plan.services.map((service) => [service.name, service.action])).toEqual([
    ['web', 'skip'],
    ['lab', 'skip'],
    ['server', 'skip'],
    ['orchestrator', 'skip'],
  ])
})

it('deployment modes save local, container, external, and stopped forms', () => {
  const local = deploymentModes({
    orchestrator: { expected: true, mode: 'local' },
    lab: { expected: true },
    server: { expected: true, mode: 'local' },
    web: { expected: true },
  })
  expect(local).toEqual({
    orchestrator: { mode: 'local', container: false, external: false },
    server: { mode: 'local', container: false },
    lab: { mode: 'host' },
    web: { mode: 'local', container: false },
  })

  const container = deploymentModes({
    orchestrator: { expected: true, mode: 'container' },
    lab: { expected: false },
    server: { expected: true, panel: { container: true } },
    web: { expected: true, mode: 'container' },
  })
  expect(container.orchestrator.mode).toBe('container')
  expect(container.server.mode).toBe('container')
  expect(container.server.container).toBe(true)
  expect(container.lab.mode).toBe('stopped')
  expect(container.web.mode).toBe('container')

  const external = deploymentModes({
    orchestrator: { expected: true, mode: 'container', external: true },
    lab: { expected: false },
    server: { expected: false },
  })
  expect(external.orchestrator.mode).toBe('container')
  expect(external.orchestrator.external).toBe(true)
  expect(external.server.mode).toBe('stopped')
  expect(external.web.mode).toBe('stopped')
})

it('probe server reads container mode from the panel health endpoint', async () => {
  const server = createServer((request, response) => {
    if (request.url === '/health') {
      response.setHeader('content-type', 'application/json')
      response.end(
        JSON.stringify({ ok: true, service: 'clara-server', version: 'test', mode: 'container' })
      )
      return
    }
    response.statusCode = 404
    response.end('{}')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  try {
    const probe = await probeServer({ panelPort: port, localPort: port + 1, timeoutMs: 500 })
    expect(probe.expected).toBe(true)
    expect(probe.mode).toBe('container')
    expect(probe.panel?.container).toBe(true)
    expect(probe.pid).toBe(null)
    expect(probe.systemd).toBe(false)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

it('restart plan skips a service managed outside this installation', () => {
  const plan = restartPlan(
    state({
      web: {
        expected: true,
        healthy: true,
        state: 'running',
        mode: 'container',
        url: 'http://127.0.0.1:8080',
        port: 8080,
      },
    })
  )
  const web = plan.services.find((service) => service.name === 'web')
  expect(web?.action).toBe('skip')
  expect(web?.mode).toBe('container')
  expect(plan.warnings.some((warning) => warning.includes('captured as a container'))).toBeTruthy()
})

it('probe web reads the healthz contract', async () => {
  const server = createServer((request, response) => {
    if (request.url === '/healthz') {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ ok: true, service: 'clara-web' }))
      return
    }
    response.statusCode = 404
    response.end('{}')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  try {
    const probe = await probeWeb({ port, timeoutMs: 500 })
    expect(probe.expected).toBe(true)
    expect(probe.healthy).toBe(true)
    expect(probe.mode).toBe('local')
    expect(probe.url).toBe(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

it('health warns when the web client changes deployment mode', () => {
  const report = evaluateHealth(
    state(),
    observed({
      web: {
        expected: true,
        healthy: true,
        state: 'running',
        mode: 'container',
        url: 'http://127.0.0.1:8080',
        port: 8080,
      },
    }),
    { adapter }
  )
  expect(report.ok).toBe(true)
  expect(
    report.warnings.some((warning) => warning.includes('mode changed from local to container'))
  ).toBeTruthy()
})

it('restart plan skips a captured container service', () => {
  const plan = restartPlan(
    state({
      server: {
        expected: true,
        healthy: true,
        state: 'running',
        mode: 'container',
        panel: { healthy: true, container: true },
        local: { healthy: true },
      },
    })
  )
  expect(plan.services.find((service) => service.name === 'server')?.action).toBe('skip')
  expect(plan.services.find((service) => service.name === 'server')?.mode).toBe('container')
  expect(plan.services.find((service) => service.name === 'lab')?.mode).toBe('host')
})

it('health warns when the hub changes deployment mode', () => {
  const report = evaluateHealth(
    state({
      server: {
        expected: true,
        healthy: true,
        state: 'running',
        mode: 'container',
        panel: { healthy: true, container: true },
        local: { healthy: true },
      },
    }),
    observed({
      server: {
        expected: true,
        healthy: true,
        state: 'running',
        mode: 'local',
        panel: { healthy: true },
        local: { healthy: true },
      },
    }),
    { adapter }
  )
  expect(report.ok).toBe(true)
  expect(
    report.warnings.some((warning) => warning.includes('mode changed from container to local'))
  ).toBeTruthy()
})

it('recovery plan restarts only expected unhealthy services', () => {
  const health = {
    services: [
      { name: 'web', expected: true, healthy: true },
      { name: 'lab', expected: true, healthy: false },
      { name: 'server', expected: true, healthy: true },
      { name: 'orchestrator', expected: true, healthy: true },
    ],
  }
  const plan = recoveryPlan(state(), health)
  expect(plan.only).toEqual(['lab'])
  expect(plan.services.map((service) => [service.name, service.action])).toEqual([
    ['web', 'skip'],
    ['lab', 'restart'],
    ['server', 'skip'],
    ['orchestrator', 'skip'],
  ])
})

it('recovery plan ignores services stopped when captured', () => {
  const health = {
    services: [{ name: 'orchestrator', expected: false, healthy: false }],
  }
  const plan = recoveryPlan(
    state({ orchestrator: { expected: false, healthy: false, state: 'stopped' } }),
    health
  )
  expect(plan.only).toEqual([])
  expect(plan.services.every((service) => service.action === 'skip')).toBeTruthy()
})

it('restart plan honours an explicit only list', () => {
  const plan = restartPlan(state(), { only: ['server'] })
  expect(plan.services.map((service) => [service.name, service.action])).toEqual([
    ['web', 'skip'],
    ['lab', 'skip'],
    ['server', 'restart'],
    ['orchestrator', 'skip'],
  ])
})

it('restart plan skips an external orchestrator unless forced', () => {
  const external = {
    expected: true,
    healthy: true,
    state: 'running',
    mode: 'local',
    url: 'http://orchestrator:8789',
    external: true,
  }
  const skipped = restartPlan(state({ orchestrator: external }))
  expect(skipped.services[3].action).toBe('skip')
  expect(skipped.warnings[0].includes('external')).toBeTruthy()

  const forced = restartPlan(state({ orchestrator: external }), { manageExternal: true })
  expect(forced.services[3].action).toBe('restart')
})

it('restart plan honors --skip', () => {
  const plan = restartPlan(state(), { skip: ['lab'] })
  expect(plan.services[1].action).toBe('skip')
  expect(plan.services[2].action).toBe('restart')
})

it('health passes when every captured service and adapter is present', () => {
  const report = evaluateHealth(state(), observed(), {
    adapter,
    now: new Date('2026-11-09T01:00:00.000Z'),
  })
  expect(report.ok).toBe(true)
  expect(report.checkedAt).toBe('2026-11-09T01:00:00.000Z')
  expect(report.warnings).toEqual([])
})

it('health fails when a captured service is down', () => {
  const report = evaluateHealth(
    state(),
    observed({ lab: { expected: false, healthy: false, state: 'stopped' } }),
    { adapter }
  )
  expect(report.ok).toBe(false)
  expect(report.services.find((service) => service.name === 'lab')?.healthy).toBe(false)
})

it('health ignores services that were stopped at capture', () => {
  const report = evaluateHealth(
    state({
      lab: { expected: false, healthy: false, state: 'stopped' },
    }),
    observed({ lab: { expected: false, healthy: false, state: 'stopped' } }),
    { adapter }
  )
  expect(report.ok).toBe(true)
  expect(report.services.find((service) => service.name === 'lab')?.expected).toBe(false)
})

it('health reports a lost lab connection without failing the lab itself', () => {
  const report = evaluateHealth(
    state(),
    observed({
      lab: {
        expected: true,
        healthy: true,
        state: 'running',
        url: 'http://127.0.0.1:8791',
        port: 8791,
        workspace: '/work/clara',
        connected: false,
      },
    }),
    { adapter }
  )
  expect(report.ok).toBe(true)
  expect(report.warnings.some((warning) => warning.includes('lost its engine'))).toBeTruthy()
})

it('health fails when the adapter is missing or the MCP entry was expected', () => {
  const missingAdapter = evaluateHealth(state(), observed(), {
    adapter: { opencode: { linked: false, agentInstalled: false }, mcp: { configured: false } },
  })
  expect(missingAdapter.ok).toBe(false)

  const missingMcp = evaluateHealth(state(), observed(), {
    adapter: { ...adapter, mcp: { configured: false } },
  })
  expect(missingMcp.ok).toBe(false)
})

it('health warns about an external orchestrator and a mode change', () => {
  const report = evaluateHealth(
    state({
      orchestrator: {
        expected: true,
        healthy: true,
        state: 'container',
        mode: 'container',
        url: 'http://orchestrator:8789',
        external: true,
      },
    }),
    observed({
      orchestrator: {
        expected: true,
        healthy: true,
        state: 'local',
        mode: 'local',
        url: 'http://127.0.0.1:8789',
      },
    }),
    { adapter }
  )
  expect(report.ok).toBe(true)
  expect(report.warnings.some((warning) => warning.includes('managed outside'))).toBeTruthy()
  expect(report.warnings.some((warning) => warning.includes('mode changed'))).toBeTruthy()
})

it('parses listener pids from ss and lsof output', () => {
  const ss = `State Recv-Q Send-Q Local Address:Port Peer Address:Port Process
LISTEN 0 511 127.0.0.1:8793 0.0.0.0:* users:(("node",pid=341139,fd=24))
LISTEN 0 511 127.0.0.1:8791 0.0.0.0:*
`
  expect(parseSsListeners(ss, 8793)).toBe(341139)
  expect(parseSsListeners(ss, 8791)).toBe(undefined)
  expect(parseLsofPids('123\n456\n')).toBe(123)
  expect(parseFuserPid(' 8793/tcp: 341139')).toBe(341139)
})

it('validates positive ports', () => {
  expect(positiveInt('8791', 8789)).toBe(8791)
  expect(positiveInt('0', 8789)).toBe(8789)
  expect(positiveInt('nope', 8789)).toBe(8789)
})

it('only signals a live process owned by this user', () => {
  expect(canSignal(process.pid)).toBe(true)
  expect(canSignal(1)).toBe(false)
  expect(canSignal(0)).toBe(false)
})

it('round-trips the snapshot and rejects the wrong schema', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clara-rebuild-'))
  try {
    const path = join(dir, 'setup.json')
    writeState(state(), path)
    expect(readState(path)?.root).toBe('/work/clara')

    writeFileSync(path, JSON.stringify({ schema: 2 }))
    expect(readState(path)).toBe(undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('migrates the legacy control snapshot keys to server', () => {
  const state = migrateState({
    schema: 1,
    control: { expected: true, mode: 'local' },
    deployment: { control: { mode: 'local', container: false } },
  })
  expect(state.server).toEqual({ expected: true, mode: 'local' })
  expect(state.deployment.server).toEqual({ mode: 'local', container: false })
  expect('control' in state).toBe(false)
  expect('control' in state.deployment).toBe(false)
})

it('accepts the legacy control name in skip and only lists', () => {
  const plan = restartPlan(state(), { skip: ['control'] })
  expect(plan.services.find((service) => service.name === 'server')?.action).toBe('skip')
  expect(
    restartPlan(state(), { only: ['control'] }).services.find(
      (service) => service.name === 'server'
    )?.action
  ).toBe('restart')
})

it('detects stale snapshots and trims long output', () => {
  expect(isSnapshotStale({ createdAt: new Date().toISOString() }, Date.now())).toBe(false)
  expect(
    isSnapshotStale(
      { createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString() },
      Date.now()
    )
  ).toBe(true)
  expect(tail('abcdef', 3)).toBe('…def')
  expect(tail('abc', 3)).toBe('abc')
})

it('expects the plugin beside a packaged adapter install', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clara-adapter-'))
  try {
    const install = join(dir, 'data', 'adapters', 'opencode', '1.2.3')
    mkdirSync(join(dir, 'clara'), { recursive: true })
    writeFileSync(
      join(dir, 'clara', 'adapters.json'),
      JSON.stringify({
        schemaVersion: 1,
        adapters: {
          opencode: {
            kind: 'opencode',
            version: '1.2.3',
            platform: 'linux-x64',
            path: install,
            installedAt: '2026-01-01T00:00:00.000Z',
          },
        },
      })
    )

    const snapshot = adapterSnapshot('/work/clara', { XDG_CONFIG_HOME: dir })
    expect(snapshot.opencode.expectedTarget).toBe(join(install, 'plugin'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('reads the installed adapter and MCP entry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clara-adapter-'))
  try {
    const config = join(dir, 'opencode')
    const plugin = join(dir, 'plugins', 'clara-policy')
    mkdirSync(join(config, 'plugins'), { recursive: true })
    mkdirSync(join(config, 'agents'), { recursive: true })
    mkdirSync(plugin, { recursive: true })
    symlinkSync(plugin, join(config, 'plugins', 'clara-policy'), 'dir')
    writeFileSync(join(config, 'agents', 'clara.md'), '# Clara\n')
    writeFileSync(
      join(config, 'opencode.json'),
      JSON.stringify({ mcp: { clara: { type: 'local' } } })
    )

    const snapshot = adapterSnapshot('/work/clara', { XDG_CONFIG_HOME: dir })
    expect(snapshot.opencode.linked).toBe(true)
    expect(snapshot.opencode.agentInstalled).toBe(true)
    expect(snapshot.opencode.target).toBe(plugin)
    expect(snapshot.mcp.configured).toBe(true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

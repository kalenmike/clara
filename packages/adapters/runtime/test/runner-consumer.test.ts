import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { claraHarnessRunnerDetailsSchema } from '@clara/api-contract'
import {
  deviceRunnerDir,
  isAlive,
  readConsumers,
  readDisabled,
  readManagedRunner,
  removeConsumer,
  writeConsumer,
  writeDisabled,
  type RunnerConsumer,
} from '@clara/runner'
import {
  ensureRunnerControl,
  readRunnerControl,
  runnerControlPath,
  writeRunnerControl,
} from '../src/runner-legacy.ts'
import { AdapterRunnerConsumer } from '../src/runner-consumer.ts'
import { runnerCommand } from '../src/runner-command.ts'
import type { AdapterPaths } from '../src/types.ts'

const roots: string[] = []
const children: ChildProcess[] = []

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-runner-consumer-'))
  roots.push(root)
  return root
}

function track(child: ChildProcess): number {
  children.push(child)
  if (child.pid === undefined) throw new Error('child has no pid')
  return child.pid
}

function adapterPaths(root: string): AdapterPaths {
  return {
    name: 'opencode',
    configDir: join(root, 'config'),
    dataDir: join(root, 'data'),
    configPath: join(root, 'config', 'config.json'),
    identityPath: join(root, 'config', 'identity.json'),
    logPath: join(root, 'data', 'adapter.log'),
    pidPath: join(root, 'data', 'adapter.pid'),
    statePath: join(root, 'data', 'status.json'),
  }
}

type Row = {
  id: string
  harness: string
  role: 'harness' | 'runner'
  machine: string
  workspace: string
  heartbeat_at: string
  capabilities: string
  labels: string
  platform: string | null
  version: string | null
}

async function startRegistry(
  rows: () => Row[],
  reachable: () => boolean = () => true
): Promise<{ url: string; server: Server }> {
  const server = createServer((request, response) => {
    if (!reachable()) {
      response.statusCode = 503
      response.end('{}')
      return
    }
    if (request.method === 'GET' && (request.url ?? '').startsWith('/v1/adapters')) {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(rows()))
      return
    }
    response.statusCode = 404
    response.end('{}')
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('registry did not bind')
  return { url: `http://127.0.0.1:${address.port}`, server }
}

function harnessRow(workspace: string, options: Partial<Row> = {}): Row {
  return {
    id: `adapter-${workspace}`,
    harness: 'opencode',
    role: 'harness',
    machine: hostname(),
    workspace,
    heartbeat_at: new Date().toISOString(),
    capabilities: '["agent"]',
    labels: '[]',
    platform: null,
    version: null,
    ...options,
  }
}

function envFor(claraRoot: string, url: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    CLARA_DATA_DIR: claraRoot,
    CLARA_ENGINE_URL: url,
    CLARA_ENGINE_TOKEN: 't',
  }
}

function consumerFor(
  adapterRoot: string,
  env: NodeJS.ProcessEnv,
  spawned: { pids: number[] }
): AdapterRunnerConsumer {
  return new AdapterRunnerConsumer({
    name: 'opencode',
    paths: adapterPaths(adapterRoot),
    env,
    intervalMs: 25,
    log: () => {},
    managerOptions: {
      spawnChild: () => {
        const child = spawn('sleep', ['60'], { stdio: 'ignore' })
        spawned.pids.push(track(child))
        return child
      },
    },
  })
}

afterEach(() => {
  vi.unstubAllEnvs()
})

afterAll(() => {
  for (const child of children.splice(0)) {
    try {
      child.kill('SIGKILL')
    } catch {
      // Already gone.
    }
  }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('runner control', () => {
  it('round-trips and tolerates a malformed file', () => {
    const paths = adapterPaths(join(tempRoot(), 'adapter'))
    expect(readRunnerControl(paths)).toEqual({ auto: true, workspaces: [] })
    writeRunnerControl(paths, {
      auto: false,
      workspaces: [{ path: '/work/one', concurrency: 3, labels: ['gpu'] }],
    })
    expect(readRunnerControl(paths)).toEqual({
      auto: false,
      workspaces: [{ path: '/work/one', concurrency: 3, labels: ['gpu'] }],
    })
    writeFileSync(runnerControlPath(paths), 'not json')
    expect(readRunnerControl(paths)).toEqual({ auto: true, workspaces: [] })
  })

  it('edits the control from runner start and stop without spawning a child', async () => {
    const root = tempRoot()
    const paths = adapterPaths(join(root, 'adapter'))
    const env = { ...process.env, CLARA_DATA_DIR: join(root, 'clara') }
    vi.stubEnv('CLARA_DATA_DIR', join(root, 'clara'))
    vi.stubEnv('CLARA_ENGINE_TOKEN', 'token')

    await runnerCommand({ name: 'opencode', paths }, [
      'start',
      '--workspace',
      '/work/one',
      '--concurrency',
      '3',
      '--label',
      'gpu',
    ])
    expect(readRunnerControl(paths)).toEqual({
      auto: true,
      workspaces: [{ path: resolve('/work/one'), concurrency: 3, labels: ['gpu'] }],
    })
    expect(readDisabled(env)).toEqual([])

    await runnerCommand({ name: 'opencode', paths }, ['stop', '--workspace', '/work/one'])
    expect(readRunnerControl(paths).workspaces).toEqual([])
    expect(readDisabled(env)).toEqual([resolve('/work/one')])

    await runnerCommand({ name: 'opencode', paths }, ['stop'])
    expect(readRunnerControl(paths)).toEqual({ auto: false, workspaces: [] })
  })

  it('drops this adapter consumer from runner stop', async () => {
    const root = tempRoot()
    const paths = adapterPaths(join(root, 'adapter'))
    const env = { ...process.env, CLARA_DATA_DIR: join(root, 'clara') }
    vi.stubEnv('CLARA_DATA_DIR', join(root, 'clara'))
    writeConsumer(env, consumer({ id: 'adapter:opencode:1', kind: 'adapter', name: 'opencode' }))
    writeConsumer(env, consumer({ id: 'adapter:claude:1', kind: 'adapter', name: 'claude' }))

    await runnerCommand({ name: 'opencode', paths }, ['stop'])

    expect(readConsumers(env).map((entry) => entry.id)).toEqual(['adapter:claude:1'])
  })
})

describe('AdapterRunnerConsumer', () => {
  it('reports details from the last probe and stops one workspace', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    let requests = 0
    const { url, server } = await startRegistry(
      () => [
        harnessRow('/work/one'),
        harnessRow('/work/two'),
        harnessRow('/work/one', { id: 'here', role: 'runner' }),
        harnessRow('/work/far', { id: 'far', role: 'runner', machine: 'other-box' }),
      ],
      () => {
        requests += 1
        return true
      }
    )
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    writeRunnerControl(paths, { auto: true, workspaces: [] })
    const consumer = consumerFor(join(root, 'adapter'), env, { pids: [] })

    try {
      expect(consumer.details().engine).toMatchObject({ url, reachable: false })
      await consumer.reconcile()
      const probed = requests
      const details = consumer.details()
      expect(claraHarnessRunnerDetailsSchema.parse(details)).toEqual(details)
      expect(details.engine).toEqual({ url, reachable: true, error: null, route: 'override' })
      expect(details.runners.map((runner) => runner.id)).toEqual(['here'])
      expect(details.device.desired.map((entry) => entry.path)).toEqual(['/work/one', '/work/two'])
      expect(JSON.stringify(details)).not.toContain('"token"')
      expect(requests).toBe(probed)

      await consumer.stopWorkspace('/work/one')
      const after = consumer.details().device
      expect(after.desired.map((entry) => entry.path)).toEqual(['/work/two'])
      expect(after.disabled).toEqual(['/work/one'])
      expect(readRunnerControl(paths).auto).toBe(true)
      expect(consumer.logs(10).lines).toEqual([])
    } finally {
      await consumer.stop()
      server.close()
    }
  })

  it('does not register without an engine token', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [harnessRow('/work/hosted')])
    env.CLARA_ENGINE_URL = url
    delete env.CLARA_ENGINE_TOKEN
    delete env.CLARA_ORCHESTRATION_TOKEN
    delete env.CLARA_ENGINE_TOKEN_FILE
    delete env.CLARA_ORCHESTRATION_TOKEN_FILE
    const paths = adapterPaths(join(root, 'adapter'))
    writeRunnerControl(paths, {
      auto: true,
      workspaces: [{ path: '/work/explicit' }],
    })
    const spawned = { pids: [] }
    const consumer = consumerFor(join(root, 'adapter'), env, spawned)

    try {
      await consumer.reconcile()
      expect(consumer.status().device.consumers).toEqual([])
      expect(spawned.pids).toEqual([])
    } finally {
      await consumer.stop()
      server.close()
    }
  })

  it('gates the consumer on engine reachability across reconciles', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    let online = false
    const { url, server } = await startRegistry(
      () => [harnessRow('/work/hosted')],
      () => online
    )
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    writeRunnerControl(paths, { auto: true, workspaces: [] })
    const spawned = { pids: [] }
    const consumer = consumerFor(join(root, 'adapter'), env, spawned)

    try {
      await consumer.reconcile()
      expect(consumer.status().device.consumers).toEqual([])
      expect(consumer.status().device.childRunning).toBe(false)

      online = true
      await consumer.reconcile()
      expect(consumer.status().device.consumers.map((entry) => entry.workspaces)).toEqual([
        [{ path: resolve('/work/hosted') }],
      ])
      expect(consumer.status().device.childRunning).toBe(true)

      online = false
      await consumer.reconcile()
      expect(consumer.status().device.consumers).toEqual([])
      expect(consumer.status().device.childRunning).toBe(false)
      expect(readManagedRunner(env)).toBeUndefined()

      online = true
      await consumer.reconcile()
      expect(consumer.status().device.consumers.map((entry) => entry.id)).toEqual([
        `adapter:opencode:${process.pid}`,
      ])
    } finally {
      await consumer.stop()
      server.close()
    }
  })

  it('does not register when the engine is reachable but nothing is desired', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const rows: Row[] = []
    const { url, server } = await startRegistry(() => rows)
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    writeRunnerControl(paths, { auto: true, workspaces: [] })
    const spawned = { pids: [] }
    const consumer = consumerFor(join(root, 'adapter'), env, spawned)

    try {
      await consumer.reconcile()
      expect(consumer.status().device.consumers).toEqual([])
      expect(spawned.pids).toEqual([])

      rows.push(harnessRow('/work/hosted'))
      await consumer.reconcile()
      expect(consumer.status().device.consumers).toHaveLength(1)

      rows.length = 0
      await consumer.reconcile()
      expect(consumer.status().device.consumers).toEqual([])
      expect(consumer.status().device.childRunning).toBe(false)
    } finally {
      await consumer.stop()
      server.close()
    }
  })

  it('gates explicit workspaces on engine reachability', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    let online = false
    const { url, server } = await startRegistry(
      () => [],
      () => online
    )
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    writeRunnerControl(paths, {
      auto: false,
      workspaces: [{ path: '/work/explicit' }],
    })
    const spawned = { pids: [] }
    const consumer = consumerFor(join(root, 'adapter'), env, spawned)

    try {
      await consumer.reconcile()
      expect(consumer.status().device.consumers).toEqual([])
      expect(spawned.pids).toEqual([])

      online = true
      await consumer.reconcile()
      expect(consumer.status().device.consumers[0]?.workspaces).toEqual([
        { path: resolve('/work/explicit') },
      ])

      online = false
      await consumer.reconcile()
      expect(consumer.status().device.consumers).toEqual([])
    } finally {
      await consumer.stop()
      server.close()
    }
  })

  it('registers live harness workspaces for this machine plus explicit, minus disabled', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const rows = [
      harnessRow('/work/hosted'),
      harnessRow('/work/hosted'),
      harnessRow('/work/disabled'),
      harnessRow('/work/other-machine', { machine: 'somewhere-else' }),
      harnessRow('/work/stale', { heartbeat_at: new Date(Date.now() - 10 * 60_000).toISOString() }),
      harnessRow('/work/runner-row', { role: 'runner' }),
    ]
    const { url, server } = await startRegistry(() => rows)
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    writeRunnerControl(paths, {
      auto: true,
      workspaces: [{ path: '/work/explicit', concurrency: 4, labels: ['gpu'] }],
    })
    writeDisabled(env, ['/work/disabled'])
    const spawned = { pids: [] }
    const consumer = consumerFor(join(root, 'adapter'), env, spawned)

    try {
      await consumer.reconcile()
      const status = consumer.status()
      expect(spawned.pids).toHaveLength(1)
      expect(status.control.auto).toBe(true)
      expect(status.device.consumers.map((entry) => entry.id)).toEqual([
        `adapter:opencode:${process.pid}`,
      ])
      expect(status.device.consumers[0]?.workspaces).toEqual([
        { path: resolve('/work/explicit'), concurrency: 4, labels: ['gpu'] },
        { path: resolve('/work/hosted') },
      ])
      expect(readManagedRunner(env)?.pid).toBe(status.device.childPid)
      expect(status.device.childRunning).toBe(true)
    } finally {
      await consumer.stop()
      server.close()
    }
  })

  it('releases the consumer and stops the child when auto is off with no workspaces', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [])
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    writeRunnerControl(paths, { auto: false, workspaces: [{ path: '/work/one' }] })
    const spawned = { pids: [] }
    const consumer = consumerFor(join(root, 'adapter'), env, spawned)

    try {
      await consumer.reconcile()
      expect(readManagedRunner(env)?.pid).toBeGreaterThan(0)

      writeRunnerControl(paths, { auto: false, workspaces: [] })
      await consumer.reconcile()

      expect(consumer.status().device.consumers).toEqual([])
      expect(consumer.status().device.childRunning).toBe(false)
      expect(readManagedRunner(env)).toBeUndefined()
    } finally {
      await consumer.stop()
      server.close()
    }
  })

  it('leaves the child for another consumer and stops it on the last stop', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [])
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    writeConsumer(env, consumer({ id: 'hub', kind: 'hub', updatedAt: Date.now() }))
    writeRunnerControl(paths, { auto: false, workspaces: [{ path: '/work/adapter' }] })
    const spawned = { pids: [] }
    const first = consumerFor(join(root, 'adapter'), env, spawned)

    try {
      await first.reconcile()
      const childPid = readManagedRunner(env)?.pid
      expect(childPid).toBeGreaterThan(0)

      await first.stop()
      expect(readManagedRunner(env)?.pid).toBe(childPid)
      expect(isAlive(childPid ?? 0)).toBe(true)

      removeConsumer(env, 'hub')
      const second = consumerFor(join(root, 'adapter'), env, spawned)
      await second.reconcile()
      expect(readManagedRunner(env)?.pid).toBe(childPid)

      await second.stop()
      expect(readManagedRunner(env)).toBeUndefined()
      expect(isAlive(childPid ?? 0)).toBe(false)
    } finally {
      server.close()
    }
  })

  it('migrates the legacy per-adapter runner.json control', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [])
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    mkdirSync(paths.dataDir, { recursive: true })
    writeFileSync(
      join(paths.dataDir, 'runner.json'),
      JSON.stringify({ workspaces: [{ path: '/work/legacy' }] })
    )
    const consumer = consumerFor(join(root, 'adapter'), env, { pids: [] })

    try {
      await consumer.reconcile()
      expect(readRunnerControl(paths)).toEqual({
        auto: true,
        workspaces: [{ path: '/work/legacy' }],
      })
      expect(consumer.status().device.consumers[0]?.workspaces).toEqual([{ path: '/work/legacy' }])
    } finally {
      await consumer.stop()
      server.close()
    }
  })

  it('seeds from the old machine state and merges its disabled paths', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [])
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    writeDisabled(env, ['/work/already'])
    mkdirSync(deviceRunnerDir(env), { recursive: true })
    writeFileSync(
      join(deviceRunnerDir(env), 'state.json'),
      JSON.stringify({
        auto: false,
        workspaces: [{ path: '/work/machine' }],
        disabled: ['/work/off'],
      })
    )
    const consumer = consumerFor(join(root, 'adapter'), env, { pids: [] })

    try {
      await consumer.reconcile()
      expect(ensureRunnerControl(paths, env)).toEqual({
        auto: false,
        workspaces: [{ path: '/work/machine' }],
      })
      expect(readDisabled(env)).toEqual(['/work/already', '/work/off'])
      expect(consumer.status().device.consumers[0]?.workspaces).toEqual([{ path: '/work/machine' }])
    } finally {
      await consumer.stop()
      server.close()
    }
  })

  it('terminates legacy per-workspace runner children on start', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [])
    env.CLARA_ENGINE_URL = url
    const paths = adapterPaths(join(root, 'adapter'))
    writeRunnerControl(paths, { auto: false, workspaces: [] })
    const legacy = spawn('sleep', ['60'], { stdio: 'ignore' })
    const legacyPid = track(legacy)
    const pidPath = join(paths.dataDir, 'runner-abc123.pid')
    mkdirSync(paths.dataDir, { recursive: true })
    writeFileSync(pidPath, JSON.stringify({ pid: legacyPid, workspace: '/work/legacy' }))
    const consumer = consumerFor(join(root, 'adapter'), env, { pids: [] })

    try {
      await consumer.reconcile()
      expect(isAlive(legacyPid)).toBe(false)
      expect(existsSync(pidPath)).toBe(false)
    } finally {
      await consumer.stop()
      server.close()
    }
  })
})

function consumer(overrides: Partial<RunnerConsumer> = {}): RunnerConsumer {
  return {
    id: 'hub',
    kind: 'hub',
    pid: process.pid,
    machine: hostname(),
    workspaces: [{ path: '/work/one' }],
    labels: [],
    capabilities: ['script'],
    updatedAt: Date.now(),
    ...overrides,
  }
}

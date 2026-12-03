import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  RunnerSupervisor,
  mergeRunnerDesired,
  readManagedRunner,
  readRunnerControl,
  readRunnerLock,
  runnerControlPath,
  runnerWorkspacesPath,
  stopRunnerChild,
  writeRunnerControl,
  writeRunnerDesired,
} from '../src/runner-supervisor.ts'
import type { AdapterPaths } from '../src/types.ts'

const roots: string[] = []

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-runner-supervisor-'))
  roots.push(root)
  return root
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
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
}

async function startRegistry(rows: () => Row[]): Promise<{ url: string; server: Server }> {
  const server = createServer((request, response) => {
    if (request.method === 'GET' && (request.url ?? '').startsWith('/v1/adapters')) {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(rows()))
      return
    }
    response.statusCode = 404
    response.end('{}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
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

function supervisorFor(
  adapterRoot: string,
  env: NodeJS.ProcessEnv,
  spawned: { args: string[][]; procs: ChildProcess[] }
): RunnerSupervisor {
  return new RunnerSupervisor({
    name: 'opencode',
    paths: adapterPaths(adapterRoot),
    env,
    log: () => {},
    spawnChild: (_command, args) => {
      spawned.args.push(args)
      const proc = spawn('sleep', ['30'], { stdio: 'ignore' })
      spawned.procs.push(proc)
      return proc
    },
  })
}

function workspaces(env: NodeJS.ProcessEnv): string[] {
  const parsed = JSON.parse(readFileSync(runnerWorkspacesPath(env), 'utf8')) as {
    workspaces?: Array<{ path: string }>
  }
  return (parsed.workspaces ?? []).map((entry) => entry.path)
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

describe('runner control state', () => {
  it('round-trips and tolerates a malformed file', () => {
    const root = tempRoot()
    const env = envFor(join(root, 'data'), 'http://127.0.0.1:1')
    expect(readRunnerControl(env)).toEqual({ auto: true, workspaces: [], disabled: [] })
    writeRunnerControl(env, {
      auto: false,
      workspaces: [{ path: '/work/one', concurrency: 3, labels: ['gpu'] }],
      disabled: ['/work/two'],
    })
    expect(readRunnerControl(env)).toEqual({
      auto: false,
      workspaces: [{ path: '/work/one', concurrency: 3, labels: ['gpu'] }],
      disabled: ['/work/two'],
    })
    writeFileSync(runnerControlPath(env), 'not json')
    expect(readRunnerControl(env)).toEqual({ auto: true, workspaces: [], disabled: [] })
  })

  it('merges harness rows, explicit requests, and sticky stops', () => {
    expect(
      mergeRunnerDesired(
        { auto: true, workspaces: [{ path: '/work/explicit' }], disabled: ['/work/stopped'] },
        [{ path: '/work/hosted' }, { path: '/work/stopped' }]
      )
    ).toEqual([{ path: '/work/explicit' }, { path: '/work/hosted' }])
    expect(
      mergeRunnerDesired(
        { auto: false, workspaces: [], disabled: [] },
        [{ path: '/work/hosted' }]
      )
    ).toEqual([])
  })
})

describe('runner supervisor', () => {
  it('runs one machine child and feeds it the desired workspace set', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [harnessRow('/work/one')])
    Object.assign(env, { CLARA_ENGINE_URL: url })
    const spawned: { args: string[][]; procs: ChildProcess[] } = { args: [], procs: [] }
    try {
      const supervisor = supervisorFor(join(root, 'adapter'), env, spawned)
      await supervisor.reconcile()
      await supervisor.reconcile()

      expect(spawned.args).toHaveLength(1)
      expect(spawned.args[0]).toContain('--workspaces-file')
      expect(spawned.args[0]).not.toContain('--workspace')
      expect(workspaces(env)).toEqual(['/work/one'])
      expect(readManagedRunner(env)?.pid).toBeGreaterThan(0)
      expect(readRunnerLock(env)?.adapter).toBe('opencode')

      writeRunnerControl(env, {
        auto: true,
        workspaces: [{ path: '/work/two' }],
        disabled: [],
      })
      await supervisor.reconcile()
      expect(spawned.args).toHaveLength(1)
      expect(workspaces(env)).toEqual(['/work/one', '/work/two'])

      writeRunnerControl(env, {
        auto: true,
        workspaces: [],
        disabled: ['/work/one', '/work/two'],
      })
      await supervisor.reconcile()
      expect(workspaces(env)).toEqual([])
      expect(spawned.args).toHaveLength(1)

      await supervisor.stop()
      expect(readManagedRunner(env)).toBeUndefined()
      expect(readRunnerLock(env)).toBeUndefined()
    } finally {
      for (const proc of spawned.procs) proc.kill()
      server.close()
    }
  })

  it('derives workspaces from live harness rows for this machine only', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const rows = [
      harnessRow('/work/hosted'),
      harnessRow('/work/other-machine', { machine: 'somewhere-else' }),
      harnessRow('/work/stale', { heartbeat_at: new Date(Date.now() - 10 * 60_000).toISOString() }),
      harnessRow('/work/runner-row', { role: 'runner' }),
    ]
    const { url, server } = await startRegistry(() => rows)
    Object.assign(env, { CLARA_ENGINE_URL: url })
    const spawned: { args: string[][]; procs: ChildProcess[] } = { args: [], procs: [] }
    try {
      const supervisor = supervisorFor(join(root, 'adapter'), env, spawned)
      await supervisor.reconcile()
      expect(workspaces(env)).toEqual(['/work/hosted'])
      await supervisor.stop()
    } finally {
      for (const proc of spawned.procs) proc.kill()
      server.close()
    }
  })

  it('migrates the legacy desired file into shared state', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [])
    Object.assign(env, { CLARA_ENGINE_URL: url })
    const paths = adapterPaths(join(root, 'adapter'))
    writeRunnerDesired(paths, [{ path: '/work/legacy' }])
    const spawned: { args: string[][]; procs: ChildProcess[] } = { args: [], procs: [] }
    try {
      const supervisor = supervisorFor(join(root, 'adapter'), env, spawned)
      await supervisor.reconcile()
      expect(readRunnerControl(env).workspaces).toEqual([{ path: '/work/legacy' }])
      expect(workspaces(env)).toEqual(['/work/legacy'])
      await supervisor.stop()
    } finally {
      for (const proc of spawned.procs) proc.kill()
      server.close()
    }
  })

  it('lets one adapter daemon own the machine runner', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [harnessRow('/work/shared')])
    Object.assign(env, { CLARA_ENGINE_URL: url })
    const firstSpawned: { args: string[][]; procs: ChildProcess[] } = { args: [], procs: [] }
    const secondSpawned: { args: string[][]; procs: ChildProcess[] } = { args: [], procs: [] }
    try {
      const first = supervisorFor(join(root, 'adapter-a'), env, firstSpawned)
      const second = supervisorFor(join(root, 'adapter-b'), env, secondSpawned)
      await first.reconcile()
      const child = readManagedRunner(env)
      expect(child).toBeDefined()

      await second.reconcile()
      expect(secondSpawned.args).toHaveLength(0)
      expect(readManagedRunner(env)?.pid).toBe(child?.pid)

      await first.stop()
      await second.reconcile()
      expect(secondSpawned.args).toHaveLength(1)
      expect(isAlive(child?.pid ?? 0)).toBe(false)
      await second.stop()
    } finally {
      for (const proc of [...firstSpawned.procs, ...secondSpawned.procs]) proc.kill()
      server.close()
    }
  })

  it('stops the machine child from the control surface', async () => {
    const root = tempRoot()
    const env = envFor(join(root, 'clara'), 'http://127.0.0.1:1')
    const { url, server } = await startRegistry(() => [harnessRow('/work/stop')])
    Object.assign(env, { CLARA_ENGINE_URL: url })
    const spawned: { args: string[][]; procs: ChildProcess[] } = { args: [], procs: [] }
    try {
      const supervisor = supervisorFor(join(root, 'adapter'), env, spawned)
      await supervisor.reconcile()
      const child = readManagedRunner(env)
      expect(child).toBeDefined()
      const stopped = await stopRunnerChild(env)
      expect(stopped).toEqual([child?.pid])
      expect(readManagedRunner(env)).toBeUndefined()
      expect(isAlive(child?.pid ?? 0)).toBe(false)
      await supervisor.stop()
    } finally {
      for (const proc of spawned.procs) proc.kill()
      server.close()
    }
  })
})

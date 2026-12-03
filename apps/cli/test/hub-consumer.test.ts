import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  deviceManagedPidPath,
  deviceRunnerDir,
  isAlive,
  liveConsumers,
  readManagedRunner,
  removeConsumer,
  stopIdleDeviceRunner,
  writeConsumer,
  writeDisabled,
  writeManagedRunner,
  writeRunnerConfig,
  type DeviceRunnerManagerOptions,
  type RunnerConsumer,
} from '@clara/runner'
import { afterEach, describe, expect, it } from 'vitest'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'
import { HubRunnerController } from '../src/runner/hub-consumer.ts'
import {
  clearHubManagerPid,
  ensureHubRunnerControl,
  hubManagerPidPath,
  readHubManagerPid,
  readHubRunnerControl,
  writeHubManagerPid,
  writeHubRunnerControl,
} from '../src/runner/hub-control.ts'

const roots: string[] = []
const children: number[] = []

function tempSetup(): { root: string; paths: ClaraPaths; env: NodeJS.ProcessEnv } {
  const root = mkdtempSync(join(tmpdir(), 'clara-hub-runner-'))
  roots.push(root)
  mkdirSync(join(root, 'data'), { recursive: true })
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
    CLARA_ENGINE_WORKSPACE: join(root, 'base'),
  }
  return { root, paths: resolvePaths(env), env }
}

function trackedSpawn(spawns: number[]): DeviceRunnerManagerOptions['spawnChild'] {
  return (command, args): ChildProcess => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' })
    if (child.pid === undefined) throw new Error('child has no pid')
    children.push(child.pid)
    spawns.push(child.pid)
    return child
  }
}

function makeController(
  paths: ClaraPaths,
  env: NodeJS.ProcessEnv,
  health: () => Promise<boolean>,
  spawnChild: DeviceRunnerManagerOptions['spawnChild'],
  role: 'supervisor' | 'daemon' = 'daemon'
): HubRunnerController {
  return new HubRunnerController({
    paths,
    env,
    role,
    health,
    intervalMs: 60_000,
    managerOptions: {
      ...(spawnChild ? { spawnChild } : {}),
      intervalMs: 60_000,
    },
  })
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const pid of children.splice(0)) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // Already gone.
    }
  }
})

describe('hub runner control', () => {
  it('round-trips the control and seeds from the legacy runner config', () => {
    const { paths, env } = tempSetup()
    expect(readHubRunnerControl(paths, env)).toEqual({ enabled: true, workspaces: [] })

    const control = {
      enabled: false,
      workspaces: [{ path: '/work/a', concurrency: 3, labels: ['explicit'] }],
    }
    writeHubRunnerControl(paths, control, env)
    expect(readHubRunnerControl(paths, env)).toEqual(control)

    rmSync(join(deviceRunnerDir(env), 'hub.json'), { force: true })
    writeRunnerConfig(join(paths.configDir, 'runner.json'), {
      url: 'http://127.0.0.1:8789',
      workspace: '/legacy/work',
      concurrency: 4,
      labels: ['legacy'],
    })
    expect(ensureHubRunnerControl(paths, env)).toEqual({
      enabled: true,
      workspaces: [{ path: '/legacy/work', concurrency: 4, labels: ['legacy'] }],
    })

    writeHubRunnerControl(paths, { enabled: false, workspaces: [] }, env)
    expect(ensureHubRunnerControl(paths, env)).toEqual({ enabled: false, workspaces: [] })
  })

  it('round-trips the detached manager pid file', () => {
    const { env } = tempSetup()
    expect(hubManagerPidPath(env)).toBe(join(deviceRunnerDir(env), 'hub-manager.pid'))
    expect(readHubManagerPid(env)).toBeUndefined()

    writeHubManagerPid(env, process.pid)
    expect(readHubManagerPid(env)).toBe(process.pid)

    clearHubManagerPid(env)
    expect(readHubManagerPid(env)).toBeUndefined()
  })
})

describe('HubRunnerController', () => {
  it('stops the legacy CLI runner pid on start but leaves the managed child', async () => {
    const { paths, env } = tempSetup()
    const legacy = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
    if (legacy.pid === undefined) throw new Error('child has no pid')
    children.push(legacy.pid)
    const legacyPid = legacy.pid

    const managed = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
    if (managed.pid === undefined) throw new Error('child has no pid')
    children.push(managed.pid)
    const managedPid = managed.pid
    writeFileSync(join(env.CLARA_DATA_DIR ?? '', 'runner.pid'), `${legacyPid}\n`)
    writeManagedRunner(env, { pid: managedPid, workspaces: [], startedAt: Date.now() })

    const controller = makeController(paths, env, async () => false, trackedSpawn([]))
    try {
      await controller.start()
      expect(isAlive(legacyPid)).toBe(false)
      expect(existsSync(join(env.CLARA_DATA_DIR ?? '', 'runner.pid'))).toBe(false)
      expect(isAlive(managedPid)).toBe(true)
      expect(readManagedRunner(env)?.pid).toBe(managedPid)
    } finally {
      await controller.stop()
    }
  })

  it('registers no hub consumer and spawns no child when disabled', async () => {
    const { paths, env } = tempSetup()
    writeHubRunnerControl(
      paths,
      { enabled: false, workspaces: [{ path: join(env.CLARA_ENGINE_WORKSPACE ?? '', 'one') }] },
      env
    )
    const spawns: number[] = []
    const controller = makeController(paths, env, async () => true, trackedSpawn(spawns))
    try {
      await controller.start()
      await controller.reconcile()

      expect(spawns).toEqual([])
      expect(liveConsumers(env).filter((entry) => entry.kind === 'hub')).toEqual([])
      expect(controller.status().control.enabled).toBe(false)
    } finally {
      await controller.stop()
    }
  })
})

describe('HubRunnerController desired workspaces', () => {
  it('registers the base and explicit workspaces minus device-disabled paths', async () => {
    const { root, paths, env } = tempSetup()
    const base = env.CLARA_ENGINE_WORKSPACE ?? ''
    const extra = join(root, 'extra')
    const disabled = join(root, 'disabled')
    writeHubRunnerControl(
      paths,
      {
        enabled: true,
        workspaces: [{ path: extra, concurrency: 3, labels: ['explicit'] }, { path: disabled }],
      },
      env
    )
    writeDisabled(env, [disabled])
    const spawns: number[] = []
    const controller = makeController(paths, env, async () => true, trackedSpawn(spawns))
    try {
      await controller.start()

      const hubs = liveConsumers(env).filter((entry) => entry.kind === 'hub')
      expect(hubs).toHaveLength(1)
      expect(hubs[0]?.id).toBe(`hub:daemon:${process.pid}`)
      expect(hubs[0]?.workspaces.map((entry) => entry.path)).toEqual(
        [resolve(base), resolve(extra)].sort((a, b) => a.localeCompare(b))
      )
      expect(hubs[0]?.workspaces.find((entry) => entry.path === resolve(extra))).toMatchObject({
        concurrency: 3,
        labels: ['explicit'],
      })
      expect(spawns).toHaveLength(1)
      expect(controller.status().device.childRunning).toBe(true)
    } finally {
      await controller.stop()
    }
  })

  it('releases the hub consumer when the engine is unhealthy', async () => {
    const { paths, env } = tempSetup()
    let healthy = true
    const spawns: number[] = []
    const controller = makeController(paths, env, async () => healthy, trackedSpawn(spawns))
    try {
      await controller.start()
      expect(liveConsumers(env).filter((entry) => entry.kind === 'hub')).toHaveLength(1)

      healthy = false
      await controller.reconcile()

      expect(liveConsumers(env).filter((entry) => entry.kind === 'hub')).toEqual([])
      expect(controller.status().device.childRunning).toBe(false)
    } finally {
      await controller.stop()
    }
  })
})

describe('HubRunnerController lifecycle', () => {
  it('keeps the child for a remaining adapter and stops it on the last release', async () => {
    const { root, paths, env } = tempSetup()
    const adapter: RunnerConsumer = {
      id: 'adapter:opencode:1',
      kind: 'adapter',
      name: 'opencode',
      pid: process.pid,
      machine: 'host',
      workspaces: [{ path: join(root, 'adapter') }],
      labels: [],
      capabilities: ['script'],
      updatedAt: Date.now(),
    }
    writeConsumer(env, adapter)
    const spawns: number[] = []
    const controller = makeController(paths, env, async () => true, trackedSpawn(spawns))
    try {
      await controller.start()
      const childPid = readManagedRunner(env)?.pid
      expect(spawns).toHaveLength(1)
      expect(childPid).toBe(spawns[0])

      await controller.stop()
      expect(childPid).toBeDefined()
      expect(isAlive(childPid ?? 0)).toBe(true)
      expect(readManagedRunner(env)?.pid).toBe(childPid)

      removeConsumer(env, adapter.id)
      expect(await stopIdleDeviceRunner(env)).toBe(childPid)
      expect(isAlive(childPid ?? 0)).toBe(false)
      expect(existsSync(deviceManagedPidPath(env))).toBe(false)
    } finally {
      await controller.stop()
    }
  })
})

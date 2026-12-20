import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CONSUMER_STALE_MS,
  DeviceRunnerManager,
  claimDeviceLock,
  cleanupStaleConsumers,
  consumerFilePath,
  deviceConsumersDir,
  deviceLockPath,
  deviceManagedPidPath,
  deviceRunnerDir,
  isAlive,
  liveConsumers,
  mergeRunnerDesired,
  readConsumer,
  readConsumers,
  readDeviceLock,
  readDisabled,
  readManagedRunner,
  releaseDeviceLock,
  removeConsumer,
  stopIdleDeviceRunner,
  writeConsumer,
  writeDisabled,
  writeManagedRunner,
} from '../src/device.ts'
import {
  NOW,
  cleanupDeviceTests,
  consumer,
  deadPid,
  tempEnv,
  track,
  waitFor,
} from './device-helpers.ts'

afterEach(cleanupDeviceTests)

describe('consumer registry', () => {
  it('round-trips a consumer with a colon in its id', () => {
    const { env } = tempEnv()
    const entry = consumer({ id: 'adapter:opencode:123', kind: 'adapter', name: 'opencode' })

    writeConsumer(env, entry)
    expect(readConsumer(env, entry.id)).toEqual(entry)
    expect(readConsumers(env)).toEqual([entry])
    expect(existsSync(consumerFilePath(env, entry.id))).toBe(true)

    removeConsumer(env, entry.id)
    expect(readConsumer(env, entry.id)).toBeUndefined()
    expect(readConsumers(env)).toEqual([])
  })

  it('ignores malformed consumer files', () => {
    const { env } = tempEnv()
    mkdirSync(deviceConsumersDir(env), { recursive: true })
    writeFileSync(join(deviceConsumersDir(env), 'broken.json'), 'not json')
    writeFileSync(join(deviceConsumersDir(env), 'partial.json'), JSON.stringify({ id: 'partial' }))
    const valid = consumer({ id: 'valid' })
    writeConsumer(env, valid)

    expect(readConsumers(env)).toEqual([valid])
  })

  it('treats a dead pid or an old heartbeat as stale and reaps it', async () => {
    const { env } = tempEnv()
    const dead = await deadPid()
    writeConsumer(env, consumer({ id: 'dead', pid: dead, updatedAt: NOW }))
    writeConsumer(
      env,
      consumer({ id: 'old', pid: process.pid, updatedAt: NOW - CONSUMER_STALE_MS - 1 })
    )
    writeConsumer(env, consumer({ id: 'fresh', pid: process.pid, updatedAt: NOW - 1_000 }))

    expect(liveConsumers(env, NOW).map((entry) => entry.id)).toEqual(['fresh'])
    expect(cleanupStaleConsumers(env, NOW).sort()).toEqual(['dead', 'old'])
    expect(readConsumers(env).map((entry) => entry.id)).toEqual(['fresh'])
  })
})

describe('device lock', () => {
  it('lets one claim win and only the owner release it', () => {
    const { env } = tempEnv()
    const first = claimDeviceLock(env, { owner: 'a', adapter: 'test' })
    expect(first).toBeDefined()
    expect(first?.owner).toBe('a')
    expect(first?.heartbeatAt).toBeTypeOf('number')

    expect(claimDeviceLock(env, { owner: 'b', adapter: 'test' })).toBeUndefined()
    expect(readDeviceLock(env)?.owner).toBe('a')

    releaseDeviceLock(env, 'b')
    expect(readDeviceLock(env)?.owner).toBe('a')

    releaseDeviceLock(env, 'a')
    expect(readDeviceLock(env)).toBeUndefined()
  })

  it('reads an old-format lock and reclaims it once its pid is dead', async () => {
    const { env } = tempEnv()
    const dead = await deadPid()
    mkdirSync(deviceRunnerDir(env), { recursive: true })
    writeFileSync(
      deviceLockPath(env),
      JSON.stringify({ pid: dead, owner: 'old', adapter: 'legacy', startedAt: NOW })
    )

    expect(readDeviceLock(env)).toMatchObject({
      pid: dead,
      owner: 'old',
      adapter: 'legacy',
      startedAt: NOW,
      heartbeatAt: NOW,
    })

    const claimed = claimDeviceLock(env, { owner: 'new', adapter: 'test' })
    expect(claimed?.owner).toBe('new')
    expect(claimed?.pid).toBe(process.pid)
  })

  it('does not reclaim a fresh unreadable lock', () => {
    const { env } = tempEnv()
    mkdirSync(deviceRunnerDir(env), { recursive: true })
    writeFileSync(deviceLockPath(env), '{')
    expect(claimDeviceLock(env, { owner: 'new', adapter: 'test' })).toBeUndefined()
  })
})

describe('mergeRunnerDesired', () => {
  it('unions workspaces, subtracts disabled paths, and merges deterministically', () => {
    const root = resolve(tmpdir(), 'clara-merge')
    const one = join(root, 'one')
    const two = join(root, 'nested', '..', 'two')
    const three = join(root, 'three')
    const a = consumer({
      id: 'a',
      labels: ['shared', 'alpha'],
      workspaces: [{ path: one, concurrency: 2, labels: ['beta'] }, { path: two }],
    })
    const b = consumer({
      id: 'b',
      labels: ['shared', 'gamma'],
      workspaces: [{ path: one, concurrency: 5, labels: ['alpha'] }, { path: three }],
    })
    const expected = [
      { path: resolve(one), concurrency: 5, labels: ['alpha', 'beta', 'gamma', 'shared'] },
      { path: resolve(two), labels: ['alpha', 'shared'] },
    ]

    expect(mergeRunnerDesired([a, b], [three])).toEqual(expected)
    expect(mergeRunnerDesired([b, a], [three])).toEqual(expected)
  })
})

describe('disabled workspaces', () => {
  it('round-trips a sorted, de-duplicated path list', () => {
    const { env } = tempEnv()
    writeDisabled(env, ['/b', '/a', '/a'])
    expect(readDisabled(env)).toEqual(['/a', '/b'])
  })
})

describe('DeviceRunnerManager', () => {
  it('stops the child when the last consumer releases', async () => {
    const { dir, env } = tempEnv()
    let spawns = 0
    const manager = new DeviceRunnerManager({
      dataDir: dir,
      childCommand: () => ({ command: 'sleep', args: ['60'] }),
      spawnChild: (command, args) => {
        spawns++
        const child = spawn(command, args, { detached: true, stdio: 'ignore' })
        track(child.pid)
        return child
      },
    })

    try {
      await manager.registerConsumer(consumer({ updatedAt: Date.now() }))
      const started = manager.status()
      expect(spawns).toBe(1)
      expect(started.owner).toBe(true)
      expect(started.childRunning).toBe(true)
      expect(readManagedRunner(env)?.pid).toBe(started.childPid)

      await manager.releaseConsumer('hub')
      expect(manager.status().childRunning).toBe(false)
      expect(manager.status().owner).toBe(false)
      expect(existsSync(deviceManagedPidPath(env))).toBe(false)
    } finally {
      await manager.stop()
    }
  })

  it('keeps the child while another live consumer remains', async () => {
    const { dir } = tempEnv()
    let spawns = 0
    const manager = new DeviceRunnerManager({
      dataDir: dir,
      childCommand: () => ({ command: 'sleep', args: ['60'] }),
      spawnChild: (command, args) => {
        spawns++
        const child = spawn(command, args, { detached: true, stdio: 'ignore' })
        track(child.pid)
        return child
      },
    })

    try {
      await manager.registerConsumer(consumer({ id: 'hub', updatedAt: Date.now() }))
      await manager.registerConsumer(
        consumer({ id: 'adapter:opencode:1', kind: 'adapter', updatedAt: Date.now() })
      )
      expect(spawns).toBe(1)
      const pid = manager.status().childPid

      await manager.releaseConsumer('hub')
      const status = manager.status()
      expect(spawns).toBe(1)
      expect(status.childRunning).toBe(true)
      expect(status.childPid).toBe(pid)
      expect(status.consumers.map((entry) => entry.id)).toEqual(['adapter:opencode:1'])

      await manager.releaseConsumer('adapter:opencode:1')
      expect(manager.status().childRunning).toBe(false)
    } finally {
      await manager.stop()
    }
  })
})

describe('DeviceRunnerManager other owners', () => {
  it('logs another owner once per observed owner and child state', async () => {
    const { dir, env } = tempEnv()
    const logs: string[] = []
    const child = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
    const childPid = track(child.pid)
    const manager = new DeviceRunnerManager({
      dataDir: dir,
      env,
      log: (message) => logs.push(message),
      childCommand: () => ({ command: 'sleep', args: ['60'] }),
      spawnChild: (command, args) => {
        const spawned = spawn(command, args, { detached: true, stdio: 'ignore' })
        track(spawned.pid)
        return spawned
      },
    })
    const otherOwnerLogs = (): string[] =>
      logs.filter((line) => line.startsWith('another consumer owns'))

    try {
      expect(claimDeviceLock(env, { owner: 'peer-a', adapter: 'test' })).toBeDefined()
      writeManagedRunner(env, { pid: childPid, workspaces: [], startedAt: NOW })

      await manager.registerConsumer(consumer({ updatedAt: Date.now() }))
      await manager.reconcile()
      await manager.reconcile()
      expect(otherOwnerLogs()).toEqual([
        `another consumer owns the device runner (child pid ${childPid})`,
      ])

      const nextChild = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
      const nextChildPid = track(nextChild.pid)
      writeManagedRunner(env, { pid: nextChildPid, workspaces: [], startedAt: NOW })
      await manager.reconcile()
      await manager.reconcile()
      expect(otherOwnerLogs()).toEqual([
        `another consumer owns the device runner (child pid ${childPid})`,
        `another consumer owns the device runner (child pid ${nextChildPid})`,
      ])

      releaseDeviceLock(env, 'peer-a')
      expect(claimDeviceLock(env, { owner: 'peer-b', adapter: 'test' })).toBeDefined()
      await manager.reconcile()
      await manager.reconcile()
      expect(otherOwnerLogs()).toHaveLength(3)

      releaseDeviceLock(env, 'peer-b')
      await manager.reconcile()
      expect(manager.status().owner).toBe(true)
      expect(otherOwnerLogs()).toHaveLength(3)

      await manager.releaseConsumer('hub')
      expect(otherOwnerLogs()).toHaveLength(3)

      expect(claimDeviceLock(env, { owner: 'peer-c', adapter: 'test' })).toBeDefined()
      await manager.registerConsumer(consumer({ updatedAt: Date.now() }))
      expect(otherOwnerLogs()).toHaveLength(4)
      expect(otherOwnerLogs()[3]).toBe('another consumer owns the device runner')
    } finally {
      await manager.stop()
    }
  })
})

describe('stopIdleDeviceRunner', () => {
  it('stops the managed child when no consumer remains', async () => {
    const { env } = tempEnv()
    const child = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
    const pid = track(child.pid)
    writeManagedRunner(env, { pid, workspaces: [], startedAt: NOW })

    const stopped = await stopIdleDeviceRunner(env)

    expect(stopped).toBe(pid)
    expect(existsSync(deviceManagedPidPath(env))).toBe(false)
    expect(isAlive(pid)).toBe(false)
  })

  it('leaves the child while a live consumer exists', async () => {
    const { env } = tempEnv()
    const child = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
    const pid = track(child.pid)
    writeManagedRunner(env, { pid, workspaces: [], startedAt: NOW })
    writeConsumer(env, consumer({ id: 'hub', pid: process.pid, updatedAt: Date.now() }))

    expect(await stopIdleDeviceRunner(env)).toBeUndefined()
    expect(readManagedRunner(env)?.pid).toBe(pid)
    expect(isAlive(pid)).toBe(true)
  })
})

describe('DeviceRunnerManager recovery', () => {
  it('adopts a live runner.pid and never spawns a second child', async () => {
    const { dir, env } = tempEnv()
    const child = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
    child.unref()
    const childPid = track(child.pid)
    writeManagedRunner(env, { pid: childPid, workspaces: [], startedAt: NOW })

    let spawns = 0
    const manager = new DeviceRunnerManager({
      dataDir: dir,
      childCommand: () => ({ command: 'sleep', args: ['60'] }),
      spawnChild: (command, args) => {
        spawns++
        const spawned = spawn(command, args, { detached: true, stdio: 'ignore' })
        track(spawned.pid)
        return spawned
      },
    })

    try {
      await manager.registerConsumer(consumer({ updatedAt: Date.now() }))
      await manager.reconcile()

      expect(spawns).toBe(0)
      expect(manager.status().childPid).toBe(childPid)
      expect(manager.status().childRunning).toBe(true)

      await manager.releaseConsumer('hub')
      expect(manager.status().childRunning).toBe(false)
    } finally {
      await manager.stop()
    }
  })

  it('backs off after a crash and retries when the clock advances', async () => {
    const { dir } = tempEnv()
    let now = NOW
    let spawns = 0
    const manager = new DeviceRunnerManager({
      dataDir: dir,
      now: () => now,
      childCommand: () => ({ command: process.execPath, args: ['-e', 'process.exit(1)'] }),
      spawnChild: (command, args) => {
        spawns++
        return spawn(command, args, { detached: true, stdio: 'ignore' })
      },
      log: () => {},
    })

    try {
      await manager.registerConsumer(consumer({ updatedAt: NOW }))
      expect(spawns).toBe(1)

      await waitFor(() => manager.status().backoff?.failures === 1)
      expect(manager.status().backoff).toEqual({ failures: 1, nextAt: NOW + 5_000 })

      await manager.reconcile()
      expect(spawns).toBe(1)

      now += 5_001
      await manager.reconcile()
      expect(spawns).toBe(2)

      await waitFor(() => manager.status().backoff?.failures === 2)
      expect(manager.status().backoff).toEqual({ failures: 2, nextAt: now + 10_000 })

      await manager.releaseConsumer('hub')
    } finally {
      await manager.stop()
    }
  })
})

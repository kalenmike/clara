import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readConsumers, writeConsumer } from '@clara/runner'
import { afterEach, describe, expect, it } from 'vitest'
import { saveAdapterRecord, type AdapterInstallRecord } from '../src/adapters/state.ts'
import {
  readComposition,
  setRunnerIntent,
  setServiceIntent,
  updateComposition,
  withAdapterIntent,
  withRunnerIntent,
  withServiceIntent,
  type Composition,
} from '../src/lifecycle/composition.ts'
import {
  restartAll,
  startAdapters,
  startAll,
  startRunners,
  startServices,
  stopAdapters,
  stopAll,
  stopRunners,
  stopServices,
} from '../src/lifecycle/index.ts'
import type { AdapterLifecycleDeps } from '../src/lifecycle/adapters.ts'
import type { RunnerLifecycleDeps } from '../src/lifecycle/runners.ts'
import type { ServicesLifecycleDeps } from '../src/lifecycle/services.ts'
import type { ControlResult } from '../src/state/control.ts'
import { removeServicesState, writeServicesState } from '../src/state/services.ts'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'
import { resolvePorts, type Ports } from '../src/ports.ts'
import {
  hubRunnerHeld,
  readHubRunnerControl,
  writeHubRunnerControl,
  writeHubRunnerHold,
} from '../src/runner/hub-control.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

type Setup = {
  paths: ClaraPaths
  ports: Ports
  env: NodeJS.ProcessEnv
}

function tempSetup(): Setup {
  const root = mkdtempSync(join(tmpdir(), 'clara-lifecycle-ops-'))
  roots.push(root)
  const env: NodeJS.ProcessEnv = {
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
  }
  return { paths: resolvePaths(env), ports: resolvePorts(env), env }
}

function adapterRecord(kind: AdapterInstallRecord['kind']): AdapterInstallRecord {
  return {
    kind,
    version: '1.0.0',
    platform: 'linux-x64',
    path: join('/tmp', 'clara-adapter', kind),
    installedAt: '2026-01-01T00:00:00.000Z',
  }
}

function controlResult(
  action: 'start' | 'stop' | 'restart',
  services: string[],
  state: 'running' | 'stopped' | 'failed' = action === 'stop' ? 'stopped' : 'running'
): ControlResult {
  return {
    schemaVersion: 1,
    id: 'test',
    supervisorPid: process.pid,
    action,
    ok: state !== 'failed',
    services: services.map((name) => ({
      name: name as ControlResult['services'][number]['name'],
      state,
      already: false,
    })),
    finishedAt: new Date().toISOString(),
  }
}

function writeLiveStack(
  paths: ClaraPaths,
  names: readonly ('hub' | 'engine' | 'lab' | 'panel' | 'web')[]
): void {
  writeServicesState(paths.stateFile, {
    schemaVersion: 1,
    supervisor: {
      pid: process.pid,
      startedAt: new Date().toISOString(),
      services: [...names],
      desired: [...names],
      state: 'running',
    },
    services: Object.fromEntries(
      names.map((name) => [
        name,
        { pid: process.pid, state: 'running' as const, port: 1, restarts: 0 },
      ])
    ),
    updatedAt: new Date().toISOString(),
  })
}

describe('adapter lifecycle', () => {
  it('sets intent and starts/stops scoped adapters', async () => {
    const { paths, env } = tempSetup()
    saveAdapterRecord(adapterRecord('opencode'), paths)
    let runtime: 'stopped' | 'running' = 'stopped'
    const calls: string[] = []
    const deps: AdapterLifecycleDeps = {
      runtimeState: () => runtime,
      performStart: async (record) => {
        calls.push(`start:${record.kind}`)
        runtime = 'running'
        return { ok: true }
      },
      performStop: async (record) => {
        calls.push(`stop:${record.kind}`)
        runtime = 'stopped'
        return { ok: true }
      },
    }

    const started = await startAdapters({ paths, env, kinds: ['opencode'], deps })
    expect(started.ok).toBe(true)
    expect(started.items[0]).toMatchObject({ name: 'opencode', state: 'running', desired: true })
    expect(readComposition(paths, env).adapters.opencode).toBe(true)

    const stopped = await stopAdapters({ paths, env, kinds: ['opencode'], deps })
    expect(stopped.ok).toBe(true)
    expect(stopped.items[0]).toMatchObject({ name: 'opencode', state: 'stopped', desired: false })
    expect(readComposition(paths, env).adapters.opencode).toBe(false)
    expect(calls).toEqual(['start:opencode', 'stop:opencode'])
  })

  it('retains desired intent when an adapter is unreachable', async () => {
    const { paths, env } = tempSetup()
    saveAdapterRecord(adapterRecord('pi'), paths)
    const deps: AdapterLifecycleDeps = {
      runtimeState: () => 'stopped',
      performStart: async () => ({ ok: false, state: 'unreachable', error: 'boom' }),
    }
    const result = await startAdapters({ paths, env, kinds: ['pi'], deps })
    expect(result.ok).toBe(false)
    expect(result.items[0]).toMatchObject({
      name: 'pi',
      state: 'unreachable',
      desired: true,
      error: 'boom',
    })
    expect(readComposition(paths, env).adapters.pi).toBe(true)
  })

  it('stops every installed adapter globally without changing intent', async () => {
    const { paths, env } = tempSetup()
    saveAdapterRecord(adapterRecord('opencode'), paths)
    updateComposition(paths, (current) => withAdapterIntent(current, 'opencode', true), env)
    const deps: AdapterLifecycleDeps = {
      runtimeState: () => 'running',
      performStop: async (record) => {
        if (record.kind === 'opencode') return { ok: true }
        return { ok: false, error: 'unexpected' }
      },
    }
    const result = await stopAdapters({ paths, env, deps })
    expect(result.ok).toBe(true)
    expect(result.items[0]).toMatchObject({ name: 'opencode', state: 'stopped', desired: true })
    expect(readComposition(paths, env).adapters.opencode).toBe(true)
  })

  it('starts only desired adapters globally without enabling stopped ones', async () => {
    const { paths, env } = tempSetup()
    saveAdapterRecord(adapterRecord('opencode'), paths)
    saveAdapterRecord(adapterRecord('claude'), paths)
    updateComposition(paths, (current) => withAdapterIntent(current, 'opencode', true), env)
    let runtime: 'stopped' | 'running' = 'stopped'
    const calls: string[] = []
    const deps: AdapterLifecycleDeps = {
      runtimeState: () => runtime,
      performStart: async (record) => {
        calls.push(`start:${record.kind}`)
        runtime = 'running'
        return { ok: true }
      },
    }
    const result = await startAdapters({ paths, env, deps })
    expect(result.ok).toBe(true)
    expect(result.items.map((item) => [item.name, item.desired])).toEqual([['opencode', true]])
    expect(calls).toEqual(['start:opencode'])
    expect(readComposition(paths, env).adapters).toMatchObject({
      opencode: true,
      claude: false,
    })
  })
})

describe('runner lifecycle', () => {
  it('scoped start sets intent, enables the control, and clears a hold', async () => {
    const { paths, env } = tempSetup()
    writeHubRunnerHold(paths, env)
    const deps: RunnerLifecycleDeps = {
      supervisorRunning: () => false,
      engineReachable: async () => true,
      spawnManager: async () => ({ pid: 4242 }),
    }
    const result = await startRunners({ paths, env, runners: ['hub'], deps })
    expect(result.ok).toBe(true)
    expect(result.items[0]).toMatchObject({ name: 'hub', state: 'running', desired: true })
    expect(readComposition(paths, env).runners.hub).toBe(true)
    expect(readHubRunnerControl(paths, env).enabled).toBe(true)
    expect(hubRunnerHeld(paths, env)).toBe(false)
  })

  it('reports an unreachable engine while retaining runner intent', async () => {
    const { paths, env } = tempSetup()
    const deps: RunnerLifecycleDeps = {
      supervisorRunning: () => false,
      engineReachable: async () => false,
      spawnManager: async () => ({ pid: 4242 }),
    }
    const result = await startRunners({ paths, env, runners: ['hub'], deps })
    expect(result.ok).toBe(false)
    expect(result.items[0]).toMatchObject({
      name: 'hub',
      state: 'unreachable',
      desired: true,
    })
    expect(readComposition(paths, env).runners.hub).toBe(true)
  })

  it('global start with a live supervisor skips the engine gate and does not spawn a manager', async () => {
    const { paths, env } = tempSetup()
    updateComposition(
      paths,
      (current) => withServiceIntent(withRunnerIntent(current, 'hub', true), 'engine', false),
      env
    )
    writeHubRunnerHold(paths, env)
    let engineChecks = 0
    let spawns = 0
    const deps: RunnerLifecycleDeps = {
      supervisorRunning: () => true,
      engineReachable: async () => {
        engineChecks += 1
        return false
      },
      spawnManager: async () => {
        spawns += 1
        return { error: 'unexpected spawn' }
      },
    }
    const result = await startRunners({ paths, env, deps })
    expect(result.ok).toBe(true)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      kind: 'runner',
      name: 'hub',
      state: 'running',
      desired: true,
    })
    const composition = readComposition(paths, env)
    expect(composition.runners.hub).toBe(true)
    expect(composition.services.engine).toBe(false)
    expect(readHubRunnerControl(paths, env).enabled).toBe(true)
    expect(hubRunnerHeld(paths, env)).toBe(false)
    expect(engineChecks).toBe(0)
    expect(spawns).toBe(0)
  })

  it('global start without a supervisor still requires a reachable engine', async () => {
    const { paths, env } = tempSetup()
    updateComposition(paths, (current) => withRunnerIntent(current, 'hub', true), env)
    let spawns = 0
    const deps: RunnerLifecycleDeps = {
      supervisorRunning: () => false,
      engineReachable: async () => false,
      spawnManager: async () => {
        spawns += 1
        return { error: 'unexpected spawn' }
      },
    }
    const result = await startRunners({ paths, env, deps })
    expect(result.ok).toBe(false)
    expect(result.items[0]).toMatchObject({
      kind: 'runner',
      name: 'hub',
      state: 'unreachable',
      desired: true,
      error: 'The engine is not reachable.',
    })
    expect(readComposition(paths, env).runners.hub).toBe(true)
    expect(spawns).toBe(0)
  })

  it('scoped start still requires a reachable engine while a supervisor is live', async () => {
    const { paths, env } = tempSetup()
    updateComposition(paths, (current) => withRunnerIntent(current, 'hub', true), env)
    let engineChecks = 0
    let spawns = 0
    const deps: RunnerLifecycleDeps = {
      supervisorRunning: () => true,
      engineReachable: async () => {
        engineChecks += 1
        return false
      },
      spawnManager: async () => {
        spawns += 1
        return { error: 'unexpected spawn' }
      },
    }
    const result = await startRunners({ paths, env, runners: ['hub'], deps })
    expect(result.ok).toBe(false)
    expect(engineChecks).toBe(1)
    expect(spawns).toBe(0)
    expect(result.items[0]).toMatchObject({
      kind: 'runner',
      name: 'hub',
      state: 'unreachable',
      desired: true,
      error: 'The engine is not reachable.',
    })
    expect(readComposition(paths, env).runners.hub).toBe(true)
  })

  it('startAll succeeds with engine off and a live supervisor owning the hub runner', async () => {
    const { paths, ports, env } = tempSetup()
    updateComposition(
      paths,
      (current) => withServiceIntent(withRunnerIntent(current, 'hub', true), 'engine', false),
      env
    )
    writeLiveStack(paths, ['hub'])
    let engineChecks = 0
    let spawns = 0
    const result = await startAll({
      paths,
      ports,
      env,
      deps: {
        services: {
          liveState: () => undefined,
          startStack: async () => 0,
        },
        runners: {
          engineReachable: async () => {
            engineChecks += 1
            return false
          },
          spawnManager: async () => {
            spawns += 1
            return { error: 'unexpected spawn' }
          },
        },
      },
    })
    expect(result.ok).toBe(true)
    expect(result.items.find((item) => item.kind === 'runner')).toMatchObject({
      name: 'hub',
      state: 'running',
      desired: true,
    })
    expect(engineChecks).toBe(0)
    expect(spawns).toBe(0)
    expect(readComposition(paths, env)).toMatchObject({
      services: { engine: false },
      runners: { hub: true },
    })
  })

  it('scoped stop updates intent and disables the hub control', async () => {
    const { paths, env } = tempSetup()
    setRunnerIntent(paths, 'hub', true, env)
    writeHubRunnerControl(paths, { enabled: true, workspaces: [] }, env)
    const result = await stopRunners({ paths, env, runners: ['hub'] })
    expect(result.ok).toBe(true)
    expect(result.items[0]).toMatchObject({ name: 'hub', state: 'stopped', desired: false })
    expect(readComposition(paths, env).runners.hub).toBe(false)
    expect(readHubRunnerControl(paths, env).enabled).toBe(false)
  })

  it('global stop preserves intent and hub.json while removing consumers', async () => {
    const { paths, env } = tempSetup()
    setRunnerIntent(paths, 'hub', true, env)
    writeHubRunnerControl(paths, { enabled: true, workspaces: [{ path: '/work' }] }, env)
    writeConsumer(env, {
      id: 'hub:supervisor:1',
      kind: 'hub',
      pid: process.pid,
      machine: 'host',
      workspaces: [],
      labels: [],
      capabilities: ['script'],
      updatedAt: Date.now(),
    })
    expect(readConsumers(env)).toHaveLength(1)

    const result = await stopRunners({ paths, env, preserveIntent: true })
    expect(result.ok).toBe(true)
    expect(result.items[0]).toMatchObject({ name: 'hub', state: 'stopped', desired: true })
    expect(readComposition(paths, env).runners.hub).toBe(true)
    expect(readHubRunnerControl(paths, env)).toEqual({
      enabled: true,
      workspaces: [{ path: '/work' }],
    })
    expect(readConsumers(env)).toHaveLength(0)
    expect(hubRunnerHeld(paths, env)).toBe(true)
  })
})

describe('service lifecycle', () => {
  it('scoped start sets intent and starts hub first', async () => {
    const { paths, ports, env } = tempSetup()
    const calls: (readonly string[])[] = []
    const deps: ServicesLifecycleDeps = {
      startStack: async (options) => {
        calls.push([...options.services])
        return 0
      },
      liveState: () => undefined,
    }
    const result = await startServices({
      paths,
      ports,
      env,
      services: ['web'],
      deps,
    })
    expect(result.ok).toBe(true)
    expect(calls).toEqual([['hub', 'web']])
    expect(readComposition(paths, env).services.web).toBe(true)
    expect(result.items.map((item) => item.name)).toEqual(['hub', 'web'])
  })

  it('scoped stop disables intent and stops the target', async () => {
    const { paths, ports, env } = tempSetup()
    setServiceIntent(paths, 'web', true, env)
    setServiceIntent(paths, 'engine', true, env)
    const result = await stopServices({
      paths,
      ports,
      env,
      services: ['web'],
      deps: { liveState: () => undefined },
    })
    expect(result.ok).toBe(true)
    expect(result.items[0]).toMatchObject({ name: 'web', state: 'stopped', desired: false })
    const composition = readComposition(paths, env)
    expect(composition.services.web).toBe(false)
    expect(composition.services.engine).toBe(true)
  })

  it('retains service intent and reports failures when start fails', async () => {
    const { paths, ports, env } = tempSetup()
    const result = await startServices({
      paths,
      ports,
      env,
      services: ['engine'],
      deps: {
        startStack: async () => 1,
        liveState: () => undefined,
      },
    })
    expect(result.ok).toBe(false)
    expect(result.failures.map((entry) => entry.name)).toEqual(['hub', 'engine'])
    expect(readComposition(paths, env).services.engine).toBe(true)
  })

  it('top-level stop orders adapters, runner, optional services, then hub and preserves intent', async () => {
    const { paths, ports, env } = tempSetup()
    const initial: Composition = updateComposition(
      paths,
      (current) =>
        withRunnerIntent(
          withAdapterIntent(
            withServiceIntent(withServiceIntent(current, 'engine', true), 'web', true),
            'opencode',
            true
          ),
          'hub',
          true
        ),
      env
    )
    setServiceIntent(paths, 'panel', true, env)
    const expected = readComposition(paths, env)
    saveAdapterRecord(adapterRecord('opencode'), paths)
    writeLiveStack(paths, ['hub', 'engine', 'panel', 'web'])
    const calls: string[] = []
    const deps = {
      adapters: {
        runtimeState: () => 'running' as const,
        performStop: async () => {
          calls.push('adapter:opencode')
          return { ok: true }
        },
      } satisfies AdapterLifecycleDeps,
      runners: {
        performStop: async () => {
          calls.push('runner:hub')
          return { ok: true }
        },
      } satisfies RunnerLifecycleDeps,
      services: {
        control: async (_paths, action, services) => {
          calls.push(`control:${action}:${services.join(',')}`)
          return controlResult(action, [...services], 'stopped')
        },
        stopStack: async () => {
          calls.push('stack:stop')
          return { code: 0, cleaned: [], survivors: [], escalated: false }
        },
      } satisfies ServicesLifecycleDeps,
    }

    const result = await stopAll({ paths, ports, env, deps })
    expect(result.ok).toBe(true)
    expect(result.action).toBe('stop')
    expect(calls).toEqual([
      'adapter:opencode',
      'runner:hub',
      'control:stop:web,panel,engine',
      'stack:stop',
    ])
    expect(readComposition(paths, env)).toEqual(expected)
    expect(result.items.at(-1)).toMatchObject({ kind: 'service', name: 'hub', state: 'stopped' })
    expect(initial.services.web).toBe(true)
  })

  it('top-level restart stops everything then starts desired composition with hub first', async () => {
    const { paths, ports, env } = tempSetup()
    updateComposition(
      paths,
      (current) =>
        withRunnerIntent(
          withAdapterIntent(withServiceIntent(current, 'web', true), 'opencode', true),
          'hub',
          true
        ),
      env
    )
    const expected = readComposition(paths, env)
    saveAdapterRecord(adapterRecord('opencode'), paths)
    writeLiveStack(paths, ['hub', 'web'])
    const calls: string[] = []
    let adapterRuntime: 'running' | 'stopped' = 'running'
    const deps = {
      adapters: {
        runtimeState: () => adapterRuntime,
        performStop: async () => {
          calls.push('adapter:stop')
          adapterRuntime = 'stopped'
          return { ok: true }
        },
        performStart: async () => {
          calls.push('adapter:start')
          adapterRuntime = 'running'
          return { ok: true }
        },
      } satisfies AdapterLifecycleDeps,
      runners: {
        performStop: async () => {
          calls.push('runner:stop')
          return { ok: true }
        },
        performStart: async () => {
          calls.push('runner:start')
          return { ok: true }
        },
      } satisfies RunnerLifecycleDeps,
      services: {
        control: async (_paths, action, services) => {
          calls.push(`control:${action}:${services.join(',')}`)
          return controlResult(action, [...services], 'stopped')
        },
        stopStack: async () => {
          calls.push('stack:stop')
          removeServicesState(paths.stateFile)
          return { code: 0, cleaned: [], survivors: [], escalated: false }
        },
        startStack: async (options) => {
          calls.push(`stack:start:${options.services.join(',')}`)
          return 0
        },
      } satisfies ServicesLifecycleDeps,
    }

    const result = await restartAll({ paths, ports, env, deps })
    expect(result.ok).toBe(true)
    expect(calls).toEqual([
      'adapter:stop',
      'runner:stop',
      'control:stop:web',
      'stack:stop',
      'stack:start:hub,web',
      'adapter:start',
      'runner:start',
    ])
    expect(readComposition(paths, env)).toEqual(expected)
  })
})

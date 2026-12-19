import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import { updateComposition, withServiceIntent } from '../src/lifecycle/composition.ts'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'
import { resolvePorts, type Ports } from '../src/ports.ts'
import { controlServices } from '../src/service/control.ts'
import { waitFor } from '../src/service/probe.ts'
import { readServicesState } from '../src/state/services.ts'
import { writeStopRequest } from '../src/state/stop-request.ts'
import { superviseServices } from '../src/supervisor/args.ts'
import { runSupervisor } from '../src/supervisor/run.ts'
import { readHubRunnerControl } from '../src/runner/hub-control.ts'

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
  const root = mkdtempSync(join(tmpdir(), 'clara-supervisor-control-'))
  roots.push(root)
  const env: NodeJS.ProcessEnv = {
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
  }
  return { paths: resolvePaths(env), ports: resolvePorts(env), env }
}

class FakeChild extends EventEmitter {
  readonly pid: number
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  private readonly onKill?: (signal: NodeJS.Signals) => void

  constructor(pid: number, onKill?: (signal: NodeJS.Signals) => void) {
    super()
    this.pid = pid
    this.onKill = onKill
  }

  kill(signal: NodeJS.Signals): boolean {
    this.onKill?.(signal)
    this.signalCode = signal
    this.exitCode = signal === 'SIGKILL' ? 137 : 0
    queueMicrotask(() => this.emit('exit', this.exitCode, signal))
    return true
  }
}

function fakeSpawner(
  events: string[] = [],
  options: { namedEvents?: boolean } = {}
): (name: string) => ChildProcess {
  let pid = 10_000
  return (name: string) => {
    if (options.namedEvents) events.push(`spawn:${name}`)
    const child = new FakeChild(pid++, (signal) => {
      if (options.namedEvents) events.push(`kill:${name}:${signal}`)
    })
    return child as unknown as ChildProcess
  }
}

async function stopSupervisor(paths: ClaraPaths, running: Promise<number>): Promise<number> {
  writeStopRequest(paths.stopRequestFile, {
    schemaVersion: 1,
    supervisorPid: process.pid,
    requestedAt: new Date().toISOString(),
  })
  return running
}

describe('supervisor lifecycle control', () => {
  it('runs hub-only, adds and removes panel dynamically, and survives stopping the last child', async () => {
    const { paths, ports, env } = tempSetup()
    const spawned: string[] = []
    const spawn = fakeSpawner(spawned, { namedEvents: true })
    const running = runSupervisor({
      services: ['hub'],
      paths,
      ports,
      env,
      pollMs: 5,
      convergeLocal: false,
      hooks: {
        spawnService: (name) => spawn(name),
        healthy: async () => true,
      },
    })
    try {
      expect(
        await waitFor(
          () => readServicesState(paths.stateFile)?.services.hub?.state === 'running',
          2_000,
          10
        )
      ).toBe(true)
      expect(readServicesState(paths.stateFile)?.supervisor.desired).toEqual(['hub'])
      expect(spawned).toEqual(['spawn:hub'])

      const startedPanel = await controlServices(paths, 'start', ['panel'], {
        timeoutMs: 2_000,
        pollMs: 5,
      })
      expect(startedPanel.ok).toBe(true)
      expect(startedPanel.services[0]).toMatchObject({ name: 'panel', state: 'running' })
      expect(readServicesState(paths.stateFile)?.supervisor.desired).toEqual(['hub', 'panel'])
      expect(readServicesState(paths.stateFile)?.services.panel?.state).toBe('running')

      const stoppedPanel = await controlServices(paths, 'stop', ['panel'], {
        timeoutMs: 2_000,
        pollMs: 5,
      })
      expect(stoppedPanel.ok).toBe(true)
      expect(readServicesState(paths.stateFile)?.supervisor.desired).toEqual(['hub'])
      expect(readServicesState(paths.stateFile)?.services.panel?.state).toBe('stopped')

      const stoppedHub = await controlServices(paths, 'stop', ['hub'], {
        timeoutMs: 2_000,
        pollMs: 5,
      })
      expect(stoppedHub.ok).toBe(true)
      const afterHub = readServicesState(paths.stateFile)
      expect(afterHub).toBeDefined()
      expect(afterHub?.supervisor.state).toBe('running')
      expect(afterHub?.supervisor.desired).toEqual(['hub'])
      expect(afterHub?.services.hub?.state).toBe('stopped')
    } finally {
      await stopSupervisor(paths, running)
    }
    expect(readServicesState(paths.stateFile)).toBeUndefined()
  })

  it('restarts requested services with hub stopped last and started first', async () => {
    const { paths, ports, env } = tempSetup()
    const events: string[] = []
    const spawn = fakeSpawner(events, { namedEvents: true })
    const running = runSupervisor({
      services: ['hub', 'web'],
      paths,
      ports,
      env,
      pollMs: 5,
      convergeLocal: false,
      hooks: {
        spawnService: (name) => spawn(name),
        healthy: async () => true,
        runnerManagerOptions: { intervalMs: 60_000 },
      },
    })
    try {
      expect(
        await waitFor(
          () =>
            readServicesState(paths.stateFile)?.services.hub?.state === 'running' &&
            readServicesState(paths.stateFile)?.services.web?.state === 'running',
          2_000,
          10
        )
      ).toBe(true)
      events.length = 0

      const result = await controlServices(paths, 'restart', ['hub', 'web'], {
        timeoutMs: 2_000,
        pollMs: 5,
      })
      expect(result.ok).toBe(true)
      expect(events.filter((entry) => entry.startsWith('kill:'))).toEqual([
        'kill:web:SIGTERM',
        'kill:hub:SIGTERM',
      ])
      expect(events.filter((entry) => entry.startsWith('spawn:'))).toEqual([
        'spawn:hub',
        'spawn:web',
      ])
      expect(result.services.map((entry) => entry.name)).toEqual(['hub', 'web'])
    } finally {
      await stopSupervisor(paths, running)
    }
  })

  it('boots the desired composition and converges local adapters and runners last', async () => {
    const { paths, ports, env } = tempSetup()
    updateComposition(
      paths,
      (current) => withServiceIntent(withServiceIntent(current, 'engine', true), 'panel', true),
      env
    )
    const bootServices = superviseServices([], { paths, env })
    expect(bootServices).toEqual(['hub', 'engine', 'panel'])
    const events: string[] = []
    const spawn = fakeSpawner(events, { namedEvents: true })
    const running = runSupervisor({
      services: bootServices,
      paths,
      ports,
      env,
      pollMs: 5,
      hooks: {
        spawnService: (name) => spawn(name),
        healthy: async () => true,
        convergeAdapters: async () => {
          events.push('converge:adapters')
        },
        convergeRunners: async () => {
          events.push('converge:runners')
        },
        runnerManagerOptions: { intervalMs: 60_000 },
      },
    })
    try {
      expect(await waitFor(() => events.includes('converge:runners'), 2_000, 10)).toBe(true)
      expect(events).toEqual([
        'spawn:hub',
        'spawn:engine',
        'spawn:panel',
        'converge:adapters',
        'converge:runners',
      ])
      expect(readHubRunnerControl(paths, env).enabled).toBe(false)
    } finally {
      await stopSupervisor(paths, running)
    }
  })
})

import { EventEmitter } from 'node:events'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { ChildProcess } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'
import { resolvePorts, type Ports } from '../src/ports.ts'
import { resolveVoiceCommand, runVoiceProcess, voiceLaunchOptions } from '../src/serve/voice.ts'
import { probe, waitFor } from '../src/service/probe.ts'
import { probeExpectation, SPECS } from '../src/service/specs.ts'
import { controlServices } from '../src/service/control.ts'
import {
  defaultComposition,
  desiredServices,
  readComposition,
  writeComposition,
} from '../src/lifecycle/composition.ts'
import { readServicesState } from '../src/state/services.ts'
import { writeStopRequest } from '../src/state/stop-request.ts'
import { runSupervisor } from '../src/supervisor/run.ts'

const roots: string[] = []
const servers: Server[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempSetup(): { paths: ClaraPaths; ports: Ports; env: NodeJS.ProcessEnv } {
  const root = mkdtempSync(join(tmpdir(), 'clara-voice-service-'))
  roots.push(root)
  const env: NodeJS.ProcessEnv = {
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
  }
  return { paths: resolvePaths(env), ports: resolvePorts(env), env }
}

describe('voice service composition and launch options', () => {
  it('ships off by default and joins desired services only when enabled', () => {
    const { paths, env } = tempSetup()
    expect(defaultComposition().services.voice).toBe(false)
    expect(readComposition(paths, env).services.voice).toBe(false)
    writeComposition(
      paths,
      {
        ...defaultComposition(),
        services: { ...defaultComposition().services, voice: true },
      },
      env
    )
    expect(desiredServices(readComposition(paths, env))).toEqual(['hub', 'voice'])
  })

  it('reads CLARA_VOICE_PORT with a default of 8880 and points health at Blab', () => {
    expect(resolvePorts({}).voice).toBe(8880)
    expect(resolvePorts({ CLARA_VOICE_PORT: '8990' }).voice).toBe(8990)
    const ports = resolvePorts({})
    expect(SPECS.voice.serviceId).toBe('blab')
    expect(SPECS.voice.healthPath).toBe('/health')
    expect(SPECS.voice.port(ports)).toBe(8880)
    expect(SPECS.voice.url(ports)).toBe('http://127.0.0.1:8880')
    expect(SPECS.voice.env(ports)).toEqual({ CLARA_VOICE_PORT: '8880' })
    expect(probeExpectation(SPECS.voice)).toEqual({
      field: 'name',
      value: 'blab',
      statusOk: true,
    })
    expect(probeExpectation(SPECS.engine)).toBe('clara-engine')
  })

  it('resolves the executable and maps Clara config and port onto Blab', () => {
    expect(resolveVoiceCommand({})).toBe('blab')
    expect(resolveVoiceCommand({ CLARA_VOICE_COMMAND: ' /opt/blab ' })).toBe('/opt/blab')
    const ports = resolvePorts({ CLARA_VOICE_PORT: '9001' })
    expect(
      voiceLaunchOptions(
        {
          PATH: '/usr/bin',
          CLARA_VOICE_CONFIG_DIR: '/tmp/voice-config',
          BLAB_CONFIG_DIR: ' ',
        },
        ports
      )
    ).toEqual({
      command: 'blab',
      args: ['--port', '9001'],
      env: {
        PATH: '/usr/bin',
        CLARA_VOICE_CONFIG_DIR: '/tmp/voice-config',
        BLAB_CONFIG_DIR: '/tmp/voice-config',
      },
    })
    const explicit = voiceLaunchOptions(
      {
        CLARA_VOICE_COMMAND: '/opt/blab',
        CLARA_VOICE_CONFIG_DIR: '/tmp/clara-voice',
        BLAB_CONFIG_DIR: '/tmp/blab-own',
      },
      ports
    )
    expect(explicit.command).toBe('/opt/blab')
    expect(explicit.env.BLAB_CONFIG_DIR).toBe('/tmp/blab-own')
  })

  it('probes Blab health while keeping the service-identity probe for other services', async () => {
    let body: Record<string, unknown> = {
      status: 'ok',
      name: 'blab',
      version: '0.1.0',
      apiVersion: 1,
    }
    const server = createServer((_request, response) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(body))
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    expect(await probe(`${url}/health`, probeExpectation(SPECS.voice))).toMatchObject({
      ok: true,
      body: { status: 'ok', name: 'blab', version: '0.1.0' },
    })

    body = { status: 'ok', service: 'clara-engine' }
    expect(await probe(`${url}/health`, probeExpectation(SPECS.voice))).toMatchObject({
      ok: false,
      error: 'foreign',
    })
    expect(await probe(`${url}/health`, probeExpectation(SPECS.engine))).toMatchObject({
      ok: true,
    })

    body = { status: 'starting', name: 'blab' }
    expect(await probe(`${url}/health`, probeExpectation(SPECS.voice))).toMatchObject({
      ok: false,
      error: 'not-ready',
    })
  })
})

describe('voice service process handling', () => {
  it('reports a missing Blab executable with actionable guidance', async () => {
    const errors: string[] = []
    const code = await runVoiceProcess(
      {
        command: '/nonexistent/clara-blab-missing',
        args: [],
        env: process.env,
      },
      {
        info: () => undefined,
        error: (message) => errors.push(message),
      }
    )
    expect(code).toBe(127)
    expect(errors.join('\n')).toContain('The Blab executable')
    expect(errors.join('\n')).toContain('CLARA_VOICE_COMMAND')
  })

  it('reports a Blab process that exits non-zero instead of crashing', async () => {
    const errors: string[] = []
    const code = await runVoiceProcess(
      {
        command: process.execPath,
        args: ['-e', 'process.exit(3)'],
        env: process.env,
      },
      {
        info: () => undefined,
        error: (message) => errors.push(message),
      }
    )
    expect(code).toBe(3)
    expect(errors.join('\n')).toContain('Blab exited unexpectedly')
  })
})

class FakeChild extends EventEmitter {
  readonly pid: number
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null

  constructor(pid: number) {
    super()
    this.pid = pid
  }

  kill(signal: NodeJS.Signals): boolean {
    this.signalCode = signal
    this.exitCode = signal === 'SIGKILL' ? 137 : 0
    queueMicrotask(() => this.emit('exit', this.exitCode, signal))
    return true
  }
}

function fakeSpawner(): (name: string) => ChildProcess {
  let pid = 20_000
  return () => new FakeChild(pid++) as unknown as ChildProcess
}

async function stopSupervisor(paths: ClaraPaths, running: Promise<number>): Promise<number> {
  writeStopRequest(paths.stopRequestFile, {
    schemaVersion: 1,
    supervisorPid: process.pid,
    requestedAt: new Date().toISOString(),
  })
  return running
}

describe('voice service supervisor lifecycle', () => {
  it('starts, controls, and stops voice alongside the hub', async () => {
    const { paths, ports, env } = tempSetup()
    const running = runSupervisor({
      services: ['hub', 'voice'],
      paths,
      ports,
      env,
      pollMs: 5,
      convergeLocal: false,
      hooks: {
        spawnService: fakeSpawner(),
        healthy: async () => true,
      },
    })
    try {
      expect(
        await waitFor(
          () =>
            readServicesState(paths.stateFile)?.services.hub?.state === 'running' &&
            readServicesState(paths.stateFile)?.services.voice?.state === 'running',
          2_000,
          5
        )
      ).toBe(true)
      expect(readServicesState(paths.stateFile)?.supervisor.desired).toEqual(['hub', 'voice'])
      expect(readServicesState(paths.stateFile)?.services.voice?.port).toBe(8880)

      const stopped = await controlServices(paths, 'stop', ['voice'], {
        timeoutMs: 2_000,
        pollMs: 5,
      })
      expect(stopped.ok).toBe(true)
      expect(stopped.services[0]).toMatchObject({ name: 'voice', state: 'stopped' })
      expect(readServicesState(paths.stateFile)?.supervisor.desired).toEqual(['hub'])

      const started = await controlServices(paths, 'start', ['voice'], {
        timeoutMs: 2_000,
        pollMs: 5,
      })
      expect(started.ok).toBe(true)
      expect(started.services[0]).toMatchObject({ name: 'voice', state: 'running' })
      expect(readServicesState(paths.stateFile)?.supervisor.desired).toEqual(['hub', 'voice'])
    } finally {
      await stopSupervisor(paths, running)
    }
  })
})

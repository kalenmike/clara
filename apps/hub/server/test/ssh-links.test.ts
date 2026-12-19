import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerConfig } from '../src/config.ts'
import {
  SshLinkService,
  type SshCommandResult,
  type SshForwardExit,
  type SshForwardProcess,
  type SshForwardSpawnInput,
  type SshLinkConnection,
} from '../src/ssh/service.ts'
import {
  adapterServiceCommand,
  buildForwardArgs,
  buildRemoteCommandArgs,
  FORWARD_READY_COMMAND,
  FORWARD_READY_MARKER,
} from '../src/ssh/commands.ts'
import { boundAdapterLines } from '../src/ssh/logs.ts'

const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-ssh-links-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  vi.useRealTimers()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function config(dir: string): ServerConfig {
  return {
    local: { host: '127.0.0.1', bindHost: '127.0.0.1', port: 8788 },
    pairingBaseUrl: 'https://clara.example',
    configDir: dir,
    configPath: join(dir, 'server.json'),
    dataDir: dir,
    dbPath: join(dir, 'clara.db'),
    registriesPath: join(dir, 'config.json'),
    registries: [],
    registryCacheDir: join(dir, 'cache', 'registry'),
    sources: {
      localHost: 'default',
      localBindHost: 'default',
      localPort: 'default',
      relayUrl: 'none',
      relayRoom: 'none',
      agentToken: 'none',
      pairingBaseUrl: 'default',
    },
  }
}

type FakeProcess = {
  args: string[]
  input: SshForwardSpawnInput
  killed: Array<NodeJS.Signals | undefined>
  exited: boolean
  emitLine: (line: string, stream?: 'stdout' | 'stderr') => void
  emitExit: (result?: Partial<SshForwardExit>) => void
}

type FakeCommandCall = {
  args: string[]
  timeoutMs: number
}

function remoteCommand(args: string[]): string {
  return args[args.length - 1] ?? ''
}

function responderState(): {
  calls: FakeCommandCall[]
  handler: (call: FakeCommandCall) => Promise<SshCommandResult> | SshCommandResult
  stopError?: string
  logsLines: (kind: string, tail: number) => string[]
  reportError?: string
  invalidLogsJson?: boolean
  settledStatus?: (kind: string) => boolean
} {
  const state = {
    calls: [] as FakeCommandCall[],
    stopError: undefined as string | undefined,
    reportError: undefined as string | undefined,
    invalidLogsJson: false,
    logsLines: (kind: string, tail: number) =>
      Array.from({ length: tail }, (_, index) => `${kind}-log-${index + 1}`),
    settledStatus: (kind: string) => kind === 'opencode',
    handler: (call: FakeCommandCall): SshCommandResult => {
      const command = remoteCommand(call.args)
      const kind = /clara-adapter-([a-z0-9_-]+)/.exec(command)?.[1] ?? 'opencode'
      if (command.includes('service logs')) {
        if (state.invalidLogsJson) {
          return { stdout: 'not json', stderr: '', exitCode: 0 }
        }
        const tail = Number(/--tail (\d+)/.exec(command)?.[1] ?? '1')
        return {
          stdout: JSON.stringify({
            kind,
            lines: state.logsLines(kind, tail),
            ...(state.reportError ? { error: state.reportError } : {}),
          }),
          stderr: '',
          exitCode: 0,
        }
      }
      const sub = /service (status|start|stop)/.exec(command)?.[1] ?? 'status'
      if (sub === 'stop' && state.stopError) {
        return { stdout: '', stderr: state.stopError, exitCode: 1 }
      }
      const running = sub === 'stop' ? false : sub === 'start' ? true : state.settledStatus(kind)
      return {
        stdout: JSON.stringify({
          kind,
          running,
          service: 'process',
          ...(state.reportError ? { error: state.reportError } : {}),
        }),
        stderr: '',
        exitCode: 0,
      }
    },
  }
  return state
}

function harness(initialConnections: SshLinkConnection[] = []): {
  service: SshLinkService
  dir: string
  processes: FakeProcess[]
  commands: FakeCommandCall[]
  connections: SshLinkConnection[]
  state: ReturnType<typeof responderState>
  events: string[]
  localPort: { value: number | undefined }
  spawnFailure: { error?: string }
  spawnOptions: { autoReady: boolean; readySync: boolean }
  createService: (overrides?: {
    logMaxEntries?: number
    killGraceMs?: number
    readyTimeoutMs?: number
  }) => SshLinkService
} {
  const dir = tempDir()
  const processes: FakeProcess[] = []
  const connections = [...initialConnections]
  const state = responderState()
  const events: string[] = []
  const localPort: { value: number | undefined } = { value: 9901 }
  const spawnFailure: { error?: string } = {}
  const spawnOptions = { autoReady: true, readySync: false }
  const commands: FakeCommandCall[] = []

  const spawn = (input: SshForwardSpawnInput): SshForwardProcess => {
    if (spawnFailure.error) throw new Error(spawnFailure.error)
    const record: FakeProcess = {
      args: input.args,
      input,
      killed: [],
      exited: false,
      emitLine: (line, stream) => input.onLine(line, stream),
      emitExit: (result) => {
        if (record.exited) return
        record.exited = true
        input.onExit({ code: 0, signal: null, ...result })
      },
    }
    processes.push(record)
    if (spawnOptions.autoReady) {
      const announce = (): void => {
        if (!record.exited) record.emitLine(FORWARD_READY_MARKER, 'stdout')
      }
      if (spawnOptions.readySync) announce()
      else queueMicrotask(announce)
    }
    return {
      pid: 1000 + processes.length,
      kill: (signal) => {
        record.killed.push(signal)
        events.push('kill')
        record.emitExit({ code: 0, signal: signal ?? 'SIGTERM' })
      },
    }
  }

  const createService = (
    overrides: {
      logMaxEntries?: number
      killGraceMs?: number
      readyTimeoutMs?: number
    } = {}
  ) =>
    new SshLinkService({
      config: config(dir),
      connections: () => connections,
      localPort: () => localPort.value,
      spawn,
      runCommand: async (args, options) => {
        const call = { args, timeoutMs: options.timeoutMs }
        commands.push(call)
        state.calls.push(call)
        const command = remoteCommand(args)
        if (command.includes('service stop')) events.push('stop')
        return state.handler(call)
      },
      retryBaseMs: 10,
      retryMaxMs: 20,
      killGraceMs: overrides.killGraceMs ?? 50,
      commandTimeoutMs: 100,
      readyTimeoutMs: overrides.readyTimeoutMs,
      logMaxEntries: overrides.logMaxEntries,
      now: () => Date.UTC(2026, 0, 1, 0, 0, 0),
      log: () => undefined,
    })

  const service = createService()
  return {
    service,
    dir,
    processes,
    commands,
    connections,
    state,
    events,
    localPort,
    spawnFailure,
    spawnOptions,
    createService,
  }
}

function connection(overrides: Partial<SshLinkConnection> = {}): SshLinkConnection {
  return {
    id: 'harness-1',
    harnessId: 'harness-1',
    kind: 'opencode',
    label: 'OpenCode',
    fingerprint: 'offer-fingerprint',
    online: true,
    ...overrides,
  }
}

describe('SshLinkService', () => {
  it('validates, persists, loads, updates, and deletes links without runtime state', async () => {
    const fixture = harness()
    const created = fixture.service.create({
      name: 'Build host',
      alias: 'build-box',
      remotePort: 8788,
    })
    const link = created.link
    expect(link).toMatchObject({
      name: 'Build host',
      alias: 'build-box',
      remotePort: 8788,
      desired: 'down',
      state: 'stopped',
      reachable: false,
      adapters: [],
    })
    expect(link.since).toBe(link.createdAt)

    expect(() =>
      fixture.service.create({ hostname: 'bad host;rm', remotePort: 8788 })
    ).toThrowError(/hostname/i)
    expect(() => fixture.service.create({ hostname: 'host.example', remotePort: 0 })).toThrowError(
      /remote port/i
    )
    expect(() =>
      fixture.service.create({ hostname: 'host.example', remotePort: 65_536 })
    ).toThrowError(/remote port/i)
    expect(() => fixture.service.create({ alias: 'build-box', remotePort: 8788 })).toThrowError(
      /already forwards/i
    )
    expect(() => fixture.service.create({ alias: 'build-box', remotePort: 8789 })).toThrowError(
      /already forwards/i
    )
    expect(() =>
      fixture.service.create({ alias: 'build-box', remotePort: 8788, extra: true } as never)
    ).toThrowError(/Unknown field/i)

    const reused = fixture.service.ensureForTarget({ alias: 'build-box', remotePort: 8799 })
    expect(reused.link.id).toBe(link.id)
    expect(reused.link.remotePort).toBe(8788)

    const second = fixture.service.create({ hostname: 'other.example', remotePort: 8789 }).link
    expect(second.remotePort).toBe(8789)

    const file = JSON.parse(readFileSync(join(fixture.dir, 'ssh-links.json'), 'utf8')) as {
      links: Array<Record<string, unknown>>
    }
    expect(file.links).toHaveLength(2)
    expect(file.links[0]).not.toHaveProperty('state')
    expect(file.links[0]).not.toHaveProperty('reachable')
    expect(file.links[0]).toMatchObject({
      desired: 'down',
      alias: 'build-box',
    })

    const reloaded = fixture.createService()
    expect(reloaded.list().links.map((entry) => entry.id)).toEqual([link.id, second.id])
    expect(reloaded.list().links[0]).toMatchObject({
      name: 'Build host',
      desired: 'down',
      state: 'stopped',
      reachable: false,
    })

    const updated = await reloaded.update(link.id, {
      name: 'Renamed',
      hostname: 'direct.example',
      user: 'dev',
      port: 2222,
    })
    // Updating hostname without clearing the existing alias keeps the alias target.
    expect(updated.link.alias).toBe('build-box')
    const cleared = await reloaded.update(link.id, { alias: '', hostname: 'direct.example' })
    expect(cleared.link.alias).toBeUndefined()
    expect(cleared.link.hostname).toBe('direct.example')
    const direct = (await reloaded.update(link.id, { alias: '', remotePort: 8790 })).link
    expect(direct).toMatchObject({
      name: 'Renamed',
      hostname: 'direct.example',
      user: 'dev',
      port: 2222,
      remotePort: 8790,
    })
    await expect(
      reloaded.update(link.id, { hostname: 'third.example', port: 2222 })
    ).resolves.toMatchObject({
      link: { hostname: 'third.example' },
    })
    await expect(
      reloaded.update(second.id, { alias: 'build-box', remotePort: 8789, name: 'Second' })
    ).resolves.toMatchObject({ link: { name: 'Second', alias: 'build-box' } })
    await expect(
      reloaded.update(link.id, { alias: 'build-box', hostname: '' })
    ).rejects.toMatchObject({ code: 'ssh_link_exists' })
    await expect(
      reloaded.update(second.id, { remotePort: 8791, name: 'Second' })
    ).resolves.toMatchObject({ link: { name: 'Second', remotePort: 8791 } })

    await expect(reloaded.remove(link.id)).resolves.toEqual({ ok: true })
    expect(reloaded.list().links.map((entry) => entry.id)).toEqual([second.id])
  })

  it('opens one forward using the live local port, starts attached adapters, and derives running', async () => {
    const fixture = harness([connection()])
    const created = fixture.service.create({ name: 'Build', alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    expect(fixture.service.list().links[0]?.adapters).toEqual([
      {
        harnessId: 'harness-1',
        kind: 'opencode',
        label: 'OpenCode',
        state: 'stopped',
        online: true,
      },
    ])

    fixture.localPort.value = 9911
    const opened = await fixture.service.open(created.link.id)
    expect(fixture.processes).toHaveLength(1)
    expect(fixture.processes[0]?.args).toEqual([
      '-T',
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      'ExitOnForwardFailure=yes',
      '-o',
      'ConnectTimeout=10',
      '-o',
      'ServerAliveInterval=30',
      '-o',
      'ServerAliveCountMax=3',
      '-R',
      '127.0.0.1:9000:127.0.0.1:9911',
      'build-box',
      FORWARD_READY_COMMAND,
    ])
    expect(opened.link).toMatchObject({
      desired: 'up',
      state: 'running',
      reachable: true,
      adapters: [
        {
          harnessId: 'harness-1',
          state: 'running',
          online: true,
        },
      ],
    })
    expect(fixture.commands).toHaveLength(1)
    const command = remoteCommand(fixture.commands[0]?.args ?? [])
    expect(fixture.commands[0]?.args).toContain('build-box')
    expect(command).toContain('$HOME/.local/bin/clara-adapter-opencode')
    expect(command).toContain('service start --json')
    expect(fixture.commands[0]?.timeoutMs).toBe(100)
    expect(readFileSync(join(fixture.dir, 'ssh-links.json'), 'utf8')).toContain('"desired": "up"')

    // An already-open link does not spawn a second forward.
    await fixture.service.ensureOpen(created.link.id)
    expect(fixture.processes).toHaveLength(1)

    await fixture.service.close(created.link.id)
    expect(fixture.events).toContain('stop')
    expect(fixture.events).toContain('kill')
    fixture.localPort.value = 9922
    await fixture.service.open(created.link.id)
    expect(fixture.processes).toHaveLength(2)
    expect(fixture.processes[1]?.args).toContain('127.0.0.1:9000:127.0.0.1:9922')
  })

  it('waits for the readiness marker before reporting reachable, starting adapters, or logging it', async () => {
    const fixture = harness([connection()])
    fixture.spawnOptions.autoReady = false
    const created = fixture.service.create({ name: 'Build', alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')

    let opened = false
    const opening = fixture.service.open(created.link.id).then((response) => {
      opened = true
      return response
    })
    expect(fixture.processes).toHaveLength(1)
    expect(fixture.commands).toHaveLength(0)
    expect(fixture.service.list().links[0]).toMatchObject({
      desired: 'up',
      state: 'connecting',
      reachable: false,
    })
    expect(fixture.service.list().links[0]?.error).toBeUndefined()
    await Promise.resolve()
    expect(opened).toBe(false)

    fixture.processes[0]?.emitLine(`\r${FORWARD_READY_MARKER}\r`, 'stdout')
    const response = await opening
    expect(response.link).toMatchObject({
      desired: 'up',
      state: 'running',
      reachable: true,
      adapters: [{ harnessId: 'harness-1', state: 'running', online: true }],
    })
    expect(fixture.commands).toHaveLength(1)
    const linkLogs = await fixture.service.logs(created.link.id, { source: 'link' })
    expect(linkLogs.entries).toEqual([])
  })

  it('handles a readiness marker delivered during spawn', async () => {
    const fixture = harness()
    fixture.spawnOptions.autoReady = true
    fixture.spawnOptions.readySync = true
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    const opened = await fixture.service.open(created.link.id)
    expect(opened.link).toMatchObject({ desired: 'up', state: 'open', reachable: true })
    expect(fixture.processes).toHaveLength(1)
    const logs = await fixture.service.logs(created.link.id, { source: 'link' })
    expect(logs.entries).toEqual([])
  })

  it('reuses a connecting forward across ensureOpen and refresh without duplicate spawns', async () => {
    const fixture = harness([connection()])
    fixture.spawnOptions.autoReady = false
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')

    let openDone = false
    let ensureDone = false
    let refreshDone = false
    const opening = fixture.service.open(created.link.id).then((response) => {
      openDone = true
      return response
    })
    const ensuring = fixture.service.ensureOpen(created.link.id).then((response) => {
      ensureDone = true
      return response
    })
    const refreshing = fixture.service.refresh(created.link.id).then((response) => {
      refreshDone = true
      return response
    })
    expect(fixture.processes).toHaveLength(1)
    expect(fixture.commands).toHaveLength(0)
    await Promise.resolve()
    expect([openDone, ensureDone, refreshDone]).toEqual([false, false, false])

    fixture.processes[0]?.emitLine(FORWARD_READY_MARKER, 'stdout')
    const [opened, ensured, refreshed] = await Promise.all([opening, ensuring, refreshing])
    expect(fixture.processes).toHaveLength(1)
    expect(opened.link).toMatchObject({ desired: 'up', reachable: true })
    expect(ensured.link).toMatchObject({ desired: 'up', reachable: true })
    expect(refreshed.link).toMatchObject({ desired: 'up', reachable: true })
    expect(
      fixture.commands.some((call) => remoteCommand(call.args).includes('service start'))
    ).toBe(true)
    expect(
      fixture.commands.some((call) => remoteCommand(call.args).includes('service status'))
    ).toBe(true)
  })

  it('waits for the readiness marker before starting an attached adapter', async () => {
    const fixture = harness([connection()])
    fixture.spawnOptions.autoReady = false
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')

    let started = false
    const starting = fixture.service.startAdapter(created.link.id, 'harness-1').then((response) => {
      started = true
      return response
    })
    expect(fixture.processes).toHaveLength(1)
    expect(fixture.commands).toHaveLength(0)
    expect(fixture.service.list().links[0]).toMatchObject({
      desired: 'up',
      state: 'connecting',
      reachable: false,
    })
    await Promise.resolve()
    expect(started).toBe(false)

    fixture.processes[0]?.emitLine(FORWARD_READY_MARKER, 'stdout')
    const response = await starting
    expect(response.link).toMatchObject({
      state: 'running',
      reachable: true,
      adapters: [{ harnessId: 'harness-1', state: 'running', online: true }],
    })
    expect(fixture.commands).toHaveLength(1)
    expect(remoteCommand(fixture.commands[0]?.args ?? [])).toContain('service start --json')
  })

  it('records an early exit before readiness and retries while desired up', async () => {
    vi.useFakeTimers()
    const fixture = harness([connection()])
    fixture.spawnOptions.autoReady = false
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    const opening = fixture.service.open(created.link.id)
    expect(fixture.processes).toHaveLength(1)
    fixture.processes[0]?.emitLine('Permission denied (publickey)', 'stderr')
    fixture.processes[0]?.emitExit({ code: 255 })

    const failed = await opening
    expect(failed.link).toMatchObject({ desired: 'up', state: 'error', reachable: false })
    expect(failed.link.error).toContain('Permission denied')
    expect(fixture.processes).toHaveLength(1)
    expect(fixture.commands).toHaveLength(0)

    fixture.spawnOptions.autoReady = true
    await vi.advanceTimersByTimeAsync(10)
    await Promise.resolve()
    expect(fixture.processes).toHaveLength(2)
    expect(fixture.service.list().links[0]).toMatchObject({
      desired: 'up',
      state: expect.stringMatching(/^(open|running)$/),
      reachable: true,
    })
  })

  it('times out an unready forward, kills it, records an error, and retries', async () => {
    vi.useFakeTimers()
    const fixture = harness()
    fixture.spawnOptions.autoReady = false
    const service = fixture.createService({ readyTimeoutMs: 100 })
    const created = service.create({ alias: 'build-box', remotePort: 9000 })
    let settled = false
    const opening = service.open(created.link.id).then((response) => {
      settled = true
      return response
    })
    expect(fixture.processes).toHaveLength(1)
    expect(service.list().links[0]).toMatchObject({
      desired: 'up',
      state: 'connecting',
      reachable: false,
    })
    await vi.advanceTimersByTimeAsync(99)
    await Promise.resolve()
    expect(settled).toBe(false)
    expect(fixture.processes[0]?.killed).toEqual([])

    await vi.advanceTimersByTimeAsync(1)
    const failed = await opening
    expect(failed.link).toMatchObject({ desired: 'up', state: 'error', reachable: false })
    expect(failed.link.error).toMatch(/not become ready within 100ms/i)
    expect(failed.link.error).toContain('build-box')
    expect(fixture.processes[0]?.killed).toContain('SIGTERM')

    fixture.spawnOptions.autoReady = true
    await vi.advanceTimersByTimeAsync(10)
    await Promise.resolve()
    expect(fixture.processes).toHaveLength(2)
    expect(service.list().links[0]).toMatchObject({
      desired: 'up',
      state: 'open',
      reachable: true,
    })
    await service.closeAll()
  })

  it('falls back to the configured local port and validates explicit SSH targets', async () => {
    const fixture = harness()
    const created = fixture.service.create({
      hostname: 'host.example',
      user: 'dev',
      port: 2222,
      remotePort: 9100,
    })
    fixture.localPort.value = undefined
    await fixture.service.open(created.link.id)
    expect(fixture.processes[0]?.args).toEqual([
      '-T',
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      'ExitOnForwardFailure=yes',
      '-o',
      'ConnectTimeout=10',
      '-o',
      'ServerAliveInterval=30',
      '-o',
      'ServerAliveCountMax=3',
      '-p',
      '2222',
      '-R',
      '127.0.0.1:9100:127.0.0.1:8788',
      'dev@host.example',
      FORWARD_READY_COMMAND,
    ])
  })

  it('associates adapters by pairing fingerprint and requires the adapter to be online', async () => {
    const fixture = harness([
      connection({
        fingerprint: 'credential-fingerprint',
        fingerprints: ['credential-fingerprint', 'offer-fingerprint'],
        online: false,
      }),
      connection({
        id: 'other',
        harnessId: 'other',
        fingerprint: 'other-fingerprint',
        online: true,
      }),
    ])
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    const opened = await fixture.service.open(created.link.id)
    expect(opened.link.adapters).toHaveLength(1)
    expect(opened.link.adapters[0]).toMatchObject({
      harnessId: 'harness-1',
      state: 'stopped',
      online: false,
    })
    expect(opened.link.state).toBe('open')

    fixture.connections[0]!.online = true
    const online = fixture.service.list().links[0]!
    expect(online.adapters[0]).toMatchObject({ state: 'running', online: true })
    expect(online.state).toBe('running')

    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    expect(fixture.service.list().links[0]?.adapters).toHaveLength(1)
  })

  it('stops one adapter while leaving the link open and the forward alive', async () => {
    const fixture = harness([connection()])
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    await fixture.service.open(created.link.id)

    const stopped = await fixture.service.stopAdapter(created.link.id, 'harness-1')
    expect(stopped.link).toMatchObject({
      desired: 'up',
      state: 'open',
      reachable: true,
      adapters: [{ harnessId: 'harness-1', state: 'stopped', online: true }],
    })
    expect(fixture.processes[0]?.killed).toEqual([])
    expect(fixture.commands.at(-1)?.args.at(-1)).toContain('service stop --json')
  })

  it('closes adapters first, records stop failures, then terminates the forward', async () => {
    const fixture = harness([connection()])
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    await fixture.service.open(created.link.id)
    fixture.events.length = 0

    const closed = await fixture.service.close(created.link.id)
    expect(fixture.events).toEqual(['stop', 'kill'])
    expect(closed.link).toMatchObject({
      desired: 'down',
      state: 'stopped',
      reachable: false,
      adapters: [{ harnessId: 'harness-1', state: 'stopped' }],
    })
    expect(readFileSync(join(fixture.dir, 'ssh-links.json'), 'utf8')).toContain('"desired": "down"')
  })

  it('records close errors when an adapter stop fails', async () => {
    const fixture = harness([connection()])
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    await fixture.service.open(created.link.id)
    fixture.state.stopError = 'permission denied'

    const closed = await fixture.service.close(created.link.id)
    expect(closed.link).toMatchObject({
      desired: 'down',
      state: 'stopped',
      reachable: false,
    })
    expect(closed.link.error).toContain('permission denied')
    expect(closed.link.adapters[0]).toMatchObject({
      state: 'error',
      error: expect.stringContaining('permission denied'),
    })
    expect(fixture.processes[0]?.killed).toHaveLength(1)
  })

  it('records errors when closing an unreachable link and does not retry', async () => {
    vi.useFakeTimers()
    const fixture = harness([connection()])
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    await fixture.service.open(created.link.id)
    fixture.processes[0]?.emitLine('Connection refused', 'stderr')
    fixture.processes[0]?.emitExit({ code: 255 })

    const errored = fixture.service.list().links[0]!
    expect(errored).toMatchObject({ desired: 'up', state: 'error', reachable: false })
    expect(errored.error).toContain('Connection refused')

    const closed = await fixture.service.close(created.link.id)
    expect(closed.link).toMatchObject({ desired: 'down', state: 'stopped', reachable: false })
    expect(closed.link.error).toContain('unreachable')
    expect(closed.link.adapters[0]).toMatchObject({
      state: 'error',
      error: expect.stringContaining('unreachable'),
    })
    const spawns = fixture.processes.length
    await vi.advanceTimersByTimeAsync(100)
    expect(fixture.processes).toHaveLength(spawns)
  })

  it('retries unexpected exits with capped backoff while desired up', async () => {
    vi.useFakeTimers()
    const fixture = harness()
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.open(created.link.id)
    expect(fixture.processes).toHaveLength(1)

    fixture.processes[0]?.emitLine('connection failed', 'stderr')
    fixture.processes[0]?.emitExit({ code: 255 })
    expect(fixture.service.list().links[0]).toMatchObject({
      desired: 'up',
      state: 'error',
      reachable: false,
    })
    expect(fixture.service.list().links[0]?.error).toContain('connection failed')

    await vi.advanceTimersByTimeAsync(9)
    expect(fixture.processes).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fixture.processes).toHaveLength(2)
    expect(fixture.service.list().links[0]).toMatchObject({ state: 'open', reachable: true })

    fixture.processes[1]?.emitExit({ code: 255 })
    await vi.advanceTimersByTimeAsync(10)
    expect(fixture.processes).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(10)
    expect(fixture.processes).toHaveLength(3)

    fixture.processes[2]?.emitExit({ code: 255 })
    await vi.advanceTimersByTimeAsync(20)
    expect(fixture.processes).toHaveLength(4)

    fixture.processes[3]?.emitExit({ code: 255 })
    await vi.advanceTimersByTimeAsync(20)
    expect(fixture.processes).toHaveLength(5)
  })

  it('handles spawn failure and shutdown without changing desired state', async () => {
    const fixture = harness()
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    fixture.spawnFailure.error = 'ssh binary missing'
    const opened = await fixture.service.open(created.link.id)
    expect(opened.link).toMatchObject({
      desired: 'up',
      state: 'error',
      reachable: false,
    })
    expect(opened.link.error).toContain('ssh binary missing')
    expect(fixture.processes).toHaveLength(0)

    const good = harness()
    const goodLink = good.service.create({ alias: 'build-box', remotePort: 9000 }).link
    await good.service.open(goodLink.id)
    await good.service.closeAll()
    expect(good.processes[0]?.killed).toEqual(['SIGTERM'])
    expect(good.service.list().links[0]).toMatchObject({ desired: 'up', reachable: false })
  })

  it('rejects arbitrary adapter kinds before running SSH and uses fixed remote commands', async () => {
    const fixture = harness([
      connection({
        kind: 'opencode; touch /tmp/pwned',
      }),
    ])
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    const opened = await fixture.service.open(created.link.id)
    expect(fixture.commands).toHaveLength(0)
    expect(opened.link.adapters[0]).toMatchObject({
      state: 'error',
      error: expect.stringContaining('kind'),
    })

    expect(adapterServiceCommand('opencode', 'status')).toBe(
      'bin="$HOME/.local/bin/clara-adapter-opencode"; if [ -x "$bin" ]; then exec "$bin" service status --json; else exec clara-adapter-opencode service status --json; fi'
    )
    expect(adapterServiceCommand('opencode', 'logs', { tail: 25 })).toContain(
      'service logs --tail 25 --json'
    )
    expect(() => adapterServiceCommand('OPENCODE', 'status')).toThrow(/kind/i)
    expect(() => adapterServiceCommand('opencode', 'logs', { tail: 0 })).toThrow(/tail/i)
    expect(() => adapterServiceCommand('opencode', 'logs', { tail: 501 })).toThrow(/tail/i)
    const forwardArgs = buildForwardArgs(
      { destination: 'build-box', label: 'build-box', targetKey: 'build-box' },
      8788,
      9000
    )
    expect(forwardArgs).toContain('127.0.0.1:8788:127.0.0.1:9000')
    expect(forwardArgs).not.toContain('-N')
    expect(forwardArgs).toEqual(expect.arrayContaining(['-o', 'ConnectTimeout=10']))
    expect(forwardArgs.at(-1)).toBe(FORWARD_READY_COMMAND)
    expect(FORWARD_READY_COMMAND).toContain(FORWARD_READY_MARKER)
    expect(FORWARD_READY_COMMAND).toContain('exec cat')
    expect(
      buildRemoteCommandArgs(
        { destination: 'build-box', label: 'build-box', targetKey: 'build-box' },
        'service start --json'
      )
    ).toEqual([
      '-T',
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      'ConnectTimeout=10',
      'build-box',
      'service start --json',
    ])
  })

  it('tails adapter logs with fixed --json commands, caches them, and bounds results', async () => {
    const fixture = harness([connection()])
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    await fixture.service.open(created.link.id)
    fixture.processes[0]?.emitLine('forward stdout')
    fixture.processes[0]?.emitLine('forward stderr', 'stderr')

    const linkOnly = await fixture.service.logs(created.link.id, { source: 'link', limit: 1 })
    expect(linkOnly.entries).toHaveLength(1)
    expect(linkOnly.entries[0]).toMatchObject({ source: 'link' })
    expect(linkOnly.truncated).toBe(true)

    fixture.state.logsLines = (kind, tail) =>
      Array.from({ length: tail }, (_, index) => `${kind} line ${index + 1}`)
    const adapter = await fixture.service.logs(created.link.id, {
      source: 'adapter',
      harnessId: 'harness-1',
      limit: 3,
    })
    const logCall = fixture.commands.at(-1)
    expect(remoteCommand(logCall?.args ?? [])).toContain('service logs --tail 3 --json')
    expect(adapter.entries.map((entry) => entry.line)).toEqual([
      'opencode line 1',
      'opencode line 2',
      'opencode line 3',
    ])
    expect(adapter.entries.every((entry) => entry.source === 'adapter')).toBe(true)
    expect(adapter.entries.every((entry) => entry.harnessId === 'harness-1')).toBe(true)
    expect(adapter.truncated).toBe(false)

    fixture.state.logsLines = (kind, tail) =>
      tail <= 3
        ? Array.from({ length: tail }, (_, index) => `${kind} line ${index + 1}`)
        : ['combined-1', 'combined-2']
    const combined = await fixture.service.logs(created.link.id, { limit: 10 })
    expect(combined.entries.some((entry) => entry.source === 'link')).toBe(true)
    expect(combined.entries.some((entry) => entry.source === 'adapter')).toBe(true)
    expect(combined.entries).toHaveLength(4)
    expect(combined.truncated).toBe(false)

    const bounded = await fixture.service.logs(created.link.id, { limit: 2 })
    expect(bounded.entries).toHaveLength(2)
    expect(bounded.truncated).toBe(true)
    await fixture.service.logs(created.link.id, {
      source: 'adapter',
      harnessId: 'harness-1',
      limit: 3,
    })

    const callsBeforeFailure = fixture.commands.length
    fixture.processes[0]?.emitExit({ code: 255 })
    const cached = await fixture.service.logs(created.link.id, {
      source: 'adapter',
      harnessId: 'harness-1',
      limit: 3,
    })
    expect(fixture.commands.length).toBe(callsBeforeFailure)
    expect(cached.entries.map((entry) => entry.line)).toEqual([
      'opencode line 1',
      'opencode line 2',
      'opencode line 3',
    ])
    expect(cached.truncated).toBe(true)
  })

  it('bounds adapter output and returns cached logs when a tail command fails', async () => {
    const fixture = harness([connection()])
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    await fixture.service.open(created.link.id)
    fixture.state.logsLines = (_kind, tail) =>
      Array.from({ length: tail }, (_, index) => `line-${index + 1}`)
    await fixture.service.logs(created.link.id, {
      source: 'adapter',
      harnessId: 'harness-1',
      limit: 4,
    })

    fixture.state.invalidLogsJson = true
    const fallback = await fixture.service.logs(created.link.id, {
      source: 'adapter',
      harnessId: 'harness-1',
      limit: 2,
    })
    expect(fallback.entries.map((entry) => entry.line)).toEqual(['line-3', 'line-4'])
    expect(fallback.truncated).toBe(true)
    expect(fixture.service.list().links[0]?.error).toContain('valid JSON')

    const bounded = boundAdapterLines(
      Array.from({ length: 600 }, (_, index) => `bounded-${index}`),
      500,
      128
    )
    expect(bounded.truncated).toBe(true)
    expect(bounded.lines.length).toBeLessThanOrEqual(500)
    expect(Buffer.byteLength(bounded.lines.join('\n'), 'utf8')).toBeLessThanOrEqual(128)

    await expect(fixture.service.logs(created.link.id, { limit: 0 })).rejects.toMatchObject({
      status: 400,
    })
  })

  it('refreshes adapter state with service status and refreshes missing forwards', async () => {
    const fixture = harness([connection()])
    const created = fixture.service.create({ alias: 'build-box', remotePort: 9000 })
    await fixture.service.attachFingerprint(created.link.id, 'offer-fingerprint')
    await fixture.service.open(created.link.id)
    fixture.state.settledStatus = () => false
    const refreshed = await fixture.service.refresh(created.link.id)
    expect(remoteCommand(fixture.commands.at(-1)?.args ?? [])).toContain('service status --json')
    expect(refreshed.link.adapters[0]).toMatchObject({ state: 'stopped' })
    expect(refreshed.link.state).toBe('open')
  })
})

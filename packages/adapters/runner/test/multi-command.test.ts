import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  parseMultiRunnerArgs,
  parseWorkspaces,
  readWorkspacesFile,
  runMultiRunnerCommand,
} from '../src/multi-command.ts'
import { readManagedRunner, writeManagedRunner, type RunnerConsumer } from '../src/device.ts'
import type { MultiRunner, MultiRunnerConfig } from '../src/multi.ts'
import type { RunnerLogger, RunnerWorkspace } from '../src/types.ts'

const roots: string[] = []

function tempDir(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-multi-command-'))
  roots.push(root)
  return root
}

function tempFile(content: string): string {
  const path = join(tempDir(), 'workspaces.json')
  writeFileSync(path, content)
  return path
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve))
}

async function waitFor(check: () => boolean, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (check()) return
    await new Promise((done) => setTimeout(done, 25))
  }
  if (!check()) throw new Error('condition did not become true')
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const quiet = { info: () => {}, warn: () => {}, error: () => {} }

describe('parseWorkspaces', () => {
  it('accepts both the wrapped and bare shapes', () => {
    const entries = [{ path: '/work/one', concurrency: 3, labels: ['gpu'] }]
    expect(parseWorkspaces({ workspaces: entries })).toEqual(entries)
    expect(parseWorkspaces(entries)).toEqual(entries)
  })

  it('drops invalid entries and invalid fields', () => {
    expect(
      parseWorkspaces([
        null,
        'not-an-entry',
        {},
        { path: '' },
        { path: '   ' },
        { path: '/ok', concurrency: 0, labels: ['a', '', 3] },
        { path: '/negative', concurrency: -1 },
        { path: '/fractional', concurrency: 1.5 },
      ])
    ).toEqual([{ path: '/ok', labels: ['a'] }, { path: '/negative' }, { path: '/fractional' }])
  })

  it('treats malformed shapes as empty', () => {
    expect(parseWorkspaces(null)).toEqual([])
    expect(parseWorkspaces({ workspaces: 'no' })).toEqual([])
    expect(parseWorkspaces('nope')).toEqual([])
  })
})

describe('readWorkspacesFile', () => {
  it('reads both shapes and tolerates malformed or missing files', () => {
    const wrapped = tempFile(JSON.stringify({ workspaces: [{ path: '/wrapped' }] }))
    expect(readWorkspacesFile(wrapped)).toEqual([{ path: '/wrapped' }])

    const bare = tempFile(JSON.stringify([{ path: '/bare' }]))
    expect(readWorkspacesFile(bare)).toEqual([{ path: '/bare' }])

    expect(readWorkspacesFile(tempFile('not json'))).toEqual([])
    expect(readWorkspacesFile(join(tempDir(), 'missing.json'))).toEqual([])
  })
})

describe('parseMultiRunnerArgs', () => {
  it('parses the hidden runner options', () => {
    expect(
      parseMultiRunnerArgs([
        '--workspaces-file',
        '/tmp/workspaces.json',
        '--id=runner-1',
        '--machine',
        'box',
        '--concurrency',
        '4',
        '--label',
        'gpu',
        '--workspace',
        '/work/one',
      ])
    ).toEqual({
      workspacesFile: '/tmp/workspaces.json',
      id: 'runner-1',
      machine: 'box',
      concurrency: 4,
      labels: ['gpu'],
      workspace: '/work/one',
    })
  })

  it('rejects invalid concurrency, missing values, and unknown options', () => {
    expect(() => parseMultiRunnerArgs(['--concurrency', '0'])).toThrow(
      '--concurrency needs a number'
    )
    expect(() => parseMultiRunnerArgs(['--workspace'])).toThrow('--workspace needs a value')
    expect(() => parseMultiRunnerArgs(['--wat'])).toThrow('unknown runner option: --wat')
  })
})

type MultiRecord = {
  config?: MultiRunnerConfig
  workspaces: RunnerWorkspace[]
  started: boolean
  stopped: boolean
}

function fakeMultiRunner(record: MultiRecord): (config: MultiRunnerConfig) => MultiRunner {
  return (config) => {
    record.config = config
    record.workspaces = [...(config.workspaces ?? [])]
    const id = config.id ?? 'fake-runner'
    return {
      id,
      async start() {
        record.started = true
      },
      async stop() {
        record.stopped = true
      },
      async setWorkspaces(workspaces) {
        record.workspaces = [...workspaces]
      },
      status() {
        return {
          id,
          runnerId: id,
          workspaces: record.workspaces.map((entry) => ({
            workspace: entry.path,
            registered: record.started && !record.stopped,
            active: 0,
            completed: 0,
            failed: 0,
          })),
          active: 0,
          completed: 0,
          failed: 0,
        }
      },
    }
  }
}

describe('runMultiRunnerCommand', () => {
  it('converges from the workspaces file and stops cleanly on a signal', async () => {
    const file = tempFile(
      JSON.stringify({
        workspaces: [{ path: '/work/a' }, { path: '/work/b', concurrency: 3, labels: ['gpu'] }],
      })
    )
    const env = {
      CLARA_ENGINE_URL: 'http://127.0.0.1:1',
      CLARA_ENGINE_TOKEN: 'secret',
    }
    const record: MultiRecord = { workspaces: [], started: false, stopped: false }
    let stop: (() => void) | undefined
    const exits: number[] = []
    const running = runMultiRunnerCommand(['--workspaces-file', file], {
      name: 'test',
      env,
      logger: quiet,
      createMultiRunner: fakeMultiRunner(record),
      onSignal: (_signal, handler) => {
        stop = handler
      },
      exit: (code) => {
        exits.push(code)
      },
      pollMs: 60_000,
    })

    await flush()

    expect(record.started).toBe(true)
    expect(record.workspaces.map((entry) => entry.path)).toEqual(['/work/a', '/work/b'])
    expect(record.config?.id).toBe(`clara-runner-test-${hostname()}-${process.pid}`)
    expect(record.config?.harness).toBe('clara-runner')
    expect(record.config?.machine).toBe(hostname())
    expect(record.config?.platform).toBe(`${process.platform}-${process.arch}`)
    expect(record.config?.capabilities).toEqual(['script'])
    expect(record.config?.url).toBe('http://127.0.0.1:1')
    expect(record.config?.token).toBe('secret')
    expect(record.config?.resolve?.()).toEqual({
      url: 'http://127.0.0.1:1',
      token: 'secret',
    })
    expect(stop).toBeTypeOf('function')

    stop?.()
    await running

    expect(record.stopped).toBe(true)
    expect(exits).toEqual([0])
  })
})

describe('runMultiRunnerCommand zero workspaces', () => {
  it('stays alive with zero workspaces and picks up later workspaces before stopping', async () => {
    const file = tempFile(JSON.stringify({ workspaces: [] }))
    const moduleUrl = new URL('../src/multi-command.ts', import.meta.url).href
    const script = [
      `import { runMultiRunnerCommand } from ${JSON.stringify(moduleUrl)}`,
      `const file = ${JSON.stringify(file)}`,
      'const fake = (config) => ({',
      '  id: config.id,',
      '  async start() {},',
      "  async stop() { process.stdout.write('STOPPED\\n') },",
      "  async setWorkspaces(workspaces) { process.stdout.write('WORKSPACES:' + workspaces.length + '\\n') },",
      '  status() { return { id: config.id, runnerId: config.id, workspaces: [], active: 0, completed: 0, failed: 0 } },',
      '})',
      "void runMultiRunnerCommand(['--workspaces-file', file], {",
      "  name: 'keepalive-test',",
      "  env: { CLARA_ENGINE_URL: 'http://127.0.0.1:1', CLARA_ENGINE_TOKEN: 'secret' },",
      '  logger: { info() {}, warn() {}, error() {} },',
      '  createMultiRunner: fake,',
      '  pollMs: 50,',
      '}).catch((error) => { process.stderr.write(String(error)); process.exit(1) })',
    ].join('\n')
    const child = spawn(
      process.execPath,
      ['--experimental-strip-types', '--input-type=module', '-e', script],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    )
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) => {
      child.once('exit', (code, signal) => done({ code, signal }))
    })

    try {
      await waitFor(() => stdout.includes('WORKSPACES:0'), 3_000)
      expect(child.exitCode).toBeNull()

      writeFileSync(file, JSON.stringify({ workspaces: [{ path: '/work/later' }] }))
      await waitFor(() => stdout.includes('WORKSPACES:1'), 3_000)

      child.kill('SIGTERM')
      const result = await exited
      expect(result).toEqual({ code: 0, signal: null })
      expect(stdout).toContain('STOPPED')
      expect(stderr).not.toContain('Error')
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    }
  }, 10_000)
})

type SelfReapRecord = {
  started: boolean
  stopped: boolean
  stopCalls: number
  active: number
  activeAtStop?: number
  workspaces: RunnerWorkspace[]
  setWorkspacesCalls: RunnerWorkspace[][]
}

function selfReapMultiRunner(record: SelfReapRecord): (config: MultiRunnerConfig) => MultiRunner {
  return (config) => {
    record.workspaces = [...(config.workspaces ?? [])]
    const id = config.id ?? 'fake-runner'
    return {
      id,
      async start() {
        record.started = true
      },
      async stop() {
        record.stopCalls += 1
        record.stopped = true
        record.activeAtStop = record.active
      },
      async setWorkspaces(workspaces) {
        record.setWorkspacesCalls.push([...workspaces])
        record.workspaces = [...workspaces]
      },
      status() {
        return {
          id,
          runnerId: id,
          workspaces: record.workspaces.map((entry) => ({
            workspace: entry.path,
            registered: record.started && !record.stopped,
            active: 0,
            completed: 0,
            failed: 0,
          })),
          active: record.active,
          completed: 0,
          failed: 0,
        }
      },
    }
  }
}

function manualClock(start = 1_000_000): {
  now: () => number
  advance: (ms: number) => void
} {
  let current = start
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms
    },
  }
}

function consumer(id: string): RunnerConsumer {
  return {
    id,
    kind: id === 'hub' ? 'hub' : 'adapter',
    pid: process.pid,
    machine: 'host',
    workspaces: [{ path: '/work/one' }],
    labels: [],
    capabilities: ['script'],
    updatedAt: 1_000_000,
  }
}

describe('runMultiRunnerCommand device consumer self-reap', () => {
  function setup(
    options: {
      consumers?: () => readonly RunnerConsumer[]
      record?: SelfReapRecord
      clock?: ReturnType<typeof manualClock>
      pollMs?: number
      graceMs?: number
      drainMs?: number
      logger?: RunnerLogger
    } = {}
  ) {
    const file = tempFile(JSON.stringify({ workspaces: [{ path: '/work/one' }] }))
    const env = {
      CLARA_ENGINE_URL: 'http://127.0.0.1:1',
      CLARA_ENGINE_TOKEN: 'secret',
      CLARA_DATA_DIR: tempDir(),
    }
    const record: SelfReapRecord = options.record ?? {
      started: false,
      stopped: false,
      stopCalls: 0,
      active: 0,
      workspaces: [],
      setWorkspacesCalls: [],
    }
    const clock = options.clock ?? manualClock()
    const exits: number[] = []
    let checks = 0
    let stopSignal: (() => void) | undefined
    const running = runMultiRunnerCommand(['--workspaces-file', file], {
      name: 'self-reap',
      env,
      logger: options.logger ?? quiet,
      createMultiRunner: selfReapMultiRunner(record),
      readWorkspaces: () => [{ path: '/work/one' }],
      liveConsumers: () => {
        checks += 1
        return options.consumers?.() ?? []
      },
      now: clock.now,
      pollMs: options.pollMs ?? 10,
      noConsumerGraceMs: options.graceMs ?? 50,
      drainMs: options.drainMs ?? 100,
      onSignal: (_signal, handler) => {
        stopSignal = handler
      },
      exit: (code) => {
        exits.push(code)
      },
    })
    return {
      env,
      record,
      clock,
      exits,
      running,
      checks: () => checks,
      stopSignal: () => stopSignal,
    }
  }

  it('exits after grace when there are no consumers and clears the managed pid record', async () => {
    const logger = { info: () => {}, warn: () => {}, error: () => {} }
    const harness = setup({ logger })
    writeManagedRunner(harness.env, {
      pid: process.pid,
      workspaces: ['/work/one'],
      startedAt: 1,
    })

    await waitFor(() => harness.checks() >= 1)
    expect(harness.exits).toEqual([])
    expect(harness.record.stopped).toBe(false)

    harness.clock.advance(51)
    await waitFor(() => harness.exits.length > 0)
    await harness.running

    expect(harness.exits).toEqual([0])
    expect(harness.record.stopped).toBe(true)
    expect(harness.record.setWorkspacesCalls.at(-1)).toEqual([])
    expect(readManagedRunner(harness.env)).toBeUndefined()
    expect(harness.stopSignal()).toBeTypeOf('function')
  })

  it('leaves a managed pid record that points at another process', async () => {
    const harness = setup()
    writeManagedRunner(harness.env, {
      pid: 2_000_000_000,
      workspaces: ['/work/one'],
      startedAt: 1,
    })

    await waitFor(() => harness.checks() >= 1)
    harness.clock.advance(51)
    await waitFor(() => harness.exits.length > 0)
    await harness.running

    expect(readManagedRunner(harness.env)?.pid).toBe(2_000_000_000)
  })

  it('stays alive while a live consumer exists', async () => {
    const consumers: RunnerConsumer[] = [consumer('adapter:primary')]
    const harness = setup({ consumers: () => consumers })

    await waitFor(() => harness.checks() >= 3)
    harness.clock.advance(5_000)
    await waitFor(() => harness.checks() >= 6)

    expect(harness.exits).toEqual([])
    expect(harness.record.stopped).toBe(false)

    harness.stopSignal()?.()
    await harness.running
    expect(harness.exits).toEqual([0])
    expect(harness.record.stopped).toBe(true)
  })

  it('stays alive when the primary consumer dies but another consumer remains', async () => {
    let consumers: RunnerConsumer[] = [consumer('adapter:primary')]
    const harness = setup({ consumers: () => consumers })

    await waitFor(() => harness.checks() >= 1)
    consumers = [consumer('hub')]
    await waitFor(() => harness.checks() >= 2)
    harness.clock.advance(5_000)
    await waitFor(() => harness.checks() >= 4)

    expect(harness.exits).toEqual([])
    expect(harness.record.stopped).toBe(false)

    harness.stopSignal()?.()
    await harness.running
  })

  it('starts the grace period when the last consumer disappears', async () => {
    let consumers: RunnerConsumer[] = [consumer('hub')]
    const harness = setup({ consumers: () => consumers })

    await waitFor(() => harness.checks() >= 1)
    harness.clock.advance(5_000)
    await waitFor(() => harness.checks() >= 2)
    expect(harness.exits).toEqual([])

    consumers = []
    await waitFor(() => harness.checks() >= 3)
    expect(harness.exits).toEqual([])

    harness.clock.advance(51)
    await waitFor(() => harness.exits.length > 0)
    await harness.running
    expect(harness.exits).toEqual([0])
    expect(harness.record.stopped).toBe(true)
  })

  it('cancels the pending exit when a live consumer returns during grace', async () => {
    let consumers: RunnerConsumer[] = []
    const harness = setup({ consumers: () => consumers })

    await waitFor(() => harness.checks() >= 1)
    consumers = [consumer('hub')]
    await waitFor(() => harness.checks() >= 2)
    harness.clock.advance(5_000)
    await waitFor(() => harness.checks() >= 4)

    expect(harness.exits).toEqual([])
    expect(harness.record.stopped).toBe(false)

    harness.stopSignal()?.()
    await harness.running
    expect(harness.exits).toEqual([0])
  })

  it('drains in-flight work after grace and stops the multi runner only once drained', async () => {
    const record: SelfReapRecord = {
      started: false,
      stopped: false,
      stopCalls: 0,
      active: 1,
      workspaces: [],
      setWorkspacesCalls: [],
    }
    const harness = setup({ record, drainMs: 500 })

    await waitFor(() => harness.checks() >= 1)
    harness.clock.advance(51)
    await waitFor(() => record.setWorkspacesCalls.some((list) => list.length === 0))

    expect(harness.exits).toEqual([])
    expect(record.stopped).toBe(false)

    record.active = 0
    await waitFor(() => harness.exits.length > 0)
    await harness.running
    expect(harness.exits).toEqual([0])
    expect(record.stopCalls).toBe(1)
    expect(record.activeAtStop).toBe(0)
  })

  it('bounds the drain wait when in-flight work never finishes', async () => {
    const warnings: string[] = []
    const logger = {
      info: () => {},
      warn: (message: string) => {
        warnings.push(message)
      },
      error: () => {},
    }
    const record: SelfReapRecord = {
      started: false,
      stopped: false,
      stopCalls: 0,
      active: 1,
      workspaces: [],
      setWorkspacesCalls: [],
    }
    const harness = setup({ record, drainMs: 40, logger })

    await waitFor(() => harness.checks() >= 1)
    harness.clock.advance(51)
    await waitFor(() => harness.exits.length > 0)
    await harness.running

    expect(harness.exits).toEqual([0])
    expect(record.stopped).toBe(true)
    expect(record.activeAtStop).toBe(1)
    expect(warnings.some((message) => message.includes('drain timeout'))).toBe(true)
  })

  it('does not self-reap a legacy single-workspace runner', async () => {
    const record = { started: false, stopped: false }
    const exits: number[] = []
    let checks = 0
    let stopSignal: (() => void) | undefined
    const running = runMultiRunnerCommand(['--workspace', '/work/one'], {
      name: 'single',
      env: {
        CLARA_ENGINE_URL: 'http://127.0.0.1:1',
        CLARA_ENGINE_TOKEN: 'secret',
        CLARA_DATA_DIR: tempDir(),
      },
      logger: quiet,
      createRunner: (config) => ({
        id: config.id ?? 'single',
        workspace: config.workspace,
        async start() {
          record.started = true
        },
        async stop() {
          record.stopped = true
        },
        async execute() {},
        async once() {
          return 0
        },
        status() {
          return {
            id: config.id ?? 'single',
            workspace: config.workspace,
            registered: false,
            active: 0,
            completed: 0,
            failed: 0,
          }
        },
      }),
      liveConsumers: () => {
        checks += 1
        return []
      },
      pollMs: 10,
      noConsumerGraceMs: 0,
      onSignal: (_signal, handler) => {
        stopSignal = handler
      },
      exit: (code) => {
        exits.push(code)
      },
    })

    await flush()
    await new Promise((done) => setTimeout(done, 40))

    expect(record.started).toBe(true)
    expect(checks).toBe(0)
    expect(exits).toEqual([])
    expect(record.stopped).toBe(false)

    stopSignal?.()
    await running
    expect(exits).toEqual([0])
    expect(record.stopped).toBe(true)
  })
})

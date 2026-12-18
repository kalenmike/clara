import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ADAPTER_SERVICE_LOG_DEFAULT_TAIL,
  ADAPTER_SERVICE_LOG_MAX_BYTES,
  ADAPTER_SERVICE_LOG_MAX_TAIL,
  defaultHelp,
  runAdapterCli,
  serviceCommand,
  type AdapterDefinition,
  type AdapterServiceCommandDeps,
  type AdapterServiceCommandOptions,
  type AdapterServiceLogsReport,
  type AdapterServiceStatusReport,
  type AdapterServiceCommandReport,
} from '../src/index.ts'
import { adapterPaths } from '../src/paths.ts'
import { writeAdapterPid } from '../src/service.ts'

const roots: string[] = []
const originalEnv = { ...process.env }
const originalArgv = process.argv

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key]
  }
  Object.assign(process.env, originalEnv)
  process.argv = originalArgv
  vi.restoreAllMocks()
})

function tempPaths(name = 'fake') {
  const root = mkdtempSync(join(tmpdir(), 'clara-adapter-service-command-'))
  roots.push(root)
  const paths = adapterPaths(name, {
    XDG_CONFIG_HOME: join(root, 'config'),
    XDG_DATA_HOME: join(root, 'data'),
  })
  return paths
}

function baseOptions(): AdapterServiceCommandOptions {
  const paths = tempPaths()
  return {
    name: paths.name,
    label: 'Fake',
    entry: '/opt/clara/clara-adapter-fake',
    paths,
  }
}

function baseDeps(
  options: AdapterServiceCommandOptions,
  overrides: Partial<AdapterServiceCommandDeps> = {}
): AdapterServiceCommandDeps {
  return {
    readConfig: () => ({ wsUrl: 'ws://127.0.0.1:8788' }),
    serviceKind: () => 'none',
    serviceActive: () => false,
    startService: () => false,
    processStatus: () => ({ running: false, log: options.paths.logPath }),
    startProcess: () => ({
      service: 'process',
      actions: ['start adapter process (pid 4242)'],
    }),
    stop: () => [],
    readLog: () => '',
    logExists: () => false,
    ...overrides,
  }
}

function jsonLines(spy: ReturnType<typeof vi.spyOn>): string {
  return spy.mock.calls.map((call) => String(call[0])).join('\n')
}

describe('adapter CLI service command', () => {
  it('reports an installed systemd service in JSON', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const deps = baseDeps(options, {
      serviceKind: () => 'systemd',
      serviceActive: () => true,
    })

    serviceCommand(options, ['status', '--json'], deps)

    expect(JSON.parse(jsonLines(log))).toEqual({
      kind: 'fake',
      running: true,
      service: 'systemd',
    } satisfies AdapterServiceStatusReport)
  })

  it('reports a background process and its pid in JSON', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const deps = baseDeps(options, {
      processStatus: () => ({ running: true, pid: 4242, log: options.paths.logPath }),
    })

    serviceCommand(options, ['status', '--json'], deps)

    expect(JSON.parse(jsonLines(log))).toEqual({
      kind: 'fake',
      running: true,
      service: 'process',
      pid: 4242,
    } satisfies AdapterServiceStatusReport)
  })

  it('prints stable human-readable status', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const deps = baseDeps(options, {
      serviceKind: () => 'launchd',
      serviceActive: () => false,
    })

    serviceCommand(options, ['status'], deps)

    expect(log.mock.calls.map((call) => String(call[0]))).toEqual([
      'adapter:  fake',
      'service:  launchd (stopped)',
    ])
  })

  it('starts a background process when no user service is installed', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    let running = false
    const startProcess = vi.fn(() => {
      running = true
      return { service: 'process' as const, actions: ['start adapter process (pid 4242)'] }
    })
    const deps = baseDeps(options, {
      startProcess,
      processStatus: () => ({
        running,
        pid: running ? 4242 : undefined,
        log: options.paths.logPath,
      }),
    })

    serviceCommand(options, ['start', '--json'], deps)

    expect(startProcess).toHaveBeenCalledWith({
      name: 'fake',
      label: 'Fake',
      entry: '/opt/clara/clara-adapter-fake',
      paths: options.paths,
    })
    expect(JSON.parse(jsonLines(log))).toEqual({
      kind: 'fake',
      running: true,
      service: 'process',
      pid: 4242,
    } satisfies AdapterServiceCommandReport)
  })

  it('starts the installed service instead of a background process', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    let active = false
    const startProcess = vi.fn()
    const startService = vi.fn(() => {
      active = true
      return true
    })
    const deps = baseDeps(options, {
      serviceKind: () => 'systemd',
      serviceActive: () => active,
      startService,
      startProcess,
    })

    serviceCommand(options, ['start', '--json'], deps)

    expect(startService).toHaveBeenCalledWith('fake')
    expect(startProcess).not.toHaveBeenCalled()
    expect(JSON.parse(jsonLines(log))).toEqual({
      kind: 'fake',
      running: true,
      service: 'systemd',
    } satisfies AdapterServiceCommandReport)
  })

  it('reports a missing config without starting anything', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const startProcess = vi.fn()
    const deps = baseDeps(options, {
      readConfig: () => undefined,
      startProcess,
    })

    serviceCommand(options, ['start', '--json'], deps)

    expect(startProcess).not.toHaveBeenCalled()
    expect(JSON.parse(jsonLines(log))).toMatchObject({
      kind: 'fake',
      running: false,
      service: 'none',
      error: 'Adapter is not configured. Install or pair it first.',
    })
  })

  it('stops the installed service and background process', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const stop = vi.fn(() => ['stop adapter process (pid 4242)'])
    const deps = baseDeps(options, {
      serviceKind: () => 'systemd',
      serviceActive: () => false,
      stop,
    })

    serviceCommand(options, ['stop', '--json'], deps)

    expect(stop).toHaveBeenCalledWith('fake', options.paths)
    expect(JSON.parse(jsonLines(log))).toEqual({
      kind: 'fake',
      running: false,
      service: 'systemd',
    } satisfies AdapterServiceCommandReport)
  })

  it('returns the bounded log tail with the default count', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const readLog = vi.fn(() => '')
    const text = Array.from({ length: 150 }, (_, index) => `line ${index + 1}`).join('\n')
    const deps = baseDeps(options, {
      logExists: () => true,
      readLog,
    })
    readLog.mockReturnValue(text)

    serviceCommand(options, ['logs', '--json'], deps)

    expect(readLog).toHaveBeenCalledWith(options.paths, ADAPTER_SERVICE_LOG_DEFAULT_TAIL)
    const report = JSON.parse(jsonLines(log)) as AdapterServiceLogsReport
    expect(report.kind).toBe('fake')
    expect(report.error).toBeUndefined()
    expect(report.lines).toHaveLength(ADAPTER_SERVICE_LOG_DEFAULT_TAIL)
    expect(report.lines[0]).toBe('line 51')
    expect(report.lines.at(-1)).toBe('line 150')
  })

  it('caps --tail and bounds the returned bytes', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const readLog = vi.fn(() => `${'a'.repeat(ADAPTER_SERVICE_LOG_MAX_BYTES + 1000)}\nlast`)
    const deps = baseDeps(options, {
      logExists: () => true,
      readLog,
    })

    serviceCommand(options, ['logs', '--tail', '9999', '--json'], deps)

    expect(readLog).toHaveBeenCalledWith(options.paths, ADAPTER_SERVICE_LOG_MAX_TAIL)
    const report = JSON.parse(jsonLines(log)) as AdapterServiceLogsReport
    expect(report.lines).toEqual(['last'])
  })

  it('bounds a single oversized log line', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const deps = baseDeps(options, {
      logExists: () => true,
      readLog: () => 'x'.repeat(ADAPTER_SERVICE_LOG_MAX_BYTES + 500),
    })

    serviceCommand(options, ['logs', '--tail=5', '--json'], deps)

    const report = JSON.parse(jsonLines(log)) as AdapterServiceLogsReport
    expect(report.lines).toHaveLength(1)
    expect(Buffer.byteLength(report.lines[0] ?? '', 'utf8')).toBe(ADAPTER_SERVICE_LOG_MAX_BYTES)
  })

  it('reports an error field when no log exists', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const readLog = vi.fn()

    serviceCommand(options, ['logs', '--json'], baseDeps(options, { readLog }))

    expect(readLog).not.toHaveBeenCalled()
    expect(JSON.parse(jsonLines(log))).toEqual({
      kind: 'fake',
      lines: [],
      error: 'No adapter log yet.',
    } satisfies AdapterServiceLogsReport)
  })

  it('rejects invalid service arguments', () => {
    const options = baseOptions()
    const deps = baseDeps(options)
    expect(() => serviceCommand(options, ['logs', '--tail', 'nope'], deps)).toThrow(
      '--tail needs a positive integer'
    )
    expect(() => serviceCommand(options, ['logs', '--path', '/tmp/log'], deps)).toThrow(
      'service logs'
    )
    expect(() => serviceCommand(options, ['status', '--extra'], deps)).toThrow('service status')
    expect(() => serviceCommand(options, ['restart'], deps)).toThrow('unknown service command')
  })

  it('prints the service help', () => {
    const options = baseOptions()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    serviceCommand(options, ['help'], baseDeps(options))

    const text = jsonLines(log)
    expect(text).toContain('service status [--json]')
    expect(text).toContain('service logs [--tail <lines>] [--json]')
  })
})

describe('adapter CLI service routing', () => {
  function definition(
    paths: ReturnType<typeof tempPaths>
  ): AdapterDefinition<Record<string, never>> {
    return {
      name: 'fake',
      version: '0.1.0',
      label: 'Fake',
      capabilities: {},
      paths,
      probe: async () => ({ ok: true, code: 'ok', latencyMs: 0 }),
      createApp: () => {
        throw new Error('serve is not used in this test')
      },
      describe: () => ({ url: 'http://127.0.0.1:1' }),
      resolveHarness: async () => ({}),
    }
  }

  it('routes service status and logs through runAdapterCli without a real service', async () => {
    const paths = tempPaths()
    const script = join(paths.configDir, 'index.js')
    Object.assign(process.env, {
      XDG_CONFIG_HOME: join(paths.configDir, 'xdg-config'),
      XDG_DATA_HOME: join(paths.dataDir, 'xdg-data'),
      CLARA_ADAPTER_CONFIG_DIR: paths.configDir,
      CLARA_ADAPTER_DATA_DIR: paths.dataDir,
    })
    process.argv = [process.execPath, script]
    writeAdapterPid(paths, process.pid)
    writeFileSync(paths.logPath, 'one\ntwo\nthree\n')

    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await runAdapterCli(definition(paths), ['service', 'status', '--json'])
      expect(JSON.parse(jsonLines(log))).toEqual({
        kind: 'fake',
        running: true,
        service: 'process',
        pid: process.pid,
      } satisfies AdapterServiceStatusReport)

      log.mockClear()
      await runAdapterCli(definition(paths), ['service', 'logs', '--tail', '2', '--json'])
      expect(JSON.parse(jsonLines(log))).toEqual({
        kind: 'fake',
        lines: ['two', 'three'],
      } satisfies AdapterServiceLogsReport)
    } finally {
      log.mockRestore()
    }
  })

  it('mentions the service command in the default help', () => {
    expect(defaultHelp(definition(tempPaths()))).toContain('service <status|start|stop|logs>')
  })
})

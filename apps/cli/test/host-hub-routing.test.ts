import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runInterfacesCommand } from '../src/commands/interfaces.ts'
import { runRunnerCommand } from '../src/commands/runner.ts'
import { runServicesCommand } from '../src/commands/service.ts'

type Recorded = { method?: string; url?: string; body?: unknown; auth?: string }

const now = '2026-12-20T00:00:00.000Z'
const roots: string[] = []
const original = new Map<string, string | undefined>()
const names = [
  'CLARA_API_URL',
  'CLARA_API_TOKEN',
  'CLARA_HOST_ACTION_LOCAL',
  'CLARA_RUNTIME_FILE',
  'CLARA_CONFIG_DIR',
  'CLARA_DATA_DIR',
  'CLARA_CACHE_DIR',
] as const

afterEach(() => {
  for (const name of names) {
    const value = original.get(name)
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  original.clear()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function setEnv(values: Record<(typeof names)[number], string | undefined>): void {
  for (const name of names) if (!original.has(name)) original.set(name, process.env[name])
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let text = ''
  for await (const chunk of req) text += String(chunk)
  return text ? JSON.parse(text) : undefined
}

async function hub(handler: (record: Recorded, res: ServerResponse) => void) {
  const recorded: Recorded[] = []
  const server = createServer(async (req, res) => {
    const record: Recorded = {
      method: req.method,
      url: req.url,
      body: await readBody(req),
      ...(req.headers.authorization ? { auth: req.headers.authorization } : {}),
    }
    recorded.push(record)
    handler(record, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as AddressInfo
  return {
    base: `http://127.0.0.1:${address.port}`,
    recorded,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

function json(res: ServerResponse, value: unknown, status = 200): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(value))
}

function capture(): { lines: string[]; restore: () => void } {
  const lines: string[] = []
  const log = console.log
  const error = console.error
  console.log = (...parts: unknown[]) => lines.push(parts.map(String).join(' '))
  console.error = (...parts: unknown[]) => lines.push(parts.map(String).join(' '))
  return {
    lines,
    restore: () => {
      console.log = log
      console.error = error
    },
  }
}

async function run(args: string[], command: (args: readonly string[]) => Promise<number>) {
  const output = capture()
  try {
    return { code: await command(args), lines: output.lines }
  } finally {
    output.restore()
  }
}

const service = {
  name: 'engine',
  desired: true,
  observed: 'running',
  state: 'running',
  reachable: true,
  url: 'http://127.0.0.1:8789',
  port: 8789,
  pid: 1,
  restarts: 0,
  managed: true,
}

const services = {
  schemaVersion: 1,
  generatedAt: now,
  version: '0.1.0',
  role: 'hub',
  hub: { ...service, name: 'hub' },
  services: [{ ...service, name: 'hub' }, service],
}

const runnerReport = {
  engine: { url: 'http://127.0.0.1:8789', reachable: true, error: null },
  hub: { enabled: true, base: '/home/work', wanted: [] },
  managers: { supervisorPid: 10, managerPid: null },
  device: {
    managed: null,
    lock: null,
    consumers: [],
    desired: [],
    disabled: [],
    log: '/tmp/runner.log',
  },
  runners: [],
}

function setup(root: string, base: string): void {
  setEnv({
    CLARA_API_URL: base,
    CLARA_API_TOKEN: 'hub-token',
    CLARA_RUNTIME_FILE: join(root, 'runtime.json'),
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
    CLARA_HOST_ACTION_LOCAL: undefined,
  })
}

describe('host commands through a live hub API', () => {
  it('routes service controls through the hub API', async () => {
    const fake = await hub((record, res) => {
      if (record.method === 'POST' && record.url === '/v1/services/engine/start') {
        return json(res, services)
      }
      return json(res, services)
    })
    const root = mkdtempSync(join(tmpdir(), 'clara-host-hub-'))
    roots.push(root)
    setup(root, fake.base)
    try {
      const result = await run(['engine', 'start'], runServicesCommand)
      expect(result.code).toBe(0)
      expect(fake.recorded[0]).toMatchObject({
        method: 'POST',
        url: '/v1/services/engine/start',
        auth: 'Bearer hub-token',
      })
    } finally {
      await fake.close()
    }
  })

  it('routes interface status and mutations through the hub API', async () => {
    const fake = await hub((record, res) => {
      if (record.url === '/v1/interfaces') {
        return json(res, {
          interfaces: [
            { kind: 'desktop', installed: false },
            { kind: 'tui', installed: false },
          ],
        })
      }
      if (record.url === '/v1/interfaces/tui/install') {
        return json(res, {
          kind: 'tui',
          action: 'install',
          interfaces: [
            { kind: 'desktop', installed: false },
            {
              kind: 'tui',
              installed: true,
              version: '1.2.3',
              path: '/home/user/.local/bin/clara-tui',
            },
          ],
        })
      }
      return json(res, {})
    })
    const root = mkdtempSync(join(tmpdir(), 'clara-host-hub-'))
    roots.push(root)
    setup(root, fake.base)
    try {
      const status = await run(['desktop', 'status'], runInterfacesCommand)
      expect(status.code).toBe(0)
      expect(status.lines.join('\n')).toContain('Clara Desktop is not installed')

      const installed = await run(
        ['tui', 'install', '--registry', 'official'],
        runInterfacesCommand
      )
      expect(installed.code).toBe(0)
      expect(installed.lines.join('\n')).toContain('Installed Clara Terminal 1.2.3')
      expect(fake.recorded[1]).toMatchObject({
        method: 'POST',
        url: '/v1/interfaces/tui/install',
        body: { registryId: 'official' },
      })
    } finally {
      await fake.close()
    }
  })

  it('routes runner status, actions, and log tails through the hub API', async () => {
    const fake = await hub((record, res) => {
      if (record.url?.startsWith('/v1/runners/logs')) {
        return json(res, { path: '/tmp/runner.log', lines: ['runner started'], truncated: false })
      }
      return json(res, runnerReport)
    })
    const root = mkdtempSync(join(tmpdir(), 'clara-host-hub-'))
    roots.push(root)
    setup(root, fake.base)
    try {
      const status = await run(['status', '--json'], runRunnerCommand)
      expect(status.code).toBe(0)
      expect(JSON.parse(status.lines.join('\n'))).toMatchObject({ hub: { enabled: true } })

      const started = await run(['start', '--workspace', '/tmp/work'], runRunnerCommand)
      expect(started.code).toBe(0)
      expect(started.lines.join('\n')).toContain('Started the hub runner')
      expect(fake.recorded[1]).toMatchObject({
        method: 'POST',
        url: '/v1/runners/start',
        body: { workspace: '/tmp/work' },
      })

      const logs = await run(['log', '--no-follow', '--tail', '2'], runRunnerCommand)
      expect(logs.code).toBe(0)
      expect(logs.lines).toContain('runner started')
      expect(fake.recorded[2]).toMatchObject({
        method: 'GET',
        url: '/v1/runners/logs?tail=2',
      })
    } finally {
      await fake.close()
    }
  })

  it('keeps host-action children on the local path', async () => {
    const fake = await hub((_record, res) => json(res, {}))
    const root = mkdtempSync(join(tmpdir(), 'clara-host-hub-'))
    roots.push(root)
    setup(root, fake.base)
    setEnv({ CLARA_HOST_ACTION_LOCAL: '1' })
    try {
      // With the local guard set, the desktop status path reads local files
      // and never calls the hub endpoint.
      const status = await run(['desktop', 'status'], runInterfacesCommand)
      expect(status.code).toBe(0)
      expect(fake.recorded).toHaveLength(0)
    } finally {
      await fake.close()
    }
  })
})

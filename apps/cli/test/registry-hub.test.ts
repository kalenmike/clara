import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runRegistryCommand } from '../src/commands/registry.ts'

type Recorded = { method?: string; url?: string; body?: unknown; auth?: string }

const roots: string[] = []
const original = new Map<string, string | undefined>()
const names = [
  'CLARA_API_URL',
  'CLARA_API_TOKEN',
  'CLARA_RUNTIME_FILE',
  'CLARA_CONFIG_DIR',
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

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-registry-hub-'))
  roots.push(root)
  return root
}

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

function source(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    url: `http://127.0.0.1:8799/${id}`,
    priority: id === 'dev' ? 1000 : 100,
    trusted: id !== 'official',
    enabled: true,
    publicKeyConfigured: false,
    status: 'ok',
    signed: false,
    verified: false,
    counts: {
      sections: 1,
      providers: 1,
      packages: 1,
      versions: 1,
      artifacts: 0,
      themes: 0,
      plugins: 0,
    },
    errors: [],
    ...overrides,
  }
}

function sources(entries: unknown[]) {
  return {
    path: '/tmp/clara/config.json',
    provider: 'clara',
    checkedAt: '2026-01-01T00:00:00.000Z',
    sources: entries,
  }
}

function capture(): { lines: string[]; restore: () => void } {
  const lines: string[] = []
  const log = console.log
  console.log = (...parts: unknown[]) => lines.push(parts.map(String).join(' '))
  return {
    lines,
    restore: () => {
      console.log = log
    },
  }
}

async function run(args: string[]): Promise<number> {
  const output = capture()
  try {
    return await runRegistryCommand(args)
  } finally {
    output.restore()
  }
}

describe('registry commands through a live hub', () => {
  it('manages sources through the hub API and sends bearer auth', async () => {
    const fake = await hub((record, res) => {
      if (record.method === 'GET') return json(res, sources([source('official'), source('dev')]))
      if (record.method === 'POST' && record.url === '/v1/registry-sources') {
        return json(res, sources([source('official'), source('dev', { status: 'ok' })]))
      }
      if (record.method === 'POST' && record.url?.endsWith('/check')) {
        return json(res, { source: source('dev') })
      }
      if (record.method === 'PATCH') return json(res, sources([source('official'), source('dev')]))
      if (record.method === 'DELETE') return json(res, sources([source('official')]))
      return json(res, sources([]))
    })
    const root = tempRoot()
    setEnv({
      CLARA_API_URL: fake.base,
      CLARA_API_TOKEN: 'hub-token',
      CLARA_RUNTIME_FILE: join(root, 'runtime.json'),
      CLARA_CONFIG_DIR: join(root, 'config'),
      CLARA_CACHE_DIR: join(root, 'cache'),
    })
    try {
      expect(await run(['list', '--json'])).toBe(0)
      expect(fake.recorded[0]).toMatchObject({
        method: 'GET',
        url: '/v1/registry-sources',
        auth: 'Bearer hub-token',
      })

      expect(await run(['add', 'dev', 'http://127.0.0.1:8799/v1', '--json'])).toBe(0)
      expect(fake.recorded[1]).toMatchObject({
        method: 'POST',
        url: '/v1/registry-sources',
        body: {
          id: 'dev',
          url: 'http://127.0.0.1:8799/v1',
          priority: 1000,
          trusted: false,
          enabled: true,
        },
      })

      expect(await run(['check', 'dev', '--json'])).toBe(0)
      expect(fake.recorded[2]).toMatchObject({
        method: 'POST',
        url: '/v1/registry-sources/dev/check',
      })

      expect(await run(['disable', 'dev', '--json'])).toBe(0)
      expect(fake.recorded[3]).toMatchObject({
        method: 'PATCH',
        url: '/v1/registry-sources/dev',
        body: { enabled: false },
      })

      expect(await run(['set-priority', 'dev', '5', '--json'])).toBe(0)
      expect(fake.recorded[4]).toMatchObject({
        method: 'PATCH',
        url: '/v1/registry-sources/dev',
        body: { priority: 5 },
      })

      expect(await run(['remove', 'dev', '--json'])).toBe(0)
      expect(fake.recorded[5]).toMatchObject({
        method: 'DELETE',
        url: '/v1/registry-sources/dev',
      })
    } finally {
      await fake.close()
    }
  })

  it('does not fall back to local config when a live hub returns an application error', async () => {
    const fake = await hub((_record, res) => {
      return json(
        res,
        { error: { code: 'registry_failed', message: 'The registry write failed.' } },
        500
      )
    })
    const root = tempRoot()
    const configDir = join(root, 'config')
    mkdirSync(configDir, { recursive: true })
    setEnv({
      CLARA_API_URL: fake.base,
      CLARA_API_TOKEN: 'hub-token',
      CLARA_RUNTIME_FILE: join(root, 'runtime.json'),
      CLARA_CONFIG_DIR: configDir,
      CLARA_CACHE_DIR: join(root, 'cache'),
    })
    try {
      await expect(runRegistryCommand(['add', 'dev', 'http://127.0.0.1:8799/v1'])).rejects.toThrow(
        /registry write failed/i
      )
      let localConfig = ''
      try {
        localConfig = readFileSync(join(configDir, 'config.json'), 'utf8')
      } catch {
        // No local file is the expected result.
      }
      expect(localConfig).not.toContain('"dev"')
    } finally {
      await fake.close()
    }
  })

  it('rolls back a newly added source through the hub when validation fails', async () => {
    const fake = await hub((record, res) => {
      if (record.method === 'POST' && record.url === '/v1/registry-sources') {
        return json(
          res,
          sources([
            source('official'),
            source('dev', { status: 'unreachable', errors: ['missing'] }),
          ])
        )
      }
      if (record.method === 'DELETE') return json(res, sources([source('official')]))
      return json(res, sources([]))
    })
    const root = tempRoot()
    setEnv({
      CLARA_API_URL: fake.base,
      CLARA_API_TOKEN: 'hub-token',
      CLARA_RUNTIME_FILE: join(root, 'runtime.json'),
      CLARA_CONFIG_DIR: join(root, 'config'),
      CLARA_CACHE_DIR: join(root, 'cache'),
    })
    try {
      await expect(runRegistryCommand(['add', 'dev', 'http://127.0.0.1:8799/v1'])).rejects.toThrow(
        /did not validate/
      )
      expect(fake.recorded[1]).toMatchObject({
        method: 'DELETE',
        url: '/v1/registry-sources/dev',
      })
    } finally {
      await fake.close()
    }
  })
})

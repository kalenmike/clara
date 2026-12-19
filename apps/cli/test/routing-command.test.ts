import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { runRoutingCommand } from '../src/commands/routing.ts'

interface Recorded {
  method?: string
  url?: string
  authorization?: string
  body?: unknown
}

const original = new Map<string, string | undefined>()
const names = [
  'CLARA_API_URL',
  'CLARA_API_TOKEN',
  'CLARA_API_TOKEN_FILE',
  'CLARA_CONFIG_DIR',
  'CLARA_RUNTIME_FILE',
  'CLARA_ENGINE_URL',
  'CLARA_ORCHESTRATION_URL',
  'CLARA_ENGINE_TOKEN',
  'CLARA_ORCHESTRATION_TOKEN',
] as const
const tempRoot = mkdtempSync(join(tmpdir(), 'clara-routing-command-'))
const runtimeFile = join(tempRoot, 'runtime.json')

afterEach(() => {
  for (const name of names) {
    const value = original.get(name)
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  original.clear()
  rmSync(runtimeFile, { force: true })
})

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true })
})

function rememberEnv(): void {
  for (const name of names) {
    if (!original.has(name)) original.set(name, process.env[name])
  }
}

function env(base: string): void {
  rememberEnv()
  for (const name of ['CLARA_ENGINE_URL', 'CLARA_ORCHESTRATION_URL'] as const) {
    delete process.env[name]
  }
  for (const name of ['CLARA_ENGINE_TOKEN', 'CLARA_ORCHESTRATION_TOKEN'] as const) {
    delete process.env[name]
  }
  delete process.env.CLARA_API_TOKEN_FILE
  delete process.env.CLARA_CONFIG_DIR
  process.env.CLARA_API_URL = base
  process.env.CLARA_API_TOKEN = 'test-token'
  process.env.CLARA_RUNTIME_FILE = runtimeFile
}

function noHub(): void {
  rememberEnv()
  delete process.env.CLARA_API_URL
  delete process.env.CLARA_API_TOKEN
  delete process.env.CLARA_API_TOKEN_FILE
  delete process.env.CLARA_CONFIG_DIR
  process.env.CLARA_RUNTIME_FILE = runtimeFile
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let text = ''
  for await (const chunk of req) text += String(chunk)
  return text ? JSON.parse(text) : undefined
}

async function server(handler: (recorded: Recorded, res: ServerResponse) => void) {
  const recorded: Recorded[] = []
  const http = createServer(async (req, res) => {
    const entry: Recorded = {
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
      body: await readBody(req),
    }
    recorded.push(entry)
    handler(entry, res)
  })
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', () => resolve()))
  const address = http.address() as AddressInfo
  return { http, recorded, base: `http://127.0.0.1:${address.port}` }
}

function capture(): { lines: string[]; restore: () => void } {
  const lines: string[] = []
  const originalLog = console.log
  console.log = (...parts: unknown[]) => lines.push(parts.map(String).join(' '))
  return {
    lines,
    restore: () => {
      console.log = originalLog
    },
  }
}

function json(res: ServerResponse, value: unknown): void {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify(value))
}

function scope(overrides: Record<string, string> = {}) {
  return {
    scopeType: 'workspace',
    scopeId: '/tmp/work',
    adapter: 'opencode',
    provider: 'ollama',
    model: 'model',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('routing command', () => {
  it('reads routing scopes as JSON through the hub API', async () => {
    const response = { workspace: '/tmp/work', scopes: [scope()] }
    const fake = await server((_recorded, res) => json(res, response))
    try {
      env(fake.base)
      const output = capture()
      try {
        expect(await runRoutingCommand(['show', '--json'])).toBe(0)
      } finally {
        output.restore()
      }
      expect(JSON.parse(output.lines.join('\n'))).toEqual(response)
      expect(fake.recorded[0]).toMatchObject({
        method: 'GET',
        url: '/v1/routing',
        authorization: 'Bearer test-token',
      })
    } finally {
      await new Promise<void>((resolve) => fake.http.close(() => resolve()))
    }
  })

  it('renders routing scopes as a table with inherited placeholders', async () => {
    const fake = await server((_recorded, res) =>
      json(res, {
        workspace: '/tmp/work',
        scopes: [scope({ provider: '', model: '' })],
      })
    )
    try {
      env(fake.base)
      const output = capture()
      try {
        expect(await runRoutingCommand(['show', '--workspace', '/tmp/work'])).toBe(0)
      } finally {
        output.restore()
      }
      expect(output.lines[0]).toBe('workspace: /tmp/work')
      const table = output.lines.slice(1).join('\n')
      expect(table).toContain('SCOPE')
      expect(table).toContain('SCOPE ID')
      expect(table).toMatch(/^workspace\s+\/tmp\/work\s+opencode\s+-\s+-$/m)
      expect(fake.recorded[0]).toMatchObject({
        method: 'GET',
        url: '/v1/routing?workspace=%2Ftmp%2Fwork',
        authorization: 'Bearer test-token',
      })
    } finally {
      await new Promise<void>((resolve) => fake.http.close(() => resolve()))
    }
  })

  it('writes a step-scoped selection', async () => {
    const fake = await server((_recorded, res) => json(res, { workspace: '/tmp/work', scopes: [] }))
    try {
      env(fake.base)
      const output = capture()
      try {
        expect(
          await runRoutingCommand([
            'set',
            '--step',
            'pipeline/1-step',
            '--adapter',
            'opencode',
            '--provider',
            'provider',
            '--model',
            'model',
          ])
        ).toBe(0)
      } finally {
        output.restore()
      }
      expect(output.lines).toContain('Updated step pipeline/1-step routing in /tmp/work.')
      expect(fake.recorded[0]).toMatchObject({
        method: 'PUT',
        url: '/v1/routing',
        authorization: 'Bearer test-token',
        body: {
          scopeType: 'step',
          scopeId: 'pipeline/1-step',
          adapter: 'opencode',
          provider: 'provider',
          model: 'model',
        },
      })
    } finally {
      await new Promise<void>((resolve) => fake.http.close(() => resolve()))
    }
  })

  it('clears a workspace scope with an empty selection', async () => {
    const fake = await server((_recorded, res) => json(res, { workspace: '/tmp/work', scopes: [] }))
    try {
      env(fake.base)
      const output = capture()
      try {
        expect(await runRoutingCommand(['clear', '--scope', 'workspace'])).toBe(0)
      } finally {
        output.restore()
      }
      expect(fake.recorded[0]).toMatchObject({
        method: 'PUT',
        url: '/v1/routing',
        authorization: 'Bearer test-token',
        body: { scopeType: 'workspace' },
      })
      expect(fake.recorded[0]?.body).not.toHaveProperty('adapter')
      expect(fake.recorded[0]?.body).not.toHaveProperty('provider')
      expect(fake.recorded[0]?.body).not.toHaveProperty('model')
    } finally {
      await new Promise<void>((resolve) => fake.http.close(() => resolve()))
    }
  })

  it('fails with a hub start hint when no hub is running and never contacts the engine', async () => {
    const fake = await server((_recorded, res) => json(res, { workspace: '/tmp/work', scopes: [] }))
    try {
      noHub()
      process.env.CLARA_ENGINE_URL = fake.base
      process.env.CLARA_ENGINE_TOKEN = 'engine-token'
      await expect(runRoutingCommand(['show'])).rejects.toThrow(
        'The hub is not running. Start it with `clara start hub`, then try again.'
      )
      expect(fake.recorded).toHaveLength(0)
    } finally {
      await new Promise<void>((resolve) => fake.http.close(() => resolve()))
    }
  })
})

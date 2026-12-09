import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { runRoutingCommand } from '../src/commands/routing.ts'

interface Recorded {
  method?: string
  url?: string
  body?: unknown
}

const original = new Map<string, string | undefined>()
const names = [
  'CLARA_ENGINE_URL',
  'CLARA_ORCHESTRATION_URL',
  'CLARA_ENGINE_TOKEN',
  'CLARA_ORCHESTRATION_TOKEN',
] as const

afterEach(() => {
  for (const name of names) {
    const value = original.get(name)
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  original.clear()
})

function env(base: string): void {
  for (const name of names) if (!original.has(name)) original.set(name, process.env[name])
  process.env.CLARA_ENGINE_URL = base
  delete process.env.CLARA_ORCHESTRATION_URL
  process.env.CLARA_ENGINE_TOKEN = 'test-token'
  delete process.env.CLARA_ORCHESTRATION_TOKEN
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let text = ''
  for await (const chunk of req) text += String(chunk)
  return text ? JSON.parse(text) : undefined
}

async function server(handler: (recorded: Recorded, res: ServerResponse) => void) {
  const recorded: Recorded[] = []
  const http = createServer(async (req, res) => {
    const entry: Recorded = { method: req.method, url: req.url, body: await readBody(req) }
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

describe('routing command', () => {
  it('reads routing scopes as JSON', async () => {
    const fake = await server((_recorded, res) =>
      json(res, {
        workspace: '/tmp/work',
        scopes: [{ scope_type: 'workspace', scope_id: '/tmp/work', adapter: 'opencode' }],
      })
    )
    try {
      env(fake.base)
      const output = capture()
      try {
        expect(await runRoutingCommand(['show', '--json'])).toBe(0)
      } finally {
        output.restore()
      }
      expect(JSON.parse(output.lines.join('\n'))).toMatchObject({
        workspace: '/tmp/work',
        scopes: [{ adapter: 'opencode' }],
      })
      expect(fake.recorded[0]).toMatchObject({ method: 'GET', url: '/v1/routing' })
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
      expect(fake.recorded[0]).toMatchObject({
        method: 'PUT',
        url: '/v1/routing',
        body: {
          scope_type: 'step',
          scope_id: 'pipeline/1-step',
          adapter: 'opencode',
          provider: 'provider',
          model: 'model',
        },
      })
    } finally {
      await new Promise<void>((resolve) => fake.http.close(() => resolve()))
    }
  })
})

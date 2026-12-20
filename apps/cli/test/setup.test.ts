import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  PANEL_BACKEND_TOKEN_HEADER,
  panelBackendFile,
  writePanelBackendHandoff,
} from '@clara/runtime-state'
import { createOwner } from '../src/hub/setup.ts'

type Recorded = {
  method?: string
  url?: string
  token?: string | string[]
  body?: string
}

type AuthStatus =
  | { authenticated: true; user: { id: string; username: string; role: string } }
  | {
      authenticated: false
      setupRequired: boolean
      setupTokenRequired: boolean
      resetPending: boolean
    }

const roots: string[] = []

function makeEnv(): { env: NodeJS.ProcessEnv; root: string } {
  const root = mkdtempSync(join(tmpdir(), 'clara-setup-'))
  roots.push(root)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CLARA_PANEL_BACKEND_FILE: join(root, 'panel-backend.json'),
  }
  delete env.CLARA_ADMIN_SETUP_TOKEN
  delete env.CLARA_ADMIN_SETUP_TOKEN_FILE
  return { env, root }
}

function json(response: ServerResponse, value: unknown, status = 200): void {
  response.statusCode = status
  response.setHeader('content-type', 'application/json')
  response.end(JSON.stringify(value))
}

async function startBackend(options: {
  status: AuthStatus
  setup?: (body: Record<string, unknown>) => { status: number; body: unknown }
}): Promise<{
  url: string
  requests: Recorded[]
  close: () => Promise<void>
}> {
  const requests: Recorded[] = []
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      requests.push({
        method: req.method,
        url: req.url,
        token: req.headers[PANEL_BACKEND_TOKEN_HEADER],
        ...(body ? { body } : {}),
      })
      if (req.method === 'GET' && req.url === '/v1/panel-auth/status') {
        json(res, options.status)
        return
      }
      if (req.method === 'POST' && req.url === '/v1/panel-auth/setup') {
        const parsed = JSON.parse(body) as Record<string, unknown>
        const result = options.setup?.(parsed) ?? {
          status: 200,
          body: {
            user: { id: 'user-1', username: 'admin', role: 'superadmin' },
            token: 'session-token',
            maxAgeSeconds: 3600,
            remember: false,
          },
        }
        json(res, result.body, result.status)
        return
      }
      json(res, { error: { code: 'not_found', message: 'Unknown API endpoint' } }, 404)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

function writeHandoff(env: NodeJS.ProcessEnv, url: string, token = 'backend-token'): void {
  writePanelBackendHandoff(
    {
      schema: 1,
      pid: process.pid,
      host: '127.0.0.1',
      port: Number(new URL(url).port),
      url,
      token,
      startedAt: new Date().toISOString(),
      version: '0.1.0',
    },
    panelBackendFile(env)
  )
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('hub owner setup through the panel backend API', () => {
  it('creates the owner account with the backend token', async () => {
    const { env } = makeEnv()
    const backend = await startBackend({
      status: {
        authenticated: false,
        setupRequired: true,
        setupTokenRequired: false,
        resetPending: false,
      },
    })
    try {
      writeHandoff(env, backend.url)
      const result = await createOwner('admin', 'correct horse battery staple', { env })
      expect(result).toEqual({ code: 0 })
      expect(backend.requests).toHaveLength(2)
      expect(backend.requests[0]).toMatchObject({
        method: 'GET',
        url: '/v1/panel-auth/status',
        token: 'backend-token',
      })
      expect(backend.requests[1]).toMatchObject({
        method: 'POST',
        url: '/v1/panel-auth/setup',
        token: 'backend-token',
      })
      expect(JSON.parse(backend.requests[1]!.body!)).toEqual({
        username: 'admin',
        password: 'correct horse battery staple',
      })
    } finally {
      await backend.close()
    }
  })

  it('reports an already-created owner or configured hub', async () => {
    const { env } = makeEnv()
    const withOwner = await startBackend({
      status: {
        authenticated: true,
        user: { id: 'user-1', username: 'admin', role: 'superadmin' },
      },
    })
    const configured = await startBackend({
      status: {
        authenticated: false,
        setupRequired: false,
        setupTokenRequired: false,
        resetPending: false,
      },
    })
    try {
      writeHandoff(env, withOwner.url)
      expect(await createOwner('admin', 'a-password-long-enough', { env })).toEqual({
        code: 1,
        error: 'The hub already has an owner account',
      })
      expect(withOwner.requests).toHaveLength(1)

      writeHandoff(env, configured.url)
      expect(await createOwner('admin', 'a-password-long-enough', { env })).toEqual({
        code: 1,
        error: 'The hub is already configured',
      })
      expect(configured.requests).toHaveLength(1)
    } finally {
      await withOwner.close()
      await configured.close()
    }
  })

  it('requires a setup token and sends it from env, option, or file', async () => {
    const { env, root } = makeEnv()
    const backend = await startBackend({
      status: {
        authenticated: false,
        setupRequired: true,
        setupTokenRequired: true,
        resetPending: false,
      },
    })
    try {
      writeHandoff(env, backend.url)
      const missing = await createOwner('admin', 'a-password-long-enough', { env })
      expect(missing.code).toBe(1)
      expect(missing.error).toContain('This hub requires a setup token')
      expect(backend.requests).toHaveLength(1)

      env.CLARA_ADMIN_SETUP_TOKEN = 'env-setup-token'
      expect(await createOwner('admin', 'a-password-long-enough', { env })).toEqual({ code: 0 })
      expect(JSON.parse(backend.requests[2]!.body!)).toMatchObject({
        token: 'env-setup-token',
      })

      delete env.CLARA_ADMIN_SETUP_TOKEN
      expect(
        await createOwner('admin', 'a-password-long-enough', { env, token: 'option-setup-token' })
      ).toEqual({ code: 0 })
      expect(JSON.parse(backend.requests[4]!.body!)).toMatchObject({
        token: 'option-setup-token',
      })

      const tokenFile = join(root, 'setup-token.txt')
      writeFileSync(tokenFile, 'file-setup-token\n', { mode: 0o600 })
      env.CLARA_ADMIN_SETUP_TOKEN_FILE = tokenFile
      expect(await createOwner('admin', 'a-password-long-enough', { env })).toEqual({ code: 0 })
      expect(JSON.parse(backend.requests[6]!.body!)).toMatchObject({
        token: 'file-setup-token',
      })
    } finally {
      await backend.close()
    }
  })

  it('returns readable API failure messages', async () => {
    const { env } = makeEnv()
    const backend = await startBackend({
      status: {
        authenticated: false,
        setupRequired: true,
        setupTokenRequired: false,
        resetPending: false,
      },
      setup: () => ({
        status: 400,
        body: { error: { code: 'invalid_body', message: 'Invalid or unknown field: password' } },
      }),
    })
    try {
      writeHandoff(env, backend.url)
      expect(await createOwner('admin', 'short', { env })).toEqual({
        code: 1,
        error: 'Invalid or unknown field: password',
      })
    } finally {
      await backend.close()
    }
  })

  it('fails clearly when the hub setup API is not ready', async () => {
    const { env } = makeEnv()
    const result = await createOwner('admin', 'a-password-long-enough', { env })
    expect(result.code).toBe(1)
    expect(result.error).toContain('The hub setup API is not ready')
  })
})

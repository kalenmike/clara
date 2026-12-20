import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runDevicesCommand } from '../src/commands/devices.ts'
import { applyColorChoice } from '../src/ui/color.ts'

type Recorded = {
  method?: string
  url?: string
  authorization?: string
  body?: string
}

const roots: string[] = []
const original = new Map<string, string | undefined>()
const touched = [
  'CLARA_CONFIG_DIR',
  'CLARA_DATA_DIR',
  'CLARA_CACHE_DIR',
  'CLARA_RUNTIME_FILE',
  'CLARA_API_URL',
  'CLARA_API_TOKEN',
  'CLARA_API_TOKEN_FILE',
] as const

const NOW = '2026-12-19T12:00:00.000Z'

function isolateEnv(): NodeJS.ProcessEnv {
  for (const name of touched) if (!original.has(name)) original.set(name, process.env[name])
  const root = mkdtempSync(join(tmpdir(), 'clara-devices-'))
  roots.push(root)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
    CLARA_RUNTIME_FILE: join(root, 'runtime.json'),
  }
  delete env.CLARA_API_URL
  delete env.CLARA_API_TOKEN
  delete env.CLARA_API_TOKEN_FILE
  for (const name of touched) {
    const value = env[name]
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  return env
}

function capture(): { logs: string[]; errors: string[]; restore: () => void } {
  const logs: string[] = []
  const errors: string[] = []
  const originalLog = console.log
  const originalError = console.error
  console.log = (...parts: unknown[]) => logs.push(parts.map(String).join(' '))
  console.error = (...parts: unknown[]) => errors.push(parts.map(String).join(' '))
  return {
    logs,
    errors,
    restore: () => {
      console.log = originalLog
      console.error = originalError
    },
  }
}

async function startHub(
  handler: (request: Recorded, response: ServerResponse) => void
): Promise<{ url: string; requests: Recorded[]; close: () => Promise<void> }> {
  const requests: Recorded[] = []
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      const recorded: Recorded = {
        method: req.method,
        url: req.url,
        ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
        ...(body ? { body } : {}),
      }
      requests.push(recorded)
      handler(recorded, res)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

function json(response: ServerResponse, value: unknown, status = 200): void {
  response.statusCode = status
  response.setHeader('content-type', 'application/json')
  response.end(JSON.stringify(value))
}

function devicesFixture() {
  return {
    generatedAt: NOW,
    devices: [
      {
        id: 'device-alice',
        label: 'Enrolled Alice',
        alias: 'Alice',
        fingerprint: 'fp-a',
        createdAt: NOW,
        lastSeenAt: NOW,
        transport: 'local',
        deviceClass: 'desktop',
        liveSessions: 1,
      },
      {
        id: 'device-bob',
        label: 'Bob Desktop',
        fingerprint: 'fp-b',
        createdAt: NOW,
        deviceClass: 'mobile',
        liveSessions: 0,
        revokedAt: NOW,
      },
    ],
  }
}

beforeEach(() => applyColorChoice('never'))

afterEach(() => {
  applyColorChoice('never')
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const [name, value] of original) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  original.clear()
})

describe('devices list', () => {
  it('prints the hub paired device response as JSON', async () => {
    const env = isolateEnv()
    const fixture = devicesFixture()
    const hub = await startHub((_request, response) => json(response, fixture))
    const captured = capture()
    try {
      env.CLARA_API_URL = hub.url
      env.CLARA_API_TOKEN = 'hub-token'
      process.env.CLARA_API_URL = hub.url
      process.env.CLARA_API_TOKEN = 'hub-token'
      expect(await runDevicesCommand(['list', '--json'])).toBe(0)
      expect(JSON.parse(captured.logs.join('\n'))).toEqual(fixture)
      expect(hub.requests[0]).toMatchObject({
        method: 'GET',
        url: '/v1/devices',
        authorization: 'Bearer hub-token',
      })
    } finally {
      captured.restore()
      await hub.close()
    }
  })

  it('renders active and revoked devices in a table', async () => {
    isolateEnv()
    const hub = await startHub((_request, response) => json(response, devicesFixture()))
    const captured = capture()
    try {
      process.env.CLARA_API_URL = hub.url
      process.env.CLARA_API_TOKEN = 'hub-token'
      expect(await runDevicesCommand(['list'])).toBe(0)
      const output = captured.logs.join('\n')
      expect(output).toContain('DEVICE')
      expect(output).toContain('ALIAS')
      expect(output).toContain('STATE')
      expect(output).toContain('LIVE')
      expect(output).toContain('FINGERPRINT')
      expect(output).toContain('ID')
      expect(output).toContain('Enrolled Alice')
      expect(output).toContain('Alice')
      expect(output).toContain('active')
      expect(output).toContain('revoked')
      expect(output).toContain('fp-a')
      expect(output).toContain('device-bob')
      expect(output).toMatch(/Bob Desktop\s+-\s+revoked\s+0\s+fp-b\s+device-bob/)
    } finally {
      captured.restore()
      await hub.close()
    }
  })

  it('reports an empty device list', async () => {
    isolateEnv()
    const hub = await startHub((_request, response) =>
      json(response, { generatedAt: NOW, devices: [] })
    )
    const captured = capture()
    try {
      process.env.CLARA_API_URL = hub.url
      process.env.CLARA_API_TOKEN = 'hub-token'
      expect(await runDevicesCommand(['list'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('No paired client devices are registered.')
    } finally {
      captured.restore()
      await hub.close()
    }
  })

  it('rejects unknown options and targets', async () => {
    await expect(runDevicesCommand(['list', '--wat'])).rejects.toThrow('unknown option: --wat')
    await expect(runDevicesCommand(['list', 'extra'])).rejects.toThrow(
      'devices list does not accept targets: extra'
    )
  })
})

describe('devices mutation commands', () => {
  it('sets and clears a device alias', async () => {
    isolateEnv()
    const hub = await startHub((request, response) => {
      const body = JSON.parse(request.body ?? '{}') as { alias: string | null }
      json(response, { id: 'device-1', alias: body.alias })
    })
    const captured = capture()
    try {
      process.env.CLARA_API_URL = hub.url
      process.env.CLARA_API_TOKEN = 'hub-token'
      expect(await runDevicesCommand(['alias', 'device-1', 'Work', 'Laptop', '--json'])).toBe(0)
      expect(JSON.parse(captured.logs.join('\n'))).toEqual({
        id: 'device-1',
        alias: 'Work Laptop',
      })
      expect(hub.requests[0]).toMatchObject({
        method: 'PATCH',
        url: '/v1/devices/device-1',
        authorization: 'Bearer hub-token',
      })
      expect(JSON.parse(hub.requests[0]!.body!)).toEqual({ alias: 'Work Laptop' })

      captured.logs.length = 0
      expect(await runDevicesCommand(['alias', 'device-1', '--clear'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('Cleared alias for device device-1.')
      expect(JSON.parse(hub.requests[1]!.body!)).toEqual({ alias: null })

      captured.logs.length = 0
      expect(await runDevicesCommand(['alias', 'device-1', 'Desk'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('Set alias for device device-1 to Desk.')
    } finally {
      captured.restore()
      await hub.close()
    }
  })

  it('validates alias arguments', async () => {
    await expect(runDevicesCommand(['alias'])).rejects.toThrow('usage: clara devices alias')
    await expect(runDevicesCommand(['alias', 'device-1'])).rejects.toThrow(
      'usage: clara devices alias'
    )
    await expect(runDevicesCommand(['alias', 'device-1', 'Name', '--clear'])).rejects.toThrow(
      '--clear cannot be combined with a name'
    )
    await expect(runDevicesCommand(['alias', 'device-1', 'Name', '--wat'])).rejects.toThrow(
      'unknown option: --wat'
    )
  })

  it('revokes one device or every device', async () => {
    isolateEnv()
    const hub = await startHub((request, response) => {
      if (request.url === '/v1/devices/revoke-all') json(response, { revoked: 2 })
      else {
        const id = decodeURIComponent((request.url ?? '').slice('/v1/devices/'.length))
        json(response, { id })
      }
    })
    const captured = capture()
    try {
      process.env.CLARA_API_URL = hub.url
      process.env.CLARA_API_TOKEN = 'hub-token'
      expect(await runDevicesCommand(['revoke', 'device/1'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('Revoked device device/1.')
      expect(hub.requests[0]).toMatchObject({
        method: 'DELETE',
        url: '/v1/devices/device%2F1',
      })

      captured.logs.length = 0
      expect(await runDevicesCommand(['revoke', '--all', '--json'])).toBe(0)
      expect(JSON.parse(captured.logs.join('\n'))).toEqual({ revoked: 2 })
      expect(hub.requests[1]).toMatchObject({
        method: 'POST',
        url: '/v1/devices/revoke-all',
      })

      captured.logs.length = 0
      expect(await runDevicesCommand(['revoke', '--all'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('Revoked 2 device(s).')
    } finally {
      captured.restore()
      await hub.close()
    }
  })

  it('validates revoke arguments', async () => {
    await expect(runDevicesCommand(['revoke'])).rejects.toThrow(
      'usage: clara devices revoke <id> | --all'
    )
    await expect(runDevicesCommand(['revoke', 'a', 'b'])).rejects.toThrow(
      'clara devices revoke accepts one device id'
    )
    await expect(runDevicesCommand(['revoke', '--all', 'device-1'])).rejects.toThrow(
      'revoke --all does not accept a device id'
    )
  })

  it('purges a revoked device', async () => {
    isolateEnv()
    const hub = await startHub((_request, response) => json(response, { id: 'device-1' }))
    const captured = capture()
    try {
      process.env.CLARA_API_URL = hub.url
      process.env.CLARA_API_TOKEN = 'hub-token'
      expect(await runDevicesCommand(['purge', 'device-1'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('Purged device device-1.')
      expect(hub.requests[0]).toMatchObject({
        method: 'POST',
        url: '/v1/devices/device-1/purge',
      })

      captured.logs.length = 0
      expect(await runDevicesCommand(['purge', 'device-1', '--json'])).toBe(0)
      expect(JSON.parse(captured.logs.join('\n'))).toEqual({ id: 'device-1' })
    } finally {
      captured.restore()
      await hub.close()
    }
  })

  it('validates purge arguments', async () => {
    await expect(runDevicesCommand(['purge'])).rejects.toThrow('usage: clara devices purge <id>')
    await expect(runDevicesCommand(['purge', 'a', 'b'])).rejects.toThrow(
      'clara devices purge accepts one device id'
    )
  })

  it('requires a running hub for list and mutations', async () => {
    isolateEnv()
    await expect(runDevicesCommand(['list'])).rejects.toThrow(
      'The hub is not running. Start it with `clara start hub`, then try again.'
    )
    await expect(runDevicesCommand(['revoke', 'device-1'])).rejects.toThrow(
      'The hub is not running'
    )
  })
})

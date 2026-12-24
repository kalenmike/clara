import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  panelBackendFile,
  runtimeFile,
  writePanelBackendHandoff,
  writeRuntimeState,
} from '@clara/runtime-state'
import { parseCredentials } from '../src/commands/onboard.ts'
import { resolvePaths } from '../src/paths.ts'
import { onboardClaim, onboardStart, onboardStatus } from '../src/setup/onboard.ts'
import type { SetupOptions, SetupResult } from '../src/setup/setup.ts'

const PASSWORD = 'correct horse battery staple'
const cleanup: (() => void)[] = []

afterEach(() => {
  for (const run of cleanup.splice(0).reverse()) run()
})

function makeContext() {
  const root = mkdtempSync(join(tmpdir(), 'clara-onboard-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  const env: NodeJS.ProcessEnv = {
    HOME: root,
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
    CLARA_RUNTIME_FILE: join(root, 'runtime.json'),
  }
  mkdirSync(env.CLARA_CONFIG_DIR!, { recursive: true })
  mkdirSync(env.CLARA_DATA_DIR!, { recursive: true })
  return { env, paths: resolvePaths(env), listenerTimeoutMs: 1_000 }
}

type Context = ReturnType<typeof makeContext>
type Hub = { owner: boolean; reset?: boolean; tokenRequired?: boolean; pairing?: boolean }

/** A stand-in hub: setup and pairing answer the way the real API does. */
async function startHub(context: Context, hub: Hub) {
  const calls: { path: string; body: Record<string, unknown> }[] = []
  const server: Server = createServer((request, response) => {
    let text = ''
    request.on('data', (chunk: Buffer) => (text += chunk.toString()))
    request.on('end', () => {
      const path = request.url ?? ''
      const send = (value: unknown, status = 200) => {
        response.writeHead(status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(value))
      }
      if (request.method === 'POST') {
        calls.push({ path, body: JSON.parse(text || '{}') as Record<string, unknown> })
      }
      if (path === '/v1/panel-auth/status') {
        send({
          authenticated: false,
          setupRequired: !hub.owner,
          setupTokenRequired: hub.tokenRequired === true,
          resetPending: hub.reset === true,
        })
      } else if (path === '/v1/panel-auth/setup') {
        hub.owner = true
        publishRuntime(context, url)
        send({
          user: { id: 'u1', username: 'kim', role: 'superadmin' },
          token: 'login-token',
          maxAgeSeconds: 60,
          remember: true,
        })
      } else if (path === '/v1/devices/pairings' && hub.pairing !== false) {
        send({ pairing: { id: 'p1', code: 'clara1_code' } })
      } else send({ error: { code: 'unavailable', message: 'Pairing is off' } }, 503)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => {
    server.closeAllConnections()
    server.close()
  })
  const { port } = server.address() as AddressInfo
  const url = `http://127.0.0.1:${port}/`
  writePanelBackendHandoff(
    {
      schema: 1,
      pid: process.pid,
      host: '127.0.0.1',
      port,
      url,
      token: 'backend',
      startedAt: new Date().toISOString(),
      version: '0.1.0',
    },
    panelBackendFile(context.env)
  )
  writeFileSync(join(context.paths.configDir, 'api.token'), 'api-token\n')
  return { calls }
}

function publishRuntime(context: Context, url: string): void {
  const now = new Date().toISOString()
  writeRuntimeState(
    {
      schema: 1,
      state: 'running',
      pid: process.pid,
      startedAt: now,
      updatedAt: now,
      version: '0.1.0',
      mode: 'local',
      configDir: context.paths.configDir,
      dataDir: context.paths.dataDir,
      local: {
        host: '127.0.0.1',
        port: Number(new URL(url).port),
        url,
        wsUrl: url.replace('http', 'ws'),
      },
    },
    runtimeFile(context.env)
  )
}

/** Runs only the owner step of the real setup. */
function fakeSetup(steps: SetupResult['steps'] = []) {
  return async (options: SetupOptions): Promise<SetupResult> => {
    await options.createOwner!(options.username!, options.password!, {
      ...(options.token ? { token: options.token } : {}),
    })
    return { code: steps.length > 0 ? 1 : 0, steps, service: 'none' }
  }
}

describe('onboard status', () => {
  it('asks for an account on a machine that never ran a hub', async () => {
    expect(await onboardStatus(makeContext())).toEqual({ state: 'needs-owner' })
  })

  it('reports a hub with data that is not running as stopped', async () => {
    const context = makeContext()
    writeFileSync(join(context.paths.dataDir, 'clara.db'), '')
    expect(await onboardStatus(context)).toEqual({ state: 'stopped' })
  })

  it('reads the owner state of a running hub that has no listener yet', async () => {
    const context = makeContext()
    await startHub(context, { owner: false, tokenRequired: true })
    expect(await onboardStatus(context)).toEqual({ state: 'needs-owner', tokenRequired: true })
  })

  it('is ready once the hub has an owner', async () => {
    const context = makeContext()
    await startHub(context, { owner: true })
    expect(await onboardStatus(context)).toEqual({ state: 'ready' })
  })

  it('offers a reset only when this user can read the reset token', async () => {
    const context = makeContext()
    await startHub(context, { owner: true, reset: true })
    expect(await onboardStatus(context)).toEqual({ state: 'ready' })
    writeFileSync(join(context.paths.configDir, 'admin-setup.txt'), 'reset-token\n')
    expect(await onboardStatus(context)).toEqual({ state: 'reset-pending' })
  })
})

describe('onboard claim', () => {
  const credentials = { username: 'kim', password: PASSWORD }

  it('creates the owner, keeps the login, and returns a local pairing code', async () => {
    const context = makeContext()
    const { calls } = await startHub(context, { owner: false })
    const claim = await onboardClaim(credentials, {
      ...context,
      installService: true,
      setup: fakeSetup(),
    })
    expect(claim).toEqual({
      username: 'kim',
      login: { token: 'login-token', remember: true },
      pairingCode: 'clara1_code',
    })
    expect(calls.map((call) => call.path)).toEqual(['/v1/panel-auth/setup', '/v1/devices/pairings'])
    expect(calls[0]!.body).toMatchObject({ remember: true })
    expect(calls[1]!.body).toEqual({ localOnly: true })
  })

  it('refuses a hub that already has an owner and never asks it for a code', async () => {
    const context = makeContext()
    const { calls } = await startHub(context, { owner: true })
    await expect(
      onboardClaim(credentials, { ...context, installService: true, setup: fakeSetup() })
    ).rejects.toMatchObject({ code: 'already_claimed' })
    expect(calls).toEqual([])
  })

  it('completes a host reset with the token on disk', async () => {
    const context = makeContext()
    const { calls } = await startHub(context, { owner: true, reset: true })
    writeFileSync(join(context.paths.configDir, 'admin-setup.txt'), 'reset-token\n')
    const claim = await onboardClaim(credentials, { ...context, installService: true })
    expect(claim.pairingCode).toBe('clara1_code')
    expect(calls[0]!.body).toMatchObject({ token: 'reset-token', password: PASSWORD })
  })

  it('keeps the account when a later step fails', async () => {
    const context = makeContext()
    await startHub(context, { owner: false })
    const claim = await onboardClaim(credentials, {
      ...context,
      installService: true,
      setup: fakeSetup([{ name: 'login service', status: 'failed', detail: 'no systemd' }]),
    })
    expect(claim).toMatchObject({ pairingCode: 'clara1_code', warning: 'no systemd' })
  })

  it('reports a missing code without losing the login', async () => {
    const context = { ...makeContext(), listenerTimeoutMs: 0 }
    await startHub(context, { owner: false, pairing: false })
    const claim = await onboardClaim(credentials, {
      ...context,
      installService: true,
      setup: fakeSetup(),
    })
    expect(claim.pairingCode).toBeUndefined()
    expect(claim.login.token).toBe('login-token')
    expect(claim.warning).toContain('Pairing is off')
  })

  it('names a required setup token', async () => {
    const context = makeContext()
    await startHub(context, { owner: false, tokenRequired: true })
    await expect(
      onboardClaim(credentials, { ...context, installService: true, setup: fakeSetup() })
    ).rejects.toMatchObject({ code: 'token_required' })
  })
})

describe('onboard start and input', () => {
  it('reports a hub that does not start', async () => {
    await expect(onboardStart({ ...makeContext(), start: async () => 1 })).rejects.toMatchObject({
      code: 'start_failed',
    })
  })

  it('waits for a started hub to answer before reporting it', async () => {
    const context = makeContext()
    writeFileSync(join(context.paths.dataDir, 'clara.db'), '')
    const start = async () => {
      setTimeout(() => void startHub(context, { owner: false }), 150)
      return 0
    }
    expect(await onboardStart({ ...context, start })).toEqual({ state: 'needs-owner' })
  })

  it('reads credentials without echoing them in errors', () => {
    expect(parseCredentials(`{"username":" kim ","password":" ${PASSWORD} "}`)).toEqual({
      username: 'kim',
      password: ` ${PASSWORD} `,
    })
    expect(() => parseCredentials(`{"password": ${PASSWORD}`)).toThrow('Send the username')
    expect(() => parseCredentials('{"username":"kim"}')).toThrow('required')
  })
})

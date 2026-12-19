import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateKey, generateSecretKey, loadSecretKey } from '@clara/crypto'
import { HarnessManager } from '../src/harness/manager.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import { HarnessStore } from '../src/harness/store.ts'
import { HarnessOfflineError } from '../src/harness/types.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

let dir: string
let db: ClaraDatabase
let manager: HarnessManager
let logMessages: string[]

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'clara-harness-manager-'))
  db = openDatabase(join(dir, 'clara.db'))
  const key = await loadSecretKey(generateSecretKey())
  const projects = new SpaceStore(db)
  logMessages = []
  manager = new HarnessManager(
    new HarnessStore({ db, key, keyVersion: 1 }),
    new HarnessMetadataStore(db, projects),
    projects,
    (message) => logMessages.push(message)
  )
  await manager.load()
})

afterEach(() => {
  manager.close()
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

async function enroll(harnessId = 'harness-a', adapterId = 'adapter-a') {
  const pairing = await manager.createPairing({ kind: 'opencode', label: 'OpenCode' })
  return manager.enroll({
    pairId: pairing.id,
    pairToken: pairing.token,
    harnessId,
    kind: 'opencode',
    label: 'OpenCode',
    adapterId,
    key: generateKey(),
    adapterVersion: '0.1.0',
    protocolVersion: 1,
    capabilities: {},
    transport: 'local',
  })
}

describe('harness manager', () => {
  it('starts unconfigured and returns a clear error', async () => {
    expect(manager.configured).toBe(false)
    expect((await manager.probeConnection('missing')).code).toBe('unconfigured')
    await expect(
      manager.requestFor('missing', { method: 'GET', path: '/info' }, AbortSignal.timeout(1000))
    ).rejects.toBeInstanceOf(HarnessOfflineError)
  })

  it('marks an enrolled adapter offline until its session registers', async () => {
    const result = await enroll()
    expect(result.connection.online).toBe(false)
    expect(manager.configured).toBe(true)
    expect((await manager.probeConnection(result.connection.id)).code).toBe('offline')

    await manager.setLive('harness-a', async () => Response.json({ protocol: 1 }), 'local')
    expect(manager.connection('harness-a')?.online).toBe(true)
    await manager.clearLive('harness-a')
    expect(manager.connection('harness-a')?.online).toBe(false)
  })

  it('refreshes the adapter version and capabilities on reconnect', async () => {
    const enrolled = await enroll()
    await manager.setLive(
      'harness-a',
      async (request) => {
        const path = new URL(request.url).pathname
        if (path === '/harness/v1/info') {
          return Response.json({
            protocol: 1,
            adapter: { name: 'opencode', version: '0.2.0' },
            harness: { kind: 'opencode', version: '2.1.1' },
            capabilities: { sessions: true, maintenance: { update: true } },
          })
        }
        return Response.json({ ok: true })
      },
      'local'
    )

    await waitFor(() => manager.connection('harness-a')?.adapterVersion === '0.2.0')
    expect(manager.connection('harness-a')).toMatchObject({
      id: enrolled.connection.id,
      adapterVersion: '0.2.0',
      harnessVersion: '2.1.1',
      capabilities: { sessions: true, maintenance: { update: true } },
    })
  })

  it('logs once when an outdated adapter reconnects', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      await enroll()
      let adapterVersion = '0.2.0'
      const fetch = async (request: Request) => {
        if (new URL(request.url).pathname === '/harness/v1/info') {
          return Response.json({
            protocol: 1,
            adapter: { name: 'opencode', version: adapterVersion },
            harness: { kind: 'opencode', version: '2.1.1' },
            capabilities: {},
          })
        }
        return Response.json({ ok: true })
      }

      await manager.setLive('harness-a', fetch, 'local')
      await waitFor(() => manager.connection('harness-a')?.adapterVersion === '0.2.0')
      await manager.clearLive('harness-a')

      adapterVersion = '0.2.1'
      await manager.setLive('harness-a', fetch, 'local')
      await waitFor(() => manager.connection('harness-a')?.adapterVersion === '0.2.1')

      const lines = stderr.mock.calls
        .map(([chunk]) => String(chunk))
        .join('')
        .split('\n')
        .filter((line) => line.includes('reports harness protocol'))
      expect(lines).toHaveLength(1)
      expect(lines[0]).toMatch(
        /^\d{4}-\d\d-\d\dT\S+ WARN {2}\[hub\] adapter opencode reports harness protocol 1; update it for Clara's current contract$/
      )
    } finally {
      stderr.mockRestore()
    }
  })

  it('keeps other harnesses when one is removed', async () => {
    const first = await enroll('harness-a', 'adapter-a')
    await enroll('harness-b', 'adapter-b')

    await manager.remove(first.connection.id)

    expect(manager.configured).toBe(true)
    expect(manager.list().map((connection) => connection.harnessId)).toEqual(['harness-b'])
  })

  it('hides a forgotten harness from the active list until it is deleted', async () => {
    const first = await enroll('harness-a', 'adapter-a')
    await enroll('harness-b', 'adapter-b')

    await manager.forget(first.connection.id)

    expect(manager.list().map((connection) => connection.harnessId)).toEqual(['harness-b'])
    expect(manager.listAll().map((connection) => connection.harnessId)).toEqual([
      'harness-a',
      'harness-b',
    ])
    expect(manager.listAll()[0]?.forgottenAt).toBeTypeOf('number')

    await manager.remove(first.connection.id)
    expect(manager.listAll().map((connection) => connection.harnessId)).toEqual(['harness-b'])
  })

  it('keeps every harness record linked to one location', async () => {
    await enroll()
    const space = manager.spaces.create({ name: 'Demo' })
    const location = manager.spaces.addProject(space.id, {
      harnessID: 'harness-a',
      directory: '/repo/demo',
    })
    for (const harnessProjectID of ['harness-project-a', 'harness-project-b']) {
      manager.spaces.linkHarnessProject({
        harnessID: 'harness-a',
        harnessProjectID,
        spaceID: space.id,
        projectID: location.projectID,
        locationID: location.id,
      })
    }
    expect(manager.spaces.harnessProjectIds('harness-a', location.projectID)).toEqual([
      'harness-project-a',
      'harness-project-b',
    ])
  })

  it('reports the live harness from the health route', async () => {
    const enrolled = await enroll()
    await manager.setLive(
      'harness-a',
      async (request) => {
        expect(new URL(request.url).pathname).toBe('/harness/v1/health')
        return Response.json({
          ok: true,
          code: 'ok',
          version: '2.1.1',
          latencyMs: 7,
        })
      },
      'local'
    )

    await expect(manager.probeConnection(enrolled.connection.id)).resolves.toMatchObject({
      ok: true,
      code: 'ok',
      version: '2.1.1',
      latencyMs: 7,
    })
  })

  it('overlays harness reachability from the health route', async () => {
    const enrolled = await enroll()
    const calls: string[] = []
    await manager.setLive(
      'harness-a',
      async (request) => {
        const path = new URL(request.url).pathname
        calls.push(path)
        if (path === '/harness/v1/info') return Response.json(infoResponse())
        return Response.json({ ok: true, code: 'ok', version: '2.1.1', latencyMs: 4 })
      },
      'local'
    )

    await waitFor(() => manager.connection('harness-a')?.harnessReachable === true)
    const connection = manager.list().find((item) => item.id === enrolled.connection.id)
    expect(connection).toMatchObject({
      harnessReachable: true,
      harnessCheckedAt: expect.any(Number),
    })
    expect(connection?.harnessError).toBeUndefined()
    expect(calls).toContain('/harness/v1/health')
  })

  it('treats a missing health route as unsupported without falling back to info', async () => {
    await enroll()
    const calls: string[] = []
    await manager.setLive(
      'harness-a',
      async (request) => {
        const path = new URL(request.url).pathname
        calls.push(path)
        if (path === '/harness/v1/info') return Response.json(infoResponse())
        return new Response('not found', { status: 404 })
      },
      'local'
    )

    await waitFor(() => calls.includes('/harness/v1/health'))
    await waitFor(() => calls.includes('/harness/v1/info'))
    // Let the probe started by `setLive` settle so this direct probe is not
    // skipped as an overlapping one.
    await new Promise((resolve) => setTimeout(resolve, 25))
    const connection = manager.connection('harness-a')
    expect(connection?.harnessReachable).toBeUndefined()
    expect(connection?.harnessError).toBeUndefined()

    const before = calls.length
    await expect(manager.probeHarnessReachability('harness-a')).resolves.toBeUndefined()
    expect(calls.slice(before)).toEqual(['/harness/v1/health'])
    expect(manager.connection('harness-a')?.harnessReachable).toBeUndefined()
  })

  it('clears reachability when the harness reports unsupported health', async () => {
    await enroll()
    let unsupported = false
    await manager.setLive(
      'harness-a',
      async (request) => {
        const path = new URL(request.url).pathname
        if (path === '/harness/v1/info') return Response.json(infoResponse())
        return Response.json(
          unsupported
            ? { ok: false, code: 'unsupported', message: 'No health route' }
            : { ok: true, code: 'ok', version: '2.1.1' }
        )
      },
      'local'
    )
    await waitFor(() => manager.connection('harness-a')?.harnessReachable === true)

    unsupported = true
    await manager.probeHarnessReachability('harness-a')

    const connection = manager.connection('harness-a')
    expect(connection?.harnessReachable).toBeUndefined()
    expect(connection?.harnessError).toBeUndefined()
  })

  it('does not mark an offline harness and clears reachability when the adapter leaves', async () => {
    await enroll()
    await expect(manager.probeHarnessReachability('harness-a')).resolves.toBeUndefined()

    await manager.setLive(
      'harness-a',
      async (request) => {
        const path = new URL(request.url).pathname
        if (path === '/harness/v1/info') return Response.json(infoResponse())
        return Response.json({ ok: true, code: 'ok', version: '2.1.1' })
      },
      'local'
    )
    await waitFor(() => manager.connection('harness-a')?.harnessReachable === true)

    await manager.clearLive('harness-a')

    expect(manager.connection('harness-a')?.harnessReachable).toBeUndefined()
    await expect(manager.probeHarnessReachability('harness-a')).resolves.toBeUndefined()
  })

  it('logs and notifies only when reachability changes', async () => {
    await enroll()
    let healthy = false
    await manager.setLive(
      'harness-a',
      async (request) => {
        const path = new URL(request.url).pathname
        if (path === '/harness/v1/info') return Response.json(infoResponse())
        return Response.json(
          healthy
            ? { ok: true, code: 'ok', version: '2.1.1' }
            : { ok: false, code: 'unreachable', message: 'OpenCode is down' }
        )
      },
      'local'
    )

    await waitFor(() => manager.connection('harness-a')?.harnessReachable === false)
    const unreachable = () =>
      logMessages.filter((message) => message.startsWith('harness unreachable'))
    expect(unreachable()).toHaveLength(1)
    expect(unreachable()[0]).toBe('harness unreachable (opencode, OpenCode): OpenCode is down')

    const generation = manager.generation
    await manager.probeHarnessReachability('harness-a')
    expect(manager.generation).toBe(generation)
    expect(unreachable()).toHaveLength(1)

    healthy = true
    await manager.probeHarnessReachability('harness-a')

    expect(manager.generation).toBeGreaterThan(generation)
    const reachable = () =>
      logMessages.filter((message) => message.startsWith('harness reachable again'))
    expect(reachable()).toHaveLength(1)
    expect(reachable()[0]).toBe('harness reachable again (opencode, OpenCode): 2.1.1')

    await manager.probeHarnessReachability('harness-a')
    expect(reachable()).toHaveLength(1)
  })

  it('reads a host resource sample from a live adapter', async () => {
    await enroll()
    const metrics = {
      sampledAt: new Date(1_000).toISOString(),
      platform: 'linux',
      arch: 'x64',
      cpu: { cores: 2, hostCores: 4, usagePercent: 25, source: 'cgroup' as const },
      memory: {
        totalBytes: 4 * 1024 ** 3,
        freeBytes: 1024 ** 3,
        usedPercent: 75,
        source: 'cgroup' as const,
      },
      disks: [],
    }
    await manager.setLive(
      'harness-a',
      async (request) => {
        expect(new URL(request.url).pathname).toBe('/harness/v1/host')
        return Response.json(metrics)
      },
      'local'
    )

    await expect(manager.hostResources('harness-a')).resolves.toEqual({
      state: 'ok',
      metrics,
    })
  })

  it('treats a missing host route as unsupported', async () => {
    await enroll()
    await manager.setLive(
      'harness-a',
      async () => new Response('not found', { status: 404 }),
      'local'
    )

    await expect(manager.hostResources('harness-a')).resolves.toEqual({ state: 'unsupported' })
  })

  it('keeps a host sample failure non-fatal', async () => {
    await enroll()
    await expect(manager.hostResources('harness-a')).resolves.toEqual({ state: 'unavailable' })

    await manager.setLive('harness-a', async () => Response.json({ ok: true }), 'local')
    await expect(manager.hostResources('harness-a')).resolves.toEqual({ state: 'unavailable' })

    await manager.setLive('harness-a', () => new Promise(() => {}), 'local')
    await expect(manager.hostResources('harness-a', 25)).resolves.toEqual({ state: 'unavailable' })
  })

  it('proxies through a live adapter session', async () => {
    await enroll()
    await manager.setLive(
      'harness-a',
      async (request) => {
        expect(new URL(request.url).pathname).toBe('/harness/v1/threads')
        return Response.json({ data: [], cursor: {} })
      },
      'local'
    )

    const response = await manager.requestFor(
      'harness-a',
      { method: 'GET', path: '/threads' },
      AbortSignal.timeout(1000)
    )
    expect((await response.json()) as { data: unknown[] }).toEqual({ data: [], cursor: {} })
    expect((await manager.probeConnection('missing')).ok).toBe(false)
  })

  it('times out a probe even when the adapter ignores the abort signal', async () => {
    const enrolled = await enroll()
    await manager.setLive('harness-a', () => new Promise(() => {}), 'local')

    const probe = await manager.probeConnection(enrolled.connection.id, 25)
    expect(probe.code).toBe('timeout')
    expect(probe.ok).toBe(false)
  })
})

async function waitFor(check: () => boolean, timeoutMs = 1_500): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('Timed out waiting for the condition')
}

function infoResponse() {
  return {
    protocol: 1,
    adapter: { name: 'opencode', version: '0.1.0' },
    harness: { kind: 'opencode', version: '2.1.1' },
    capabilities: {},
  }
}

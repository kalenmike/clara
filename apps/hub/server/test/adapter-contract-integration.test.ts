import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { generateKey, generateSecretKey, loadSecretKey } from '@clara/crypto'
import { HARNESS_PROTOCOL_VERSION } from '@clara/harness-protocol'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { HarnessManager } from '../src/harness/manager.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import { HarnessStore } from '../src/harness/store.ts'
import { toPanelHarness } from '../src/panel/harness.ts'
import { SpaceStore, type ProjectLocationState, type SpaceState } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

let dir: string
let db: ClaraDatabase
let manager: HarnessManager
let space: SpaceState
let location: ProjectLocationState

/**
 * The pre-spaces protocol 1 payloads: a location names `project`, a session
 * names `projectID`, and its location still carries `workspaceID`.
 */
const legacySession = {
  id: 'old-session-1',
  projectID: 'hp1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
  title: 'Legacy thread',
  location: { directory: '/repo/demo', workspaceID: 'legacy-workspace' },
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function adapterFetch(requests: string[]): (request: Request) => Promise<Response> {
  return async (request) => {
    const url = new URL(request.url)
    requests.push(`${url.pathname}${url.search}`)

    if (url.pathname === '/harness/v1/info') {
      return json({
        protocol: 1,
        adapter: { name: 'opencode', version: '0.1.0' },
        harness: { kind: 'opencode', version: '2.1.1' },
        capabilities: { projects: { list: true }, sessions: true },
      })
    }
    if (url.pathname === '/harness/v1/locations') {
      const directory = url.searchParams.get('directory') ?? ''
      return json({
        directory,
        project: { id: 'hp1', directory, canonical: '/repo/demo' },
      })
    }
    if (url.pathname === '/harness/v1/projects') {
      if (url.searchParams.get('archived') === 'true') return json([])
      return json([
        {
          id: 'hp1',
          canonical: '/repo/demo',
          name: 'Demo',
          time: { created: 1, updated: 2, active: 3 },
          sandboxes: [],
        },
      ])
    }
    if (url.pathname === '/harness/v1/threads') {
      return json({ data: [legacySession], cursor: { previous: null, next: null } })
    }
    if (url.pathname === '/harness/v1/threads/active') {
      return json({ data: {} })
    }
    if (url.pathname === '/harness/v1/permissions') {
      return json({ data: [] })
    }
    const match = /^\/harness\/v1\/threads\/([^/]+)$/.exec(url.pathname)
    if (match) return json({ data: legacySession })
    return json({ error: { code: 'not_found', message: 'not found' } }, 404)
  }
}

async function enrollProtocolOne(): Promise<void> {
  const pairing = await manager.createPairing({ kind: 'opencode', label: 'OpenCode' })
  await manager.enroll({
    pairId: pairing.id,
    pairToken: pairing.token,
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'OpenCode',
    adapterId: 'adapter-a',
    key: generateKey(),
    adapterVersion: '0.1.0',
    protocolVersion: 1,
    capabilities: {},
    transport: 'local',
  })
}

function createTestApi(): ReturnType<typeof createApiApp> {
  const deps: ApiDependencies = {
    harness: manager,
    info: { version: '0.1.0', protocol: HARNESS_PROTOCOL_VERSION },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string): Request {
  return new Request(`http://clara.local${path}`, {
    headers: { authorization: 'Bearer secret' },
  })
}

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  dir = mkdtempSync(join(tmpdir(), 'clara-adapter-contract-'))
  db = openDatabase(join(dir, 'clara.db'))
  const key = await loadSecretKey(generateSecretKey())
  const spaces = new SpaceStore(db)
  manager = new HarnessManager(
    new HarnessStore({ db, key, keyVersion: 1 }),
    new HarnessMetadataStore(db, spaces),
    spaces
  )
  await manager.load()

  await enrollProtocolOne()
  await manager.setLive('harness-a', adapterFetch([]), 'local')

  space = spaces.create({ name: 'Demo' })
  location = spaces.addProject(space.id, {
    harnessID: 'harness-a',
    directory: '/repo/demo',
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

describe('protocol 1 adapter integration', () => {
  it('loads legacy threads through the real hub API and marks the adapter outdated', async () => {
    const api = createTestApi()

    const harnessesResponse = await api.fetch(request('/v1/harnesses'))
    expect(harnessesResponse.status).toBe(200)
    const harnesses = (await harnessesResponse.json()) as Array<Record<string, unknown>>
    expect(harnesses).toEqual([
      expect.objectContaining({
        harnessID: 'harness-a',
        protocolVersion: 1,
        requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
        outdated: true,
      }),
    ])

    // The panel snapshot reads the same stored connection.
    expect(toPanelHarness(manager.connection('harness-a')!)).toMatchObject({
      protocolVersion: 1,
      requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
      outdated: true,
    })

    // The location has no harness project links until the API syncs it.
    expect(manager.spaces.linksForSpace(space.id)).toEqual([])

    const sessionsResponse = await api.fetch(
      request(`/v1/threads?space=${encodeURIComponent(space.id)}`)
    )
    const text = await sessionsResponse.text()
    expect(sessionsResponse.status, text).toBe(200)
    const body = JSON.parse(text) as { data: ClaraThread[] }
    expect(body.data).toHaveLength(1)

    const session = body.data[0]!
    expect(session).toMatchObject({
      harnessThreadID: 'old-session-1',
      title: 'Legacy thread',
      harnessID: 'harness-a',
      harnessProjectID: 'hp1',
      spaceID: space.id,
      projectID: location.projectID,
      location: { directory: '/repo/demo' },
    })
    expect(session.id).toBe(manager.metadata.publicIdForThread('harness-a', 'old-session-1'))
    expect(session.id).not.toBe('old-session-1')
    // The shim renamed the harness project id; the Clara project id is the
    // only value left under `projectID`.
    expect(session.projectID).not.toBe('hp1')
    expect(session.location).not.toHaveProperty('workspaceID')
    expect(session).not.toHaveProperty('workspaceID')

    // The listing resolved the Space and Project through the location sync.
    expect(manager.spaces.linksForSpace(space.id)).toEqual([
      expect.objectContaining({
        harness_id: 'harness-a',
        harness_project_id: 'hp1',
        project_id: location.projectID,
      }),
    ])
  })
})

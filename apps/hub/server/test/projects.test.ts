import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClaraSpace } from '@clara/api-contract'
import type { PanelHarnessLifecycle } from '@clara/shared-types'
import { HARNESS_PROTOCOL_VERSION } from '@clara/harness-protocol'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { HostActionService } from '../src/host/actions.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

let dir: string
let db: ClaraDatabase
let spaces: SpaceStore
let calls: Array<{ harnessID: string; path: string; search?: string }>

function harnessConnection(protocolVersion?: number) {
  return {
    id: 'h1',
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'Test harness',
    transport: 'local' as const,
    online: true,
    host: {
      hostname: 'build-box',
      platform: 'linux',
      arch: 'x64',
      installMethod: 'ssh' as const,
    },
    harnessVersion: '2.1.5',
    capabilities: { projects: { list: true, archive: true, unarchive: true, delete: true } },
    isActive: true,
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
    ...(protocolVersion === undefined ? {} : { protocolVersion }),
  }
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fakeHarness(protocolVersion?: number): HarnessManager {
  const connection = harnessConnection(protocolVersion)
  return {
    configured: true,
    generation: 1,
    active: connection,
    lastError: undefined,
    harnessId: 'harness-a',
    spaces,
    list: () => [connection],
    connection: (harnessID: string) => (harnessID === 'harness-a' ? connection : undefined),
    overlayThreadList: (value: { data: unknown[]; cursor: unknown }) => value,
    requestFor: async (
      harnessID: string,
      input: { path: string; search?: string; method?: string }
    ) => {
      calls.push({ harnessID, path: input.path, search: input.search })
      if (input.path === '/locations') {
        const directory = new URLSearchParams(input.search ?? '').get('directory') ?? ''
        return json({
          directory,
          harnessProject: { id: 'hp1', directory, canonical: '/repo/demo' },
        })
      }
      if (input.path === '/projects') {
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
      if (/\/projects\/[^/]+\/(archive|unarchive)$/.test(input.path)) {
        return json({ affected: 2 })
      }
      if (input.method === 'DELETE') return json({ affected: 5 })
      return json({ error: { code: 'not_found', message: 'not found' } }, 404)
    },
  } as unknown as HarnessManager
}

function createTestApi(protocolVersion?: number, lifecycle?: PanelHarnessLifecycle) {
  const deps: ApiDependencies = {
    harness: fakeHarness(protocolVersion),
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
    ...(lifecycle
      ? {
          hostActions: () =>
            ({
              adapterLifecycle: { view: () => lifecycle },
            }) as unknown as HostActionService,
        }
      : {}),
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://clara.local${path}`, {
    ...init,
    headers: { authorization: 'Bearer secret', ...init.headers },
  })
}

async function createSpace(
  api: ReturnType<typeof createTestApi>,
  name = 'Demo'
): Promise<ClaraSpace> {
  const response = await api.fetch(
    request('/v1/spaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    })
  )
  expect(response.status).toBe(200)
  return (await response.json()) as ClaraSpace
}

async function addProject(
  api: ReturnType<typeof createTestApi>,
  space: ClaraSpace,
  directory = '/repo/demo'
): Promise<ClaraSpace> {
  const response = await api.fetch(
    request(`/v1/spaces/${space.id}/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ harnessID: 'harness-a', directory }),
    })
  )
  const text = await response.text()
  expect(response.status, text).toBe(200)
  return JSON.parse(text) as ClaraSpace
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-spaces-'))
  db = openDatabase(join(dir, 'clara.db'))
  spaces = new SpaceStore(db)
  calls = []
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES ('harness-a', 'opencode', 1, 1)`
  ).run()
})

afterEach(() => {
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

describe('space store', () => {
  it('creates a container with no projects and tracks a default project and location', () => {
    const space = spaces.create({ name: 'Demo' })
    expect(spaces.get(space.id)?.projects).toEqual([])
    const location = spaces.addProject(space.id, {
      harnessID: 'harness-a',
      directory: '/repo/demo',
    })
    const project = spaces.project(location.projectID)
    expect(project?.locations.map((item) => item.id)).toEqual([location.id])
    expect(spaces.space(space.id)?.defaultProjectID).toBe(location.projectID)
    expect(project?.project.defaultLocationID).toBe(location.id)
    expect(spaces.findLocationByCanonical('harness-a', '/repo/demo')?.id).toBe(location.id)
    spaces.linkHarnessProject({
      harnessID: 'harness-a',
      harnessProjectID: 'hp1',
      spaceID: space.id,
      projectID: location.projectID,
      locationID: location.id,
    })
    expect(spaces.projectForHarnessProject('harness-a', 'hp1')?.id).toBe(location.projectID)
    expect(spaces.locationForHarnessProject('harness-a', 'hp1')?.id).toBe(location.id)
  })

  it('detaches thread metadata when a space is removed', () => {
    const space = spaces.create({ name: 'Demo' })
    db.prepare(
      `INSERT INTO clara_threads
         (id, harness_id, thread_id, space_id, first_seen_at, last_seen_at)
       VALUES ('thread-s1', 'harness-a', 's1', ?, 1, 1)`
    ).run(space.id)
    expect(spaces.delete(space.id)).toBe(true)
    const row = db.prepare("SELECT space_id FROM clara_threads WHERE thread_id = 's1'").get() as {
      space_id: string | null
    }
    expect(row.space_id).toBeNull()
  })

  it('links a harness record independently from more than one Clara space', () => {
    const first = spaces.create({ name: 'First' })
    const second = spaces.create({ name: 'Second' })
    const firstLocation = spaces.addProject(first.id, {
      harnessID: 'harness-a',
      directory: '/repo/first',
    })
    const secondLocation = spaces.addProject(second.id, {
      harnessID: 'harness-a',
      directory: '/repo/second',
    })

    expect(
      spaces.claimHarnessProject({
        harnessID: 'harness-a',
        harnessProjectID: 'hp1',
        spaceID: first.id,
        projectID: firstLocation.projectID,
        locationID: firstLocation.id,
      })
    ).toBe(true)
    expect(
      spaces.claimHarnessProject({
        harnessID: 'harness-a',
        harnessProjectID: 'hp1',
        spaceID: second.id,
        projectID: secondLocation.projectID,
        locationID: secondLocation.id,
      })
    ).toBe(true)

    expect(spaces.projectForHarnessProject('harness-a', 'hp1', first.id)?.id).toBe(
      firstLocation.projectID
    )
    expect(spaces.projectForHarnessProject('harness-a', 'hp1', second.id)?.id).toBe(
      secondLocation.projectID
    )
    expect(spaces.locationForHarnessProject('harness-a', 'hp1', first.id)?.id).toBe(
      firstLocation.id
    )
    expect(spaces.locationForHarnessProject('harness-a', 'hp1', second.id)?.id).toBe(
      secondLocation.id
    )
    expect(spaces.linksForHarnessProject('harness-a', 'hp1')).toHaveLength(2)
  })
})

describe('space routes', () => {
  it('lists paired harnesses with the host they report', async () => {
    const api = createTestApi(1)
    const response = await api.fetch(request('/v1/harnesses'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      expect.objectContaining({
        harnessID: 'harness-a',
        label: 'Test harness',
        host: {
          hostname: 'build-box',
          platform: 'linux',
          arch: 'x64',
          installMethod: 'ssh',
        },
        transport: 'local',
        harnessVersion: '2.1.5',
        protocolVersion: 1,
        requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
        outdated: true,
        notifyWhenOffline: true,
      }),
    ])
  })

  it('includes requested lifecycle in the harness list used by clients', async () => {
    const lifecycle: PanelHarnessLifecycle = {
      state: 'offline',
      desired: 'stopped',
      since: '2027-01-01T00:00:00.000Z',
    }
    const api = createTestApi(1, lifecycle)
    const response = await api.fetch(request('/v1/harnesses'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([expect.objectContaining({ lifecycle })])
  })

  it('marks a harness on the current protocol as current', async () => {
    const api = createTestApi(HARNESS_PROTOCOL_VERSION)
    const response = await api.fetch(request('/v1/harnesses'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      expect.objectContaining({
        harnessID: 'harness-a',
        protocolVersion: HARNESS_PROTOCOL_VERSION,
        requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
        outdated: false,
      }),
    ])
  })

  it('lists Clara spaces without asking the harness', async () => {
    const api = createTestApi()
    const space = await createSpace(api)
    calls = []
    const response = await api.fetch(request('/v1/spaces'))
    expect(response.status).toBe(200)
    const body = (await response.json()) as ClaraSpace[]
    expect(body.map((item) => item.id)).toEqual([space.id])
    expect(calls).toEqual([])
  })

  it('adds a project, links every matching harness record, and archives both sides', async () => {
    const api = createTestApi()
    const space = await addProject(api, await createSpace(api))
    const locationCall = calls.find((call) => call.path === '/locations')
    const locationSearch = new URLSearchParams(locationCall?.search ?? '')
    expect(locationSearch.get('directory')).toBe('/repo/demo')
    expect(locationSearch.get('location[directory]')).toBeNull()
    expect(space.projects).toHaveLength(1)
    expect(space.projects[0]?.locations[0]).toMatchObject({
      harnessLabel: 'Test harness',
      harnessHost: {
        hostname: 'build-box',
        platform: 'linux',
        arch: 'x64',
        installMethod: 'ssh',
      },
      linked: true,
      harnessProjectIDs: ['hp1'],
      directory: '/repo/demo',
    })
    expect(space.projects[0]?.defaultLocationID).toBe(space.projects[0]?.locations[0]?.id)

    const archived = await api.fetch(request(`/v1/spaces/${space.id}/archive`, { method: 'POST' }))
    expect(archived.status).toBe(200)
    const body = (await archived.json()) as {
      space: ClaraSpace
      harnesses: Array<{ ok: boolean; affected?: number }>
    }
    expect(body.space.time.archived).toBeDefined()
    expect(body.harnesses).toEqual([expect.objectContaining({ ok: true, affected: 2 })])
  })

  it('removes a space from Clara without signalling the harness', async () => {
    const api = createTestApi()
    const space = await addProject(api, await createSpace(api))
    calls = []
    const response = await api.fetch(
      request(`/v1/spaces/${space.id}?mode=disconnect`, { method: 'DELETE' })
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ removed: true, harnesses: [] })
    expect(calls).toEqual([])
  })

  it('propagates deletion to every linked harness record', async () => {
    const api = createTestApi()
    const space = await addProject(api, await createSpace(api))
    calls = []
    const response = await api.fetch(request(`/v1/spaces/${space.id}`, { method: 'DELETE' }))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      harnesses: Array<{ ok: boolean; affected?: number }>
    }
    expect(body.harnesses).toEqual([expect.objectContaining({ ok: true, affected: 5 })])
    expect(calls).toEqual([{ harnessID: 'harness-a', path: '/projects/hp1' }])
    const missing = await api.fetch(request(`/v1/spaces/${space.id}`))
    expect(missing.status).toBe(404)
  })

  it('adds the same linked harness record to another Clara space', async () => {
    const api = createTestApi()
    const first = await addProject(api, await createSpace(api, 'First'))
    const second = await createSpace(api, 'Second')

    const response = await api.fetch(
      request(`/v1/spaces/${second.id}/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ harnessID: 'harness-a', directory: '/repo/demo/sub' }),
      })
    )

    const text = await response.text()
    expect(response.status, text).toBe(200)
    const updated = JSON.parse(text) as ClaraSpace
    expect(updated.projects).toHaveLength(1)
    expect(updated.projects[0]?.canonical).toBe('/repo/demo')
    expect(updated.projects[0]?.locations[0]).toMatchObject({
      directory: '/repo/demo/sub',
      harnessProjectIDs: ['hp1'],
      linked: true,
    })
    expect(spaces.harnessProjectIds('harness-a', first.projects[0]!.id)).toEqual(['hp1'])
    expect(spaces.linksForHarnessProject('harness-a', 'hp1')).toHaveLength(2)
  })

  it('offers a harness project already linked in another space', async () => {
    const api = createTestApi()
    await addProject(api, await createSpace(api, 'First'))
    const second = await createSpace(api, 'Second')

    const response = await api.fetch(
      request(`/v1/spaces/${second.id}/projects/available?harnessID=harness-a`)
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      expect.objectContaining({ harnessID: 'harness-a', harnessProjectID: 'hp1' }),
    ])
  })

  it('leaves a harness project shared by another space untouched on archive and delete', async () => {
    const api = createTestApi()
    const first = await addProject(api, await createSpace(api, 'First'))
    const second = await addProject(api, await createSpace(api, 'Second'), '/repo/demo/sub')
    calls = []

    const archived = await api.fetch(request(`/v1/spaces/${first.id}/archive`, { method: 'POST' }))
    expect(archived.status).toBe(200)
    const archiveBody = (await archived.json()) as {
      space: ClaraSpace
      harnesses: Array<{ ok: boolean }>
    }
    expect(archiveBody.space.time.archived).toBeDefined()
    expect(archiveBody.harnesses).toEqual([])
    expect(calls).toEqual([])

    const removed = await api.fetch(request(`/v1/spaces/${first.id}`, { method: 'DELETE' }))
    expect(removed.status).toBe(200)
    const deleteBody = (await removed.json()) as { harnesses: Array<{ ok: boolean }> }
    expect(deleteBody.harnesses).toEqual([])
    expect(calls).toEqual([])
    expect(spaces.get(second.id)?.projects).toHaveLength(1)
    expect(spaces.linksForHarnessProject('harness-a', 'hp1')).toHaveLength(1)
  })

  it('drops stale linked records when a location is resolved again', async () => {
    const api = createTestApi()
    const space = await addProject(api, await createSpace(api))
    const location = space.projects[0]?.locations[0]
    expect(location).toBeDefined()
    spaces.linkHarnessProject({
      harnessID: 'harness-a',
      harnessProjectID: 'hp-stale',
      spaceID: space.id,
      projectID: location!.projectID,
      locationID: location!.id,
    })

    const response = await api.fetch(request(`/v1/spaces/${space.id}/sync`, { method: 'POST' }))

    expect(response.status).toBe(200)
    const synced = (await response.json()) as ClaraSpace
    expect(spaces.linkForHarnessProject('harness-a', 'hp-stale')).toBeUndefined()
    expect(synced.projects[0]?.locations[0]?.harnessProjectIDs).toEqual(['hp1'])
  })
})

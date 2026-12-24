import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClaraRepository, ClaraSpace } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

const REMOTE = 'git@github.com:me/demo.git'
const HTTPS_REMOTE = 'https://github.com/me/demo.git'

type Folder = { repository?: ClaraRepository; record?: string }
type Harness = {
  id: string
  kind: string
  deviceID: string
  online: boolean
  folders: Record<string, Folder>
}

let dir: string
let db: ClaraDatabase
let spaces: SpaceStore
let harnesses: Harness[]
let api: ReturnType<typeof createApiApp>
let space: ClaraSpace

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function connection(harness: Harness) {
  return {
    id: harness.id,
    harnessId: harness.id,
    kind: harness.kind,
    label: harness.kind,
    transport: 'local' as const,
    online: harness.online,
    host: { deviceID: harness.deviceID, hostname: harness.deviceID },
    capabilities: {},
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 1,
  }
}

function manager(): HarnessManager {
  return {
    configured: true,
    spaces,
    list: () => harnesses.map(connection),
    connection: (id: string) => {
      const harness = harnesses.find((item) => item.id === id)
      return harness ? connection(harness) : undefined
    },
    requestFor: async (id: string, input: { path: string; search?: string }) => {
      const harness = harnesses.find((item) => item.id === id)!
      if (input.path === '/projects') return json([])
      const directory = new URLSearchParams(input.search ?? '').get('directory') ?? ''
      const folder = harness.folders[directory]
      if (!folder) {
        return json({ error: { code: 'LocationNotFoundError', message: 'missing' } }, 404)
      }
      return json({
        directory,
        ...(folder.repository ? { repository: folder.repository } : {}),
        harnessProject: { id: folder.record ?? directory, directory, canonical: directory },
      })
    },
  } as unknown as HarnessManager
}

function pair(id: string, deviceID: string, folders: Harness['folders'], online = true): Harness {
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'claude', 1, 1)`
  ).run(id)
  const harness = { id, kind: id.split('-')[0]!, deviceID, online, folders }
  harnesses.push(harness)
  return harness
}

async function call(
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; body: ClaraSpace & { error?: { code: string; details?: unknown } } }> {
  const response = await api.fetch(
    new Request(`http://clara.local/v1/spaces${path}`, {
      method,
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  )
  return { status: response.status, body: (await response.json()) as never }
}

const host = (deviceID: string) => `device:${deviceID}`
const add = (deviceID: string, directory: string, extra: object = {}) =>
  call('POST', `/${space.id}/projects`, { hostID: host(deviceID), directory, ...extra })

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'clara-identity-'))
  db = openDatabase(join(dir, 'clara.db'))
  spaces = new SpaceStore(db)
  harnesses = []
  const deps: ApiDependencies = {
    harness: manager(),
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
  }
  api = createApiApp(deps, { token: 'secret' })
  const repo = { repository: { remote: REMOTE } }
  pair('claude-desktop', 'desktop', { '/code/demo': repo, '/notes': {}, '/code/copy': repo })
  pair('opencode-desktop', 'desktop', {
    '/code/demo': { ...repo, record: 'shared' },
    '/code/copy': { ...repo, record: 'shared' },
    '/notes': { record: 'global' },
    '/plans': { record: 'global' },
  })
  pair('claude-laptop', 'laptop', {
    '/src/demo': { repository: { remote: HTTPS_REMOTE } },
    '/notes': {},
  })
  space = (await call('POST', '', { name: 'Demo' })).body
  await call('POST', `/${space.id}/devices`, { hostID: host('desktop') })
  await call('POST', `/${space.id}/devices`, { hostID: host('laptop') })
})

afterEach(() => {
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

describe('space devices', () => {
  it('lists only the devices added to the space', async () => {
    const { body } = await call('DELETE', `/${space.id}/devices/${host('laptop')}`)
    expect(body.devices).toEqual([
      expect.objectContaining({ hostID: host('desktop'), name: 'desktop', online: true }),
    ])
    expect(body.devices?.[0]?.harnesses.map((item) => item.harnessID)).toEqual([
      'claude-desktop',
      'opencode-desktop',
    ])
    const refused = await add('laptop', '/src/demo')
    expect(refused.status).toBe(409)
    expect(refused.body.error?.code).toBe('device_not_in_space')
  })

  it('removes a device with its locations and keeps the project elsewhere', async () => {
    const first = await add('desktop', '/code/demo')
    const projectID = first.body.projects[0]!.id
    await add('laptop', '/src/demo', { projectID })
    const { body } = await call('DELETE', `/${space.id}/devices/${host('desktop')}`)
    expect(body.projects.map((item) => item.id)).toEqual([projectID])
    expect(body.projects[0]?.locations.map((item) => item.harnessID)).toEqual(['claude-laptop'])
  })

  it('stays in the space when an adapter starts reporting its device ID', async () => {
    harnesses = harnesses.map((item) =>
      item.deviceID === 'laptop' ? { ...item, deviceID: 'new-id' } : item
    )
    const { body } = await call('GET', `/${space.id}`)
    expect(body.devices?.map((item) => item.hostID)).toEqual([host('desktop'), host('new-id')])
  })
})

describe('adding a folder', () => {
  it('binds every harness on the device to one project', async () => {
    const { status, body } = await add('desktop', '/code/demo')
    expect(status).toBe(200)
    expect(body.projects).toHaveLength(1)
    expect(body.projects[0]?.locations).toEqual([
      expect.objectContaining({ harnessID: 'claude-desktop', linked: true }),
      expect.objectContaining({ harnessID: 'opencode-desktop', linked: true }),
    ])
  })

  it('asks before joining another copy and saves nothing until answered', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    const asked = await add('laptop', '/src/demo')
    expect(asked.status).toBe(409)
    expect(asked.body.error).toMatchObject({
      code: 'repository_match',
      details: { projectID },
    })
    expect(spaces.projects(space.id)).toHaveLength(1)
    expect(spaces.locations(projectID)).toHaveLength(2)

    const joined = await add('laptop', '/src/demo', { projectID })
    expect(joined.body.projects).toHaveLength(1)
    expect(joined.body.projects[0]?.locations).toHaveLength(3)
  })

  it('keeps a copy separate and never suggests merging it', async () => {
    await add('desktop', '/code/demo')
    const { status, body } = await add('desktop', '/code/copy', { separate: true })
    expect(status).toBe(200)
    expect(body.projects).toHaveLength(2)
    expect(body.projects[1]?.locations.every((item) => item.linked)).toBe(true)
    expect(body.mergeSuggestions).toEqual([])
    const at = (directory: string) =>
      spaces.locationForHarnessProject('opencode-desktop', 'shared', space.id, directory)?.directory
    expect(at('/code/copy/src')).toBe('/code/copy')
    expect(at('/code/demo')).toBe('/code/demo')
  })

  it('treats one plain path on two devices as two projects', async () => {
    await add('desktop', '/notes')
    const { status, body } = await add('laptop', '/notes')
    expect(status).toBe(200)
    expect(body.projects).toHaveLength(2)
  })

  it('accepts more than one plain folder on a harness with a catch-all record', async () => {
    await add('desktop', '/notes')
    const { status, body } = await add('desktop', '/plans')
    expect(status).toBe(200)
    expect(body.projects).toHaveLength(2)
    // Claude cannot open /plans, so only OpenCode is bound.
    expect(body.projects[1]?.locations.map((item) => item.harnessID)).toEqual(['opencode-desktop'])
  })

  it('saves nothing when no harness can find the folder', async () => {
    const { status, body } = await add('desktop', '/nope')
    expect(status).toBe(404)
    expect(body.error?.code).toBe('directory_not_found')
    expect(spaces.projects(space.id)).toEqual([])
  })

  it('binds a harness paired later on the same device', async () => {
    await add('desktop', '/code/demo')
    pair('pi-desktop', 'desktop', { '/code/demo': {} })
    const { body } = await call('POST', `/${space.id}/sync`)
    expect(body.projects[0]?.locations.map((item) => item.harnessID)).toContain('pi-desktop')
  })
})

describe('merging projects', () => {
  async function twoCopies() {
    for (const item of harnesses) item.online = false
    const first = (await add('desktop', '/code/demo')).body.projects[0]!.id
    const second = (await add('laptop', '/src/demo')).body.projects[1]!.id
    for (const item of harnesses) item.online = true
    return { first, second }
  }

  it('suggests copies found later without merging them, and remembers a refusal', async () => {
    const { first, second } = await twoCopies()
    const synced = (await call('POST', `/${space.id}/sync`)).body
    expect(synced.projects).toHaveLength(2)
    expect(synced.mergeSuggestions).toEqual([{ projectIDs: [first, second] }])

    await call('PATCH', `/${space.id}/projects/${second}`, { keepSeparate: true })
    const after = (await call('POST', `/${space.id}/sync`)).body
    expect(after.mergeSuggestions).toEqual([])
    expect(after.projects).toHaveLength(2)
  })

  it('moves threads, history, Cases, and the space default', async () => {
    const { first, second } = await twoCopies()
    const moved = spaces.locations(second)[0]!
    spaces.update(space.id, { defaultProjectID: second })
    spaces.updateProject(second, { name: 'Laptop copy' })
    db.prepare(
      `INSERT INTO clara_threads
         (id, harness_id, thread_id, space_id, project_id, location_id, first_seen_at, last_seen_at)
       VALUES ('t1', 'claude-laptop', 'n1', ?, ?, ?, 1, 1)`
    ).run(space.id, second, moved.id)
    db.prepare(
      `INSERT INTO clara_cases
         (id, harness_id, thread_id, space_id, project_id, created_at, updated_at)
       VALUES ('c1', 'claude-laptop', 'n1', ?, ?, 1, 1)`
    ).run(space.id, second)

    const { status, body } = await call('POST', `/${space.id}/projects/${first}/merge`, {
      from: second,
    })
    expect(status).toBe(200)
    expect(body.projects.map((item) => item.id)).toEqual([first])
    expect(body.projects[0]?.name).toBe('Laptop copy')
    expect(body.defaultProjectID).toBe(first)
    for (const table of ['clara_threads', 'clara_cases']) {
      expect(db.prepare(`SELECT project_id FROM ${table}`).all(), table).toEqual([
        { project_id: first },
      ])
    }
  })
})

describe('moving a project to another space', () => {
  const TABLES = ['clara_threads', 'history_threads', 'clara_cases', 'harness_project_links']
  let target: ClaraSpace

  type Moved = { projectID: string; merged: boolean; cases: number; space: ClaraSpace }
  const move = async (projectID: string, spaceID = target.id, from = space.id) => {
    const result = await call('POST', `/${from}/projects/${projectID}/move`, { spaceID })
    return { status: result.status, body: result.body as unknown as Moved & typeof result.body }
  }
  const addTo = async (spaceID: string, directory: string) => {
    await call('POST', `/${spaceID}/devices`, { hostID: host('desktop') })
    const { body } = await call('POST', `/${spaceID}/projects`, {
      hostID: host('desktop'),
      directory,
    })
    return body.projects.at(-1)!.id
  }
  const homes = (table: string) =>
    db.prepare(`SELECT DISTINCT space_id, project_id FROM ${table}`).all()

  /** One thread with history, its Case, and a draft Case with no thread. */
  function seed(projectID: string) {
    const location = spaces.locations(projectID)[0]!
    db.prepare(
      `INSERT INTO clara_threads
         (id, harness_id, thread_id, space_id, project_id, location_id, first_seen_at, last_seen_at)
       VALUES ('t1', ?, 'n1', ?, ?, ?, 1, 1)`
    ).run(location.harnessID, space.id, projectID, location.id)
    db.prepare(
      `INSERT INTO history_threads
         (thread_id, harness_id, space_id, project_id, location_id, created_at, updated_at)
       VALUES ('t1', ?, ?, ?, ?, 1, 1)`
    ).run(location.harnessID, space.id, projectID, location.id)
    const insertCase = db.prepare(
      `INSERT INTO clara_cases
         (id, harness_id, thread_id, space_id, project_id, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'keep me', 1, 1)`
    )
    insertCase.run('c1', location.harnessID, 'n1', space.id, projectID)
    insertCase.run('draft', null, null, space.id, projectID)
    db.prepare(
      `INSERT INTO clara_case_threads
         (case_id, harness_id, thread_id, role, created_at, updated_at)
       VALUES ('c1', ?, 'n1', 'root', 1, 1)`
    ).run(location.harnessID)
  }

  beforeEach(async () => {
    target = (await call('POST', '', { name: 'Target' })).body
  })

  it('keeps the project and everything it owns when the folder is new there', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    const other = (await add('desktop', '/notes')).body.projects[1]!.id
    spaces.update(space.id, { defaultProjectID: projectID })
    seed(projectID)

    // The move is Clara's own data, so an offline harness does not block it.
    for (const item of harnesses) item.online = false
    const { status, body } = await move(projectID)
    expect(status).toBe(200)
    expect(body).toMatchObject({ projectID, merged: false, cases: 2 })
    expect(body.space).toMatchObject({ id: target.id, defaultProjectID: projectID })
    expect(body.space.devices?.map((item) => item.hostID)).toEqual([host('desktop')])
    expect(spaces.projects(space.id).map((item) => item.project.id)).toEqual([other])
    expect(spaces.space(space.id)?.defaultProjectID).toBe(other)
    for (const table of TABLES.slice(0, 3)) {
      expect(homes(table), table).toEqual([{ space_id: target.id, project_id: projectID }])
    }
    expect(db.prepare('SELECT id, notes FROM clara_cases ORDER BY id').all()).toEqual([
      { id: 'c1', notes: 'keep me' },
      { id: 'draft', notes: 'keep me' },
    ])
    expect(db.prepare('SELECT case_id FROM clara_case_threads').all()).toEqual([{ case_id: 'c1' }])
  })

  it('combines with the project that already has the folder on every harness', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    const existing = await addTo(target.id, '/code/demo')
    const kept = spaces.locations(existing).map((item) => item.id)
    spaces.updateProject(existing, { name: 'Existing' })
    spaces.updateProject(projectID, { name: 'Moved' })
    seed(projectID)

    const { status, body } = await move(projectID)
    expect(status).toBe(200)
    expect(body).toMatchObject({ projectID: existing, merged: true, cases: 2 })
    expect(body.space.projects).toHaveLength(1)
    expect(body.space.projects[0]).toMatchObject({ id: existing, name: 'Existing' })
    expect(body.space.projects[0]?.locations.every((item) => item.linked)).toBe(true)
    expect(spaces.locations(existing).map((item) => item.id)).toEqual(kept)
    expect(spaces.projects(space.id)).toEqual([])
    expect(spaces.space(space.id)?.defaultProjectID).toBeUndefined()
    for (const table of TABLES) {
      expect(homes(table), table).toEqual([{ space_id: target.id, project_id: existing }])
    }
    for (const table of ['clara_threads', 'history_threads']) {
      expect(db.prepare(`SELECT location_id FROM ${table}`).all()).toEqual([
        { location_id: kept[0] },
      ])
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM clara_project_locations').get()).toEqual({
      n: kept.length,
    })
    expect(db.pragma('foreign_key_check')).toEqual([])
  })

  it('lets the folder be added to the first space again without its Cases', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    seed(projectID)
    await move(projectID)
    const { status, body } = await add('desktop', '/code/demo')
    expect(status).toBe(200)
    expect(body.projects).toHaveLength(1)
    expect(body.projects[0]?.id).not.toBe(projectID)
    expect(homes('clara_cases')).toEqual([{ space_id: target.id, project_id: projectID }])
  })

  it('suggests, but does not make, a merge with another clone', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    const copy = await addTo(target.id, '/code/copy')
    const { status, body } = await move(projectID)
    expect(status).toBe(200)
    expect(body.merged).toBe(false)
    expect(body.space.projects).toHaveLength(2)
    expect(body.space.mergeSuggestions?.[0]?.projectIDs.toSorted()).toEqual(
      [copy, projectID].toSorted()
    )
  })

  it('refuses a move that matches two projects and changes nothing', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    await add('desktop', '/code/copy', { projectID })
    await addTo(target.id, '/code/demo')
    await call('POST', `/${target.id}/projects`, {
      hostID: host('desktop'),
      directory: '/code/copy',
      separate: true,
    })
    seed(projectID)
    const before = TABLES.map(homes)

    const { status, body } = await move(projectID)
    expect(status).toBe(409)
    expect(body.error?.code).toBe('project_conflict')
    expect(TABLES.map(homes)).toEqual(before)
    expect(spaces.projectState(projectID)?.spaceID).toBe(space.id)
  })

  it('refuses the same, a missing, or an archived space', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    expect((await move(projectID, space.id)).body.error?.code).toBe('invalid_space')
    expect((await move(projectID, 's_missing')).status).toBe(404)
    expect((await move(projectID, space.id, target.id)).status).toBe(404)
    spaces.setArchived(target.id, true)
    expect((await move(projectID)).body.error?.code).toBe('space_archived')
    expect(spaces.projectState(projectID)?.spaceID).toBe(space.id)
  })
})

describe('relinking a folder', () => {
  const relink = (projectID: string, directory: string, extra: object = {}) =>
    call('POST', `/${space.id}/projects/${projectID}/relink`, {
      hostID: host('desktop'),
      from: '/code/demo',
      directory,
      ...extra,
    })

  function moveFolder(directory: string, folder: Folder) {
    for (const item of harnesses.filter((entry) => entry.deviceID === 'desktop')) {
      delete item.folders['/code/demo']
      item.folders[directory] = folder
    }
  }

  it('reports a missing folder, then follows it and keeps earlier threads listed', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    moveFolder('/work/demo', { repository: { remote: REMOTE } })
    const missing = (await call('POST', `/${space.id}/sync`)).body
    expect(missing.projects[0]?.locations.every((item) => item.missing)).toBe(true)

    const { status, body } = await relink(projectID, '/work/demo')
    expect(status).toBe(200)
    expect(body.projects[0]).toMatchObject({ id: projectID, canonical: '/work/demo' })
    expect(body.projects[0]?.locations).toEqual([
      expect.objectContaining({ directory: '/work/demo', linked: true }),
      expect.objectContaining({ directory: '/work/demo', linked: true }),
    ])
    expect(body.projects[0]?.locations.some((item) => item.missing)).toBe(false)

    await call('POST', `/${space.id}/sync`)
    expect(spaces.harnessProjectIds('claude-desktop', projectID)).toEqual([
      '/code/demo',
      '/work/demo',
    ])
  })

  it('needs confirmation for a different repository', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    moveFolder('/work/other', { repository: { remote: 'git@github.com:me/other.git' } })
    const refused = await relink(projectID, '/work/other')
    expect(refused.body.error?.code).toBe('repository_mismatch')
    expect(spaces.locations(projectID)[0]?.directory).toBe('/code/demo')
    expect((await relink(projectID, '/work/other', { force: true })).status).toBe(200)
  })

  it('writes nothing when one harness cannot open the folder', async () => {
    const projectID = (await add('desktop', '/code/demo')).body.projects[0]!.id
    harnesses[0]!.folders['/work/demo'] = { repository: { remote: REMOTE } }
    expect((await relink(projectID, '/work/demo')).body.error?.code).toBe('directory_not_found')
    expect(spaces.locations(projectID).map((item) => item.directory)).toEqual([
      '/code/demo',
      '/code/demo',
    ])
  })
})

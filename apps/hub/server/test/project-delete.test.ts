import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClaraProjectDeleteResult, ClaraThreadMessage } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import { CaseStore } from '../src/cases/store.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import { HistoryService } from '../src/history/service.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'
import { ThreadStarsStore } from '../src/threads/stars.ts'

const OPENCODE = 'harness-open'
const CLAUDE = 'harness-claude'

let dir: string
let db: ClaraDatabase
let spaces: SpaceStore
let metadata: HarnessMetadataStore
let cases: CaseStore
let history: HistoryService
let api: ReturnType<typeof createApiApp>
let calls: string[]
let online: boolean
let spaceID: string

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status })
}

function connection(harnessID: string) {
  if (harnessID !== OPENCODE && harnessID !== CLAUDE) return undefined
  return {
    harnessId: harnessID,
    kind: harnessID === OPENCODE ? 'opencode' : 'claude',
    label: harnessID === OPENCODE ? 'OpenCode' : 'Claude Code',
    online,
    capabilities: { projects: { list: true, delete: harnessID === OPENCODE } },
  }
}

const messages: ClaraThreadMessage[] = [{ id: 'u1', type: 'user', time: { created: 1 }, text: 'x' }]

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-project-delete-'))
  db = openDatabase(join(dir, 'clara.db'))
  for (const harnessID of [OPENCODE, CLAUDE]) {
    db.prepare(
      `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
       VALUES (?, 'x', 1, 1)`
    ).run(harnessID)
  }
  spaces = new SpaceStore(db)
  metadata = new HarnessMetadataStore(db, spaces)
  cases = new CaseStore(db)
  calls = []
  online = true
  const manager = {
    spaces,
    metadata,
    list: () => [connection(OPENCODE), connection(CLAUDE)],
    connection,
    subscribe: () => () => undefined,
    requestFor: async (
      harnessID: string,
      input: { path: string; method?: string; search?: string }
    ) => {
      if (/^\/threads\/[^/]+\/messages$/.test(input.path)) {
        return json({ data: messages, cursor: { previous: null, next: null } })
      }
      if (input.path === '/locations') {
        const directory = new URLSearchParams(input.search ?? '').get('directory') ?? ''
        if (directory === '/missing') {
          return json({ error: { code: 'not_found', message: 'No such directory' } }, 404)
        }
        return json({
          directory,
          harnessProject: { id: `hp:${directory}`, directory, canonical: directory },
        })
      }
      if (input.path === '/projects') return json([])
      calls.push(`${input.method} ${harnessID} ${input.path}`)
      return json({ affected: 1 })
    },
  } as unknown as HarnessManager
  const settings = new SettingsStore(db)
  settings.setHistoryEnabled(true)
  history = new HistoryService({
    db,
    harness: manager,
    settings,
    events: { subscribe: () => () => undefined },
    dataDir: dir,
    canAccess: () => true,
    log: () => undefined,
  })
  history.start()
  const deps: ApiDependencies = {
    harness: manager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1,
    canAccess: () => true,
    sessionCount: () => 0,
    history: () => history,
    threadStars: () => new ThreadStarsStore(db),
    log: () => undefined,
  }
  api = createApiApp(deps, { token: 'secret' })
  spaceID = spaces.create({ name: 'Demo' }).id
})

afterEach(async () => {
  await history.stop()
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

function addLocation(harnessID: string, directory: string, record: string, space = spaceID) {
  const location = spaces.addProject(space, {
    harnessID,
    directory,
    canonical: directory,
    deviceHarnessIDs: [OPENCODE, CLAUDE],
  })
  spaces.linkHarnessProject({
    harnessID,
    harnessProjectID: record,
    spaceID: space,
    projectID: location.projectID,
    locationID: location.id,
  })
  return location
}

async function addThread(
  location: { harnessID: string; projectID: string; id: string },
  threadID: string,
  record: string
): Promise<string> {
  const publicID = metadata.ensureThread(
    location.harnessID,
    threadID,
    spaceID,
    location.projectID,
    location.id,
    { harnessProjectID: record }
  )
  await history.captureThread(publicID)
  await history.flush()
  expect(existsSync(logPath(publicID))).toBe(true)
  return publicID
}

function logPath(publicID: string): string {
  return join(dir, 'history', 'threads', publicID)
}

function send(path: string, method: string, body?: unknown): Promise<Response> {
  return api.fetch(
    new Request(`http://clara.local${path}`, {
      method,
      headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  )
}

async function remove(projectID: string, mode?: string): Promise<ClaraProjectDeleteResult> {
  const query = mode ? `?mode=${mode}` : ''
  const response = await send(`/v1/spaces/${spaceID}/projects/${projectID}${query}`, 'DELETE')
  expect(response.status).toBe(200)
  return (await response.json()) as ClaraProjectDeleteResult
}

describe('DELETE project', () => {
  it('erases retained history and thread records while preserving Cases and logs', async () => {
    const open = addLocation(OPENCODE, '/repo', 'hp-open')
    const claude = addLocation(CLAUDE, '/repo', 'hp-claude')
    expect(claude.projectID).toBe(open.projectID)
    const other = addLocation(OPENCODE, '/other', 'hp-other')
    const openThread = await addThread(open, 't-open', 'hp-open')
    const claudeThread = await addThread(claude, 't-claude', 'hp-claude')
    const otherThread = await addThread(other, 't-other', 'hp-other')
    const linked = cases.create({
      spaceID,
      name: 'Project case',
      description: '',
      createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
      threads: [
        { harnessID: CLAUDE, threadID: 't-claude' },
        { harnessID: OPENCODE, threadID: 't-other' },
      ],
    })
    cases.createLog({
      caseID: linked.id,
      category: 'Note',
      body: 'Keep across project delete',
      createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
    })

    const result = await remove(open.projectID, 'propagate')

    expect(result.history).toEqual({ cleared: 2, failed: 0 })
    expect(result.harnesses).toEqual([
      expect.objectContaining({ harnessID: OPENCODE, ok: true }),
      expect.objectContaining({ harnessID: CLAUDE, ok: false, code: 'unsupported' }),
    ])
    expect(calls).toEqual([`DELETE ${OPENCODE} /projects/hp-open`])
    for (const id of [openThread, claudeThread]) {
      expect(existsSync(logPath(id))).toBe(false)
      expect(history.threadKnown(id)).toBe(false)
      expect(metadata.threadForPublicId(id)).toBeUndefined()
    }
    expect(cases.get(linked.id)).toBeDefined()
    expect(cases.listThreadLinks(linked.id).map((link) => link.threadID)).toEqual(['t-other'])
    expect(cases.listLogs(linked.id).map((log) => log.body)).toEqual(['Keep across project delete'])
    expect(existsSync(logPath(otherThread))).toBe(true)
    expect(spaces.projectState(open.projectID)).toBeUndefined()
    expect(spaces.space(spaceID)?.defaultProjectID).toBe(other.projectID)
  })

  it('clears Clara data and reports the harness when it is offline', async () => {
    const open = addLocation(OPENCODE, '/repo', 'hp-open')
    const thread = await addThread(open, 't-open', 'hp-open')
    online = false

    const stars = new ThreadStarsStore(db)
    stars.add(thread, 'u1')

    const result = await remove(open.projectID, 'propagate')

    expect(stars.list(thread).messageIDs).toEqual([])
    expect(result.harnesses).toEqual([expect.objectContaining({ ok: false, code: 'offline' })])
    expect(existsSync(logPath(thread))).toBe(false)
    expect(calls).toEqual([])
  })

  it('deletes only its own threads from a catch-all harness record', async () => {
    const notes = addLocation(OPENCODE, '/notes', 'global')
    await addThread(notes, 't-notes', 'global')
    const outside = metadata.ensureThread(OPENCODE, 't-outside', spaceID, undefined, undefined, {
      harnessProjectID: 'global',
    })

    await remove(notes.projectID, 'propagate')

    expect(calls).toEqual([`DELETE ${OPENCODE} /threads/t-notes`])
    expect(metadata.threadForPublicId(outside)).toBeDefined()
  })

  it('leaves threads and history of a harness record shared with another Space', async () => {
    const open = addLocation(OPENCODE, '/repo', 'hp-open')
    addLocation(OPENCODE, '/repo', 'hp-open', spaces.create({ name: 'Second' }).id)
    const thread = await addThread(open, 't-open', 'hp-open')

    const result = await remove(open.projectID, 'propagate')

    expect(result).toMatchObject({ harnesses: [], history: { cleared: 0, failed: 0 } })
    expect(calls).toEqual([])
    expect(existsSync(logPath(thread))).toBe(true)
    expect(metadata.threadForPublicId(thread)).toBeDefined()
  })

  it('only unlinks by default', async () => {
    const open = addLocation(OPENCODE, '/repo', 'hp-open')
    const thread = await addThread(open, 't-open', 'hp-open')

    await remove(open.projectID)

    expect(calls).toEqual([])
    expect(existsSync(logPath(thread))).toBe(true)
    expect(metadata.threadForPublicId(thread)).toBeDefined()
    expect(metadata.threadInfoForPublicId(thread)?.projectID).toBeUndefined()
    expect(spaces.projectState(open.projectID)).toBeUndefined()
  })

  it('rejects a project addressed through another Space', async () => {
    const open = addLocation(OPENCODE, '/repo', 'hp-open')
    const second = spaces.create({ name: 'Second' }).id
    const base = `/v1/spaces/${second}/projects/${open.projectID}`

    expect((await send(`${base}?mode=propagate`, 'DELETE')).status).toBe(404)
    expect((await send(`${base}/locations/${open.id}`, 'DELETE')).status).toBe(404)
    expect((await send(`${base}/locations/${open.id}`, 'PATCH', { label: 'x' })).status).toBe(404)
    expect(spaces.location(open.id)).toBeDefined()
  })
})

describe('PATCH location directory', () => {
  const patch = (location: { projectID: string; id: string }, body: unknown) =>
    send(
      `/v1/spaces/${spaceID}/projects/${location.projectID}/locations/${location.id}`,
      'PATCH',
      body
    )

  it('relinks the location to the new directory', async () => {
    const open = addLocation(OPENCODE, '/repo', 'hp-open')

    const response = await patch(open, { directory: '/moved', label: ' Main ' })

    expect(response.status).toBe(200)
    expect(spaces.location(open.id)).toMatchObject({
      directory: '/moved',
      canonical: '/moved',
      label: 'Main',
    })
    expect(spaces.harnessProjectIds(OPENCODE, open.projectID)).toEqual(['hp:/moved'])
    expect(spaces.projectState(open.projectID)?.canonical).toBe('/moved')
  })

  it('changes nothing when the directory is missing, taken, or unreachable', async () => {
    const open = addLocation(OPENCODE, '/repo', 'hp-open')
    addLocation(OPENCODE, '/other', 'hp-other')
    const before = spaces.location(open.id)

    expect((await patch(open, { directory: '/missing', label: 'x' })).status).toBe(404)
    expect((await patch(open, { directory: '/other', label: 'x' })).status).toBe(409)
    online = false
    expect((await patch(open, { directory: '/moved', label: 'x' })).status).toBe(409)

    expect(spaces.location(open.id)).toEqual(before)
    expect(spaces.harnessProjectIds(OPENCODE, open.projectID)).toEqual(['hp-open'])
  })
})

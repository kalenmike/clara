import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { HarnessMetadataStore } from '../src/harness/metadata.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

let dir: string
let db: ClaraDatabase
let metadata: HarnessMetadataStore

function thread(id = 's1'): ClaraThread {
  return {
    id,
    harnessProjectID: 'harness-project',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/repo/demo' },
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-harness-metadata-'))
  db = openDatabase(join(dir, 'clara.db'))
  const insertIdentity = db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, ?)`
  )
  insertIdentity.run('harness-a', 'opencode', 1, 1)
  insertIdentity.run('harness-b', 'opencode', 1, 1)
  const projects = new SpaceStore(db)
  metadata = new HarnessMetadataStore(db, projects)
})

afterEach(() => {
  vi.useRealTimers()
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

describe('harness thread metadata', () => {
  it('stamps the owning harness on an overlaid thread', () => {
    const overlaid = metadata.overlayThread('harness-a', thread())
    expect(overlaid.harnessID).toBe('harness-a')
  })

  it('resolves the recorded harness for a thread', () => {
    metadata.ensureThread('harness-b', 's-b')
    expect(metadata.harnessIdForThread('s-b')).toBe('harness-b')
    expect(metadata.harnessIdForThread('missing')).toBeUndefined()
  })

  it('advances the viewed watermark and ignores a stale report', () => {
    metadata.ensureThread('harness-a', 's1')

    metadata.setViewed('harness-a', 's1', 100)
    expect(metadata.thread('harness-a', 's1').viewedAt).toBe(100)

    metadata.setViewed('harness-a', 's1', 50)
    expect(metadata.thread('harness-a', 's1').viewedAt).toBe(100)

    metadata.setViewed('harness-a', 's1', 150)
    expect(metadata.thread('harness-a', 's1').viewedAt).toBe(150)
  })

  it('overlays the newer viewed watermark from either side', () => {
    metadata.setViewed('harness-a', 's1', 20)
    const hubAhead = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 30, idle: 30, viewed: 10 },
    })
    expect(hubAhead.time).toMatchObject({ created: 1, updated: 30, idle: 30, viewed: 20 })

    const harnessAhead = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 40, idle: 40, viewed: 40 },
    })
    expect(harnessAhead.time.viewed).toBe(40)
  })

  it('supplies the hub idle time when the harness reports none', () => {
    metadata.setIdle('harness-a', 's1', 100)
    metadata.setIdle('harness-a', 's1', 50)
    const finished = metadata.overlayThread('harness-a', thread())
    expect(finished.time.idle).toBe(100)
    expect(finished.time.viewed).toBeUndefined()

    metadata.setViewed('harness-a', 's1', 100)
    expect(metadata.overlayThread('harness-a', thread()).time).toMatchObject({
      idle: 100,
      viewed: 100,
    })
  })

  it('prefers the idle time the harness reports', () => {
    metadata.setIdle('harness-a', 's1', 100)
    const overlaid = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 30, idle: 30 },
    })
    expect(overlaid.time.idle).toBe(30)
  })

  it('keeps the archived and viewed overlays together', () => {
    metadata.setArchived('harness-a', 's1', true)
    metadata.setViewed('harness-a', 's1', 50)

    const overlaid = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 60, idle: 60 },
    })
    expect(overlaid.time.viewed).toBe(50)
    expect(typeof overlaid.time.archived).toBe('number')
  })

  it('keeps a manual unread marker until the thread is viewed', () => {
    metadata.setUnread('harness-a', 's1', true)
    const unread = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 20, idle: 20, viewed: 20 },
    })
    expect(typeof unread.time.unread).toBe('number')

    metadata.setViewed('harness-a', 's1', 20)
    expect(metadata.thread('harness-a', 's1').unreadAt).toBeUndefined()
    const read = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 20, idle: 20, viewed: 20 },
    })
    expect(read.time.unread).toBeUndefined()
  })

  it('clears an unread marker explicitly', () => {
    metadata.setUnread('harness-a', 's1', true)
    metadata.setUnread('harness-a', 's1', false)
    expect(metadata.thread('harness-a', 's1').unreadAt).toBeUndefined()
  })

  it('overlays one thread into each space that links its harness project', () => {
    const spaces = new SpaceStore(db)
    const first = spaces.create({ name: 'First' })
    const second = spaces.create({ name: 'Second' })
    const firstLocation = spaces.addProject(first.id, {
      harnessID: 'harness-a',
      directory: '/repo/demo',
    })
    const secondLocation = spaces.addProject(second.id, {
      harnessID: 'harness-a',
      directory: '/repo/demo',
    })
    for (const [space, location] of [
      [first, firstLocation],
      [second, secondLocation],
    ] as const) {
      spaces.linkHarnessProject({
        harnessID: 'harness-a',
        harnessProjectID: 'harness-project',
        spaceID: space.id,
        projectID: location.projectID,
        locationID: location.id,
      })
    }

    const inFirst = metadata.overlayThread('harness-a', thread(), { spaceID: first.id })
    expect(inFirst).toMatchObject({ spaceID: first.id, projectID: firstLocation.projectID })

    const inSecond = metadata.overlayThread('harness-a', thread(), { spaceID: second.id })
    expect(inSecond).toMatchObject({ spaceID: second.id, projectID: secondLocation.projectID })

    // The stored home keeps the first space instead of following the overlay.
    expect(spaces.threadLocation('harness-a', 's1')?.projectID).toBe(firstLocation.projectID)
  })

  it('persists and overlays the lightweight mailbox summary', () => {
    metadata.ensureThread('harness-a', 's1')
    metadata.setSignals('harness-a', 's1', {
      last: 'assistant',
      awaitingInput: true,
      lastError: false,
      planReply: true,
    })
    expect(metadata.signals('harness-a', 's1')).toEqual({
      last: 'assistant',
      awaitingInput: true,
      lastError: false,
      planReply: true,
    })
    const overlaid = metadata.overlayThread('harness-a', thread())
    expect(overlaid.signals).toEqual({
      last: 'assistant',
      awaitingInput: true,
      lastError: false,
      planReply: true,
    })
    expect(metadata.threadInfoForPublicId(overlaid.publicID!)).toMatchObject({
      signals: {
        last: 'assistant',
        awaitingInput: true,
        lastError: false,
        planReply: true,
      },
    })
    metadata.setSignals('harness-a', 's1', {
      last: 'user',
      awaitingInput: false,
      lastError: false,
      planReply: false,
    })
    expect(metadata.signals('harness-a', 's1')?.last).toBe('user')
  })

  it('persists the latest adapter title without clobbering a user override', () => {
    const spaces = new SpaceStore(db)
    const store = new HarnessMetadataStore(db, spaces)
    const first = store.overlayThread('harness-a', {
      ...thread(),
      title: 'Adapter title',
    })
    const publicID = (first as { publicID?: string }).publicID
    expect(publicID).toBeTruthy()
    expect(store.threadInfoForPublicId(publicID!)).toMatchObject({
      title: 'Adapter title',
      adapterTitle: 'Adapter title',
    })

    store.setTitle('harness-a', 's1', 'User title')
    const second = store.overlayThread('harness-a', {
      ...thread(),
      title: 'New adapter title',
    })
    expect(second.title).toBe('User title')
    expect(store.threadInfoForPublicId(publicID!)).toMatchObject({
      title: 'User title',
      titleOverride: 'User title',
      adapterTitle: 'New adapter title',
    })

    store.setTitle('harness-a', 's1', undefined)
    const third = store.overlayThread('harness-a', {
      ...thread(),
      title: 'Latest adapter title',
    })
    expect(third.title).toBe('Latest adapter title')
    expect(store.threadInfoForPublicId(publicID!)).toMatchObject({
      title: 'Latest adapter title',
      adapterTitle: 'Latest adapter title',
    })
  })

  it('stamps attention time only on real snooze returns', () => {
    vi.useFakeTimers({ now: 1_000 })
    metadata.setSnoozed('harness-a', 'never', false)
    expect(metadata.thread('harness-a', 'never').inboxAt).toBeUndefined()

    metadata.setSnoozed('harness-a', 's1', true)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBeUndefined()

    vi.setSystemTime(2_000)
    metadata.setSnoozed('harness-a', 's1', false)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(2_000)

    vi.setSystemTime(3_000)
    metadata.setSnoozed('harness-a', 's1', false)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(2_000)

    metadata.setSnoozed('harness-a', 's1', true)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(2_000)

    vi.setSystemTime(4_000)
    metadata.setSnoozed('harness-a', 's1', false)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(4_000)
  })

  it('stamps attention time only on real archive reopens', () => {
    vi.useFakeTimers({ now: 1_000 })
    metadata.setArchived('harness-a', 'never', false)
    expect(metadata.thread('harness-a', 'never').inboxAt).toBeUndefined()

    metadata.setArchived('harness-a', 's1', true)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBeUndefined()

    vi.setSystemTime(2_000)
    metadata.setArchived('harness-a', 's1', false)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(2_000)

    vi.setSystemTime(3_000)
    metadata.setArchived('harness-a', 's1', false)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(2_000)

    metadata.setArchived('harness-a', 's1', true)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(2_000)

    vi.setSystemTime(4_000)
    metadata.setArchived('harness-a', 's1', false)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(4_000)
  })

  it('falls back to the thread updated time for pre-migration rows', () => {
    const publicID = metadata.ensureThread('harness-a', 's1', undefined, undefined, undefined, {
      createdAt: 1,
      updatedAt: 200,
    })
    db.prepare('UPDATE clara_threads SET inbox_at = NULL WHERE id = ?').run(publicID)

    const overlaid = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 200 },
    })
    expect(overlaid.time).toMatchObject({ updated: 200, inboxed: 200 })
    expect(metadata.thread('harness-a', 's1').inboxAt).toBeUndefined()
  })

  it('advances attention time monotonically with newer thread activity', () => {
    vi.useFakeTimers({ now: 5_000 })
    const first = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 200 },
    })
    expect(first.time).toMatchObject({ updated: 200, inboxed: 200 })
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(200)

    metadata.setSnoozed('harness-a', 's1', true)
    metadata.setSnoozed('harness-a', 's1', false)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(5_000)

    const stale = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 300 },
    })
    expect(stale.time).toMatchObject({ updated: 300, inboxed: 5_000 })
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(5_000)

    const newer = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 6_000 },
    })
    expect(newer.time).toMatchObject({ updated: 6_000, inboxed: 6_000 })
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(6_000)

    const repeated = metadata.overlayThread('harness-a', {
      ...thread(),
      time: { created: 1, updated: 6_000 },
    })
    expect(repeated.time.inboxed).toBe(6_000)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(6_000)

    metadata.setViewed('harness-a', 's1', 6_000)
    expect(metadata.thread('harness-a', 's1').inboxAt).toBe(6_000)
  })

  it('claims a re-keyed harness project on the thread home', () => {
    const spaces = new SpaceStore(db)
    const space = spaces.create({ name: 'Demo' })
    const location = spaces.addProject(space.id, {
      harnessID: 'harness-a',
      directory: '/repo/demo',
    })
    spaces.linkHarnessProject({
      harnessID: 'harness-a',
      harnessProjectID: 'harness-project',
      spaceID: space.id,
      projectID: location.projectID,
      locationID: location.id,
    })
    // The first overlay records the Clara home for this thread.
    metadata.overlayThread('harness-a', thread())

    const rekeyed = metadata.overlayThread('harness-a', {
      ...thread(),
      harnessProjectID: 'harness-project-2',
      location: { directory: '/repo/demo-worktree' },
    })

    expect(rekeyed).toMatchObject({ spaceID: space.id, projectID: location.projectID })
    expect(spaces.linkForHarnessProject('harness-a', 'harness-project-2')).toMatchObject({
      project_id: location.projectID,
      location_id: location.id,
    })
  })
})

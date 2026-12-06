import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CaseStore, caseIDFor } from '../src/cases/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

let dir: string
let db: ClaraDatabase
let store: CaseStore

function addHarness(harnessID: string): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', ?, ?)
     ON CONFLICT(harness_id) DO NOTHING`
  ).run(harnessID, now, now)
}

function addSpace(spaceID: string): void {
  db.prepare('INSERT INTO clara_spaces (id, created_at, updated_at) VALUES (?, 1, 1)').run(spaceID)
}

function addProject(projectID: string, spaceID: string): void {
  db.prepare(
    `INSERT INTO clara_projects (id, space_id, canonical, created_at, updated_at)
     VALUES (?, ?, ?, 1, 1)`
  ).run(projectID, spaceID, `/repo/${projectID}`)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-cases-'))
  db = openDatabase(join(dir, 'clara.db'))
  store = new CaseStore(db)
  addHarness('harness-a')
  addHarness('harness-b')
  addSpace('space-1')
  addSpace('space-2')
  addProject('project-1', 'space-1')
})

afterEach(() => {
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
})

describe('case schema', () => {
  it('creates the case tables and lookup indexes', () => {
    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master
          WHERE type = 'table' AND name LIKE 'clara_case%'
          ORDER BY name`
      )
      .all() as Array<{ name: string }>
    expect(tables.map((row) => row.name)).toEqual([
      'clara_case_revisions',
      'clara_case_steps',
      'clara_case_threads',
      'clara_cases',
    ])

    const indexes = db
      .prepare(
        `SELECT name FROM sqlite_master
          WHERE type = 'index' AND name LIKE 'clara_case%'
          ORDER BY name`
      )
      .all() as Array<{ name: string }>
    expect(indexes.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'clara_cases_space_status_updated',
        'clara_cases_status_updated',
        'clara_cases_updated',
        'clara_case_threads_thread',
        'clara_case_revisions_case',
      ])
    )
  })
})

describe('CaseStore', () => {
  it('derives a stable Case ID from the harness and root thread', () => {
    const first = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
      title: 'First',
    })
    expect(first.created).toBe(true)
    expect(first.case.id).toBe(caseIDFor('harness-a', 'thread-1'))

    const second = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
      title: 'Changed',
    })
    expect(second.created).toBe(false)
    expect(second.case.id).toBe(first.case.id)
    expect(second.case.title).toBe('First')

    expect(caseIDFor('harness-b', 'thread-1')).not.toBe(first.case.id)
    expect(store.list()).toHaveLength(1)
  })

  it('updates identity without clobbering notes or summaries', () => {
    const { case: created } = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })
    store.updateNotes(created.id, 'Owner notes')
    store.updateSummary(created.id, { summary: 'Current summary' })

    const updated = store.updateIdentity(created.id, {
      title: 'A real title',
      spaceID: 'space-1',
      projectID: 'project-1',
      request: 'Ship the feature',
    })
    expect(updated).toMatchObject({
      title: 'A real title',
      spaceID: 'space-1',
      projectID: 'project-1',
      request: 'Ship the feature',
      notes: 'Owner notes',
      summary: 'Current summary',
    })

    const again = store.updateIdentity(created.id, { title: 'A real title' })
    expect(again?.updatedAt).toBe(updated?.updatedAt)
  })

  it('lists by space, status, and limit in updated order', () => {
    const created = [
      store.ensureForThread({
        harnessID: 'harness-a',
        threadID: 'a',
        spaceID: 'space-1',
        status: 'active',
      }).case,
      store.ensureForThread({
        harnessID: 'harness-a',
        threadID: 'b',
        spaceID: 'space-1',
        status: 'draft',
      }).case,
      store.ensureForThread({
        harnessID: 'harness-a',
        threadID: 'c',
        spaceID: 'space-2',
        status: 'active',
      }).case,
      store.ensureForThread({
        harnessID: 'harness-a',
        threadID: 'd',
        spaceID: 'space-1',
        status: 'active',
      }).case,
    ]
    const updated = new Map([
      [created[0]!.id, 100],
      [created[1]!.id, 300],
      [created[2]!.id, 200],
      [created[3]!.id, 400],
    ])
    for (const [id, at] of updated) {
      db.prepare('UPDATE clara_cases SET updated_at = ? WHERE id = ?').run(at, id)
    }

    expect(store.list({ spaceID: 'space-1' }).map((item) => item.threadID)).toEqual(['d', 'b', 'a'])
    expect(
      store.list({ spaceID: 'space-1', status: 'active' }).map((item) => item.threadID)
    ).toEqual(['d', 'a'])
    expect(store.list({ spaceID: 'space-1', status: 'active', limit: 1 })[0]?.threadID).toBe('d')
    expect(store.list({ status: 'active' }).map((item) => item.threadID)).toEqual(['d', 'c', 'a'])
  })

  it('moves through lifecycle states and stamps or clears the close time', () => {
    const { case: created } = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
      status: 'draft',
    })

    const active = store.updateLifecycle(created.id, { status: 'active', stage: 'tracking' })
    expect(active).toMatchObject({ status: 'active', stage: 'tracking' })
    expect(active?.closedAt).toBeUndefined()

    const closed = store.updateLifecycle(created.id, { status: 'closed', stage: 'closed' })
    expect(closed?.status).toBe('closed')
    expect(closed?.closedAt).toBeTypeOf('number')

    const reopened = store.updateLifecycle(created.id, { status: 'active', stage: 'tracking' })
    expect(reopened?.status).toBe('active')
    expect(reopened?.closedAt).toBeUndefined()
  })

  it('stores summary, summary error, completion, and plan snapshots', () => {
    const { case: created } = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })

    const withError = store.updateSummary(created.id, { summaryError: 'invalid json' })
    expect(withError?.summaryError).toBe('invalid json')

    const fixed = store.updateSummary(created.id, {
      summary: 'A valid summary',
      summaryError: null,
      intentSummary: 'What the user wants',
      outcomeSummary: 'What shipped',
    })
    expect(fixed).toMatchObject({
      summary: 'A valid summary',
      intentSummary: 'What the user wants',
      outcomeSummary: 'What shipped',
    })
    expect(fixed?.summaryError).toBeUndefined()

    const plan = [
      { content: 'Ship it', status: 'completed' as const },
      { content: 'Write docs', status: 'in_progress' as const },
      { content: 'Dropped', status: 'cancelled' as const },
    ]
    const planned = store.setPlan(created.id, plan, {
      completed: 1,
      total: 2,
      rate: 0.5,
    })
    expect(planned?.plan).toEqual(plan)
    expect(planned?.completion).toEqual({ completed: 1, total: 2, rate: 0.5 })
    expect(planned?.planUpdatedAt).toBeTypeOf('number')

    const completed = store.setCompletion(created.id, { completed: 2, total: 2 })
    expect(completed?.completion).toEqual({ completed: 2, total: 2, rate: 1 })

    const cleared = store.setPlan(created.id, null, { completed: 0, total: 0 })
    expect(cleared?.plan).toBeUndefined()
    expect(cleared?.completion).toEqual({ completed: 0, total: 0 })
  })

  it('keeps thread links idempotent and recomputes the subthread count', () => {
    const { case: created } = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })

    store.ensureThread({
      caseID: created.id,
      harnessID: 'harness-a',
      threadID: 'thread-1',
      role: 'root',
      title: 'Primary',
    })
    store.ensureThread({
      caseID: created.id,
      harnessID: 'harness-a',
      threadID: 'sub-1',
      role: 'subthread',
      title: 'Subthread',
      completion: { completed: 1, total: 2 },
      todos: [{ content: 'Subtask', status: 'completed' }],
      archived: true,
      updatedAt: 50,
    })
    store.ensureThread({
      caseID: created.id,
      harnessID: 'harness-a',
      threadID: 'sub-1',
      role: 'subthread',
      completion: { completed: 2, total: 2 },
    })

    const threads = store.listThreads(created.id)
    expect(threads.map((thread) => `${thread.role}:${thread.threadID}`)).toEqual([
      'root:thread-1',
      'subthread:sub-1',
    ])
    const subthread = store.getThread(created.id, 'harness-a', 'sub-1')
    expect(subthread).toMatchObject({
      title: 'Subthread',
      completion: { completed: 2, total: 2, rate: 1 },
      archived: true,
    })
    expect(subthread?.todos).toEqual([{ content: 'Subtask', status: 'completed' }])

    expect(store.refreshThreadCount(created.id)).toBe(1)
    expect(store.get(created.id)?.subthreadCount).toBe(1)
    expect(store.removeThread(created.id, 'harness-a', 'sub-1')).toBe(true)
    expect(store.getThread(created.id, 'harness-a', 'sub-1')).toBeUndefined()
    expect(store.refreshThreadCount(created.id)).toBe(0)
  })

  it('appends revisions and returns them in timeline order', () => {
    const { case: created } = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })

    store.addRevision({
      caseID: created.id,
      kind: 'intent',
      schemaVersion: 1,
      summary: 'Initial intent',
      scope: ['one', 'two'],
      nonGoals: ['three'],
      createdAt: 100,
    })
    store.addRevision({
      caseID: created.id,
      kind: 'current',
      schemaVersion: 1,
      summary: 'Current state',
      completed: ['one'],
      incomplete: ['two'],
      model: 'model-a',
      provider: 'provider-a',
      runID: 'run-1',
      createdAt: 200,
    })

    const revisions = store.listRevisions(created.id)
    expect(revisions.map((revision) => revision.kind)).toEqual(['intent', 'current'])
    expect(revisions[0]).toMatchObject({
      summary: 'Initial intent',
      scope: ['one', 'two'],
      nonGoals: ['three'],
      state: 'applied',
    })
    expect(revisions[1]).toMatchObject({
      summary: 'Current state',
      completed: ['one'],
      incomplete: ['two'],
      model: 'model-a',
      provider: 'provider-a',
      runID: 'run-1',
    })
  })

  it('upserts retryable steps without losing a start time', () => {
    const { case: created } = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })

    store.upsertStep({
      caseID: created.id,
      step: 'summary',
      status: 'running',
      startedAt: 100,
    })
    store.upsertStep({
      caseID: created.id,
      step: 'summary',
      status: 'succeeded',
      finishedAt: 200,
    })
    store.upsertStep({
      caseID: created.id,
      step: 'plan',
      status: 'failed',
      error: 'plan failed',
    })

    expect(store.getStep(created.id, 'summary')).toEqual({
      caseID: created.id,
      step: 'summary',
      status: 'succeeded',
      startedAt: 100,
      finishedAt: 200,
    })
    expect(store.listSteps(created.id).map((step) => `${step.step}:${step.status}`)).toEqual([
      'plan:failed',
      'summary:succeeded',
    ])
  })

  it('deletes linked threads, revisions, and steps with the Case', () => {
    const { case: created } = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })
    store.ensureThread({
      caseID: created.id,
      harnessID: 'harness-a',
      threadID: 'sub-1',
      role: 'subthread',
    })
    store.addRevision({
      caseID: created.id,
      kind: 'current',
      schemaVersion: 1,
      summary: 'Summary',
    })
    store.upsertStep({ caseID: created.id, step: 'summary', status: 'succeeded' })

    expect(store.remove(created.id)).toBe(true)
    expect(store.get(created.id)).toBeUndefined()
    expect(countRows('clara_case_threads')).toBe(0)
    expect(countRows('clara_case_revisions')).toBe(0)
    expect(countRows('clara_case_steps')).toBe(0)
  })

  it('cascades when the owning space or project is deleted', () => {
    const { case: created } = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
      spaceID: 'space-1',
      projectID: 'project-1',
    })

    db.prepare('DELETE FROM clara_spaces WHERE id = ?').run('space-1')
    expect(store.get(created.id)).toBeUndefined()
  })
})

function countRows(table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }
  return row.count
}

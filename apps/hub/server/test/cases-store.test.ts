import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CaseStore, caseIDFor } from '../src/cases/store.ts'
import {
  SCHEMA_VERSION,
  closeDatabase,
  openDatabase,
  type ClaraDatabase,
} from '../src/store/database.ts'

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

  it('creates a draft Case without a harness or thread', () => {
    const draft = store.createDraft({
      title: 'Sketch the draft',
      notes: 'Start with notes.',
      spaceID: 'space-1',
      projectID: 'project-1',
    })

    expect(draft.id).toMatch(/^case_[0-9a-f]{32}$/)
    expect(draft).toMatchObject({
      title: 'Sketch the draft',
      notes: 'Start with notes.',
      spaceID: 'space-1',
      projectID: 'project-1',
      status: 'draft',
      stage: 'created',
      request: '',
      completion: { completed: 0, total: 0 },
      subthreadCount: 0,
    })
    expect(draft.harnessID).toBeUndefined()
    expect(draft.threadID).toBeUndefined()
    expect(draft.createdAt).toBeTypeOf('number')
    expect(draft.updatedAt).toBe(draft.createdAt)
    expect(store.get(draft.id)?.id).toBe(draft.id)
  })

  it('attaches a draft Case to a thread before any auto Case exists', () => {
    const draft = store.createDraft({
      title: 'Manual title',
      notes: 'Keep these notes.',
      spaceID: 'space-1',
      projectID: 'project-1',
    })

    const attached = store.attachThread({
      caseID: draft.id,
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })

    expect(attached).toMatchObject({
      id: draft.id,
      harnessID: 'harness-a',
      threadID: 'thread-1',
      title: 'Manual title',
      notes: 'Keep these notes.',
      spaceID: 'space-1',
      projectID: 'project-1',
    })
    expect(store.getByThread('harness-a', 'thread-1')?.id).toBe(draft.id)
  })

  it('merges an auto-created Case into the draft on attach', () => {
    const auto = store.ensureForThread({
      harnessID: 'harness-a',
      threadID: 'thread-1',
      title: 'Auto title',
    }).case
    store.ensureThread({
      caseID: auto.id,
      harnessID: 'harness-a',
      threadID: 'thread-1',
      role: 'root',
      title: 'Auto root',
    })
    store.ensureThread({
      caseID: auto.id,
      harnessID: 'harness-a',
      threadID: 'sub-1',
      role: 'subthread',
      title: 'Auto subthread',
    })
    store.addRevision({
      caseID: auto.id,
      kind: 'intent',
      schemaVersion: 1,
      summary: 'Auto intent',
    })
    store.upsertStep({ caseID: auto.id, step: 'summary', status: 'succeeded' })

    const draft = store.createDraft({
      title: 'Manual title',
      notes: 'Manual notes',
      spaceID: 'space-1',
      projectID: 'project-1',
    })

    const attached = store.attachThread({
      caseID: draft.id,
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })

    expect(attached).toMatchObject({
      id: draft.id,
      harnessID: 'harness-a',
      threadID: 'thread-1',
      title: 'Manual title',
      notes: 'Manual notes',
    })
    expect(store.get(auto.id)).toBeUndefined()
    expect(store.getByThread('harness-a', 'thread-1')?.id).toBe(draft.id)
    expect(store.listRevisions(draft.id).map((revision) => revision.summary)).toEqual([
      'Auto intent',
    ])
    expect(store.getStep(draft.id, 'summary')?.status).toBe('succeeded')
    expect(store.getThread(draft.id, 'harness-a', 'thread-1')?.role).toBe('root')
    expect(store.getThread(draft.id, 'harness-a', 'sub-1')?.role).toBe('subthread')
    expect(store.get(draft.id)?.subthreadCount).toBe(1)
    expect(countRows('clara_case_revisions')).toBe(1)
    expect(countRows('clara_case_threads')).toBe(2)
  })

  it('attaches the same thread idempotently', () => {
    const draft = store.createDraft({ spaceID: 'space-1', projectID: 'project-1' })
    const first = store.attachThread({
      caseID: draft.id,
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })
    const second = store.attachThread({
      caseID: draft.id,
      harnessID: 'harness-a',
      threadID: 'thread-1',
    })

    expect(second).toEqual(first)
  })

  it('rejects attaching a different thread to a linked Case', () => {
    const draft = store.createDraft({ spaceID: 'space-1', projectID: 'project-1' })
    store.attachThread({ caseID: draft.id, harnessID: 'harness-a', threadID: 'thread-1' })

    expect(() =>
      store.attachThread({ caseID: draft.id, harnessID: 'harness-a', threadID: 'thread-2' })
    ).toThrow(/^case_linked:/)
    expect(store.get(draft.id)?.threadID).toBe('thread-1')
  })

  it('returns undefined when attaching a missing Case', () => {
    expect(
      store.attachThread({ caseID: 'case_missing', harnessID: 'harness-a', threadID: 'thread-1' })
    ).toBeUndefined()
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

describe('Case table migration', () => {
  it('rebuilds clara_cases so harness and thread IDs can be null', () => {
    const path = join(dir, 'legacy.db')
    const legacy = new Database(path)
    legacy.exec(`
      CREATE TABLE harness_identities (
        harness_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
      );

      CREATE TABLE clara_spaces (
        id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE clara_projects (
        id TEXT PRIMARY KEY,
        space_id TEXT NOT NULL,
        canonical TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE clara_cases (
        id TEXT PRIMARY KEY,
        harness_id TEXT NOT NULL REFERENCES harness_identities(harness_id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL,
        space_id TEXT REFERENCES clara_spaces(id) ON DELETE CASCADE,
        project_id TEXT REFERENCES clara_projects(id) ON DELETE CASCADE,
        title TEXT,
        status TEXT NOT NULL DEFAULT 'draft',
        stage TEXT NOT NULL DEFAULT 'created',
        request TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        summary TEXT,
        summary_error TEXT,
        intent_summary TEXT,
        outcome_summary TEXT,
        completion_json TEXT NOT NULL DEFAULT '{"completed":0,"total":0}',
        plan_json TEXT,
        plan_updated_at INTEGER,
        subthread_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        closed_at INTEGER,
        pre_close_status TEXT,
        UNIQUE(harness_id, thread_id)
      );

      CREATE INDEX clara_cases_space_status_updated
        ON clara_cases(space_id, status, updated_at);
      CREATE INDEX clara_cases_status_updated
        ON clara_cases(status, updated_at);
      CREATE INDEX clara_cases_updated
        ON clara_cases(updated_at);

      INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
      VALUES ('harness-a', 'opencode', 1, 1);

      INSERT INTO clara_cases
        (id, harness_id, thread_id, title, status, stage, request, notes,
         completion_json, subthread_count, created_at, updated_at, pre_close_status)
      VALUES
        ('case_legacy', 'harness-a', 'thread-1', 'Legacy', 'draft', 'created', '',
         'Old notes', '{"completed":0,"total":0}', 0, 10, 20, 'draft');

      PRAGMA user_version = 28;
    `)
    legacy.close()

    const migrated = openDatabase(path)
    try {
      expect(migrated.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)

      const columns = migrated.prepare('PRAGMA table_info(clara_cases)').all() as Array<{
        name: string
        notnull: number
      }>
      expect(columns.find((column) => column.name === 'harness_id')?.notnull).toBe(0)
      expect(columns.find((column) => column.name === 'thread_id')?.notnull).toBe(0)
      expect(columns.some((column) => column.name === 'pre_close_status')).toBe(true)

      const preserved = migrated
        .prepare(
          `SELECT id, harness_id, thread_id, notes, pre_close_status
             FROM clara_cases WHERE id = ?`
        )
        .get('case_legacy')
      expect(preserved).toEqual({
        id: 'case_legacy',
        harness_id: 'harness-a',
        thread_id: 'thread-1',
        notes: 'Old notes',
        pre_close_status: 'draft',
      })

      // A manual draft can now store NULL harness and thread IDs.
      migrated
        .prepare(
          `INSERT INTO clara_cases
             (id, status, stage, request, notes, completion_json, subthread_count,
              created_at, updated_at)
           VALUES ('case_draft', 'draft', 'created', '', '', '{"completed":0,"total":0}', 0, 1, 1)`
        )
        .run()
      expect(
        migrated
          .prepare('SELECT harness_id, thread_id FROM clara_cases WHERE id = ?')
          .get('case_draft')
      ).toEqual({ harness_id: null, thread_id: null })

      const indexes = migrated
        .prepare(
          `SELECT name FROM sqlite_master
            WHERE type = 'index' AND name LIKE 'clara_cases_%'
            ORDER BY name`
        )
        .all() as Array<{ name: string }>
      expect(indexes.map((row) => row.name)).toEqual([
        'clara_cases_space_status_updated',
        'clara_cases_status_updated',
        'clara_cases_updated',
      ])
    } finally {
      closeDatabase(migrated)
    }
  })

  it('repairs Cases that copied their intent summary into the current summary', () => {
    const path = join(dir, 'summary-repair.db')
    const previous = openDatabase(path)
    const insert = previous.prepare(
      `INSERT INTO clara_cases
         (id, status, stage, request, notes, summary, intent_summary, plan_json,
          completion_json, subthread_count, created_at, updated_at)
       VALUES (?, ?, 'created', '', '', ?, ?, ?, '{"completed":0,"total":0}', 0, 1, 1)`
    )
    insert.run('case_plan', 'active', 'Intent text', 'Intent text', '[{"content":"step"}]')
    insert.run('case_plain', 'active', 'Intent text', 'Intent text', '[]')
    insert.run('case_draft', 'draft', 'Intent text', 'Intent text', null)
    insert.run('case_current', 'active', 'Intent text', 'Intent text', null)
    previous
      .prepare(
        `INSERT INTO clara_case_revisions
           (id, case_id, kind, schema_version, summary, state, created_at)
         VALUES (?, ?, 'current', 1, ?, 'applied', 1)`
      )
      .run('revision_current', 'case_current', 'Current summary text')
    // Start at the summary-repair migration (index 29) so this targeted repair
    // runs even after later migrations move SCHEMA_VERSION forward.
    previous.exec('PRAGMA user_version = 29')
    closeDatabase(previous)

    const migrated = openDatabase(path)
    try {
      expect(migrated.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION)
      const rows = migrated
        .prepare('SELECT id, summary FROM clara_cases ORDER BY id')
        .all() as Array<{ id: string; summary: string | null }>
      expect(rows).toEqual([
        { id: 'case_current', summary: 'Intent text' },
        { id: 'case_draft', summary: null },
        {
          id: 'case_plain',
          summary: 'The conversation is in progress; no plan has been confirmed yet.',
        },
        { id: 'case_plan', summary: 'Work is underway; a plan is already in place.' },
      ])
    } finally {
      closeDatabase(migrated)
    }
  })
})

function countRows(table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }
  return row.count
}

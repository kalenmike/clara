import { describe, expect, it } from 'vitest'
import {
  claraCaseCreateBodySchema,
  claraCaseDetailSchema,
  claraCaseListQuerySchema,
  claraCaseNotesBodySchema,
  claraCasePlanRefreshBodySchema,
  claraCasePlanRequestBodySchema,
  claraCaseRetryBodySchema,
  claraCasesResponseSchema,
  claraCaseSummarySchema,
} from '../src/index.ts'

const completion = { completed: 2, total: 4, rate: 0.5 }

const summary = {
  id: 'case-1',
  threadID: 't1',
  harnessID: 'h1',
  spaceID: 's1',
  projectID: 'p1',
  title: 'Ship cases',
  status: 'active',
  stage: 'tracking',
  summary: 'Working through contracts.',
  intentSummary: 'Ship Cases.',
  outcomeSummary: 'Done.',
  completion,
  subthreadCount: 1,
  createdAt: 1,
  updatedAt: 2,
}

const thread = {
  harnessID: 'h1',
  threadID: 't2',
  role: 'subthread',
  title: 'Client surface',
  agent: 'build',
  status: 'idle',
  completion: { completed: 1, total: 1, rate: 1 },
  todos: [{ content: 'Add schemas', status: 'completed' }],
  archived: false,
  updatedAt: 3,
}

const revision = {
  id: 'rev-1',
  kind: 'intent',
  schemaVersion: 1,
  summary: 'Add a Cases API.',
  intent: 'Track work.',
  scope: ['contracts'],
  nonGoals: ['hub routes'],
  model: 'deepseek',
  provider: 'opencode',
  runID: 'run-1',
  state: 'applied',
  createdAt: 2,
}

const step = {
  step: 'summary',
  status: 'completed',
  startedAt: 2,
  finishedAt: 3,
}

describe('cases contract', () => {
  it('parses a case summary and list response', () => {
    expect(claraCaseSummarySchema.safeParse(summary).success).toBe(true)
    expect(claraCasesResponseSchema.safeParse({ data: [summary] }).success).toBe(true)
    expect(claraCasesResponseSchema.safeParse({ data: [], extra: 'kept' }).success).toBe(true)
  })

  it('parses a case detail with linked threads, revisions, and steps', () => {
    expect(
      claraCaseDetailSchema.safeParse({
        case: summary,
        request: 'Ship Cases.',
        notes: 'Keep it hub-owned.',
        revisions: [revision],
        threads: [thread],
        steps: [step],
      }).success
    ).toBe(true)
  })

  it('allows completion without a plan rate', () => {
    expect(
      claraCaseDetailSchema.safeParse({
        case: { ...summary, completion: { completed: 0, total: 0 } },
        request: '',
        notes: '',
        revisions: [],
        threads: [],
        steps: [],
      }).success
    ).toBe(true)
  })

  it('parses a draft summary without a harness or thread', () => {
    const { threadID: _threadID, harnessID: _harnessID, ...draft } = summary
    expect(claraCaseSummarySchema.safeParse(draft).success).toBe(true)
    expect(claraCaseSummarySchema.safeParse({ ...draft, threadID: undefined }).success).toBe(true)
  })

  it('requires space and project on a create body', () => {
    expect(
      claraCaseCreateBodySchema.safeParse({
        title: 'Draft case',
        notes: 'Plan it out.',
        spaceID: 's1',
        projectID: 'p1',
      }).success
    ).toBe(true)
    expect(claraCaseCreateBodySchema.safeParse({ spaceID: 's1', projectID: 'p1' }).success).toBe(
      true
    )
    expect(claraCaseCreateBodySchema.safeParse({ projectID: 'p1' }).success).toBe(false)
    expect(claraCaseCreateBodySchema.safeParse({ spaceID: 's1' }).success).toBe(false)
    expect(claraCaseCreateBodySchema.safeParse({ spaceID: '', projectID: 'p1' }).success).toBe(
      false
    )
  })

  it('validates input bodies and list filters', () => {
    expect(
      claraCaseListQuerySchema.safeParse({ space: 's1', status: 'closed', limit: 20 }).success
    ).toBe(true)
    expect(claraCaseListQuerySchema.safeParse({}).success).toBe(true)
    expect(claraCaseNotesBodySchema.safeParse({ notes: 'note' }).success).toBe(true)
    expect(claraCasePlanRefreshBodySchema.safeParse({}).success).toBe(true)
    expect(
      claraCasePlanRequestBodySchema.safeParse({ threadID: 't2', instruction: 'Tighten it' })
        .success
    ).toBe(true)
    expect(claraCaseRetryBodySchema.safeParse({ step: 'summary' }).success).toBe(true)
  })

  it('rejects an unknown status, revision kind, or role', () => {
    expect(claraCaseSummarySchema.safeParse({ ...summary, status: 'open' }).success).toBe(false)
    expect(
      claraCaseDetailSchema.safeParse({
        case: summary,
        request: '',
        notes: '',
        revisions: [{ ...revision, kind: 'other' }],
        threads: [],
        steps: [],
      }).success
    ).toBe(false)
    expect(
      claraCaseDetailSchema.safeParse({
        case: summary,
        request: '',
        notes: '',
        revisions: [],
        threads: [{ ...thread, role: 'owner' }],
        steps: [],
      }).success
    ).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import {
  claraCaseCreateBodySchema,
  claraCaseDetailSchema,
  claraCaseListQuerySchema,
  claraCaseLogCreateBodySchema,
  claraCaseLogUpdateBodySchema,
  claraCaseSummarySchema,
  claraCaseThreadsBodySchema,
  claraCaseUpdateBodySchema,
  claraCasesResponseSchema,
} from '../src/index.ts'

const actor = { kind: 'human' as const, id: 'owner', name: 'Owner' }

const summary = {
  id: 'case-1',
  spaceID: 's1',
  name: 'Research options',
  description: 'Compare approaches.',
  createdBy: actor,
  createdAt: 1,
  updatedAt: 2,
  explicitThreadCount: 1,
  threadCount: 2,
  logCount: 1,
}

const thread = {
  harnessID: 'h1',
  threadID: 't2',
  spaceID: 's1',
  title: 'Client surface',
  agent: 'build',
  archived: false,
  updatedAt: 3,
  explicit: false,
  inheritedFrom: { harnessID: 'h1', threadID: 't1' },
}

const log = {
  id: 'log-1',
  caseID: 'case-1',
  body: 'Shortlisted two options.',
  category: 'Summary',
  createdBy: { kind: 'agent' as const, id: 'agent-1', name: 'Build agent' },
  sourceThread: { harnessID: 'h1', threadID: 't1', title: 'Research' },
  createdAt: 4,
  updatedAt: 4,
}

describe('cases contract', () => {
  it('parses a case summary and list response', () => {
    expect(claraCaseSummarySchema.safeParse(summary).success).toBe(true)
    expect(claraCasesResponseSchema.safeParse({ data: [summary] }).success).toBe(true)
    expect(claraCasesResponseSchema.safeParse({ data: [], extra: 'kept' }).success).toBe(true)
  })

  it('parses a case detail with included threads and logs', () => {
    expect(
      claraCaseDetailSchema.safeParse({ case: summary, threads: [thread], logs: [log] }).success
    ).toBe(true)
  })

  it('allows an archived case with no links or logs', () => {
    expect(
      claraCaseDetailSchema.safeParse({
        case: { ...summary, archivedAt: 5, explicitThreadCount: 0, threadCount: 0, logCount: 0 },
        threads: [],
        logs: [],
      }).success
    ).toBe(true)
  })

  it('requires a Space and name on a create body and permits initial threads', () => {
    expect(
      claraCaseCreateBodySchema.safeParse({
        spaceID: 's1',
        name: 'Draft case',
        threads: [{ harnessID: 'h1', threadID: 't1' }],
      }).success
    ).toBe(true)
    expect(claraCaseCreateBodySchema.safeParse({ spaceID: 's1', name: ' ' }).success).toBe(false)
    expect(claraCaseCreateBodySchema.safeParse({ name: 'Case' }).success).toBe(false)
  })

  it('validates update, link, and log bodies', () => {
    expect(claraCaseUpdateBodySchema.safeParse({ description: 'New' }).success).toBe(true)
    expect(claraCaseUpdateBodySchema.safeParse({}).success).toBe(false)
    expect(
      claraCaseThreadsBodySchema.safeParse({ threads: [{ harnessID: 'h1', threadID: 't1' }] })
        .success
    ).toBe(true)
    expect(claraCaseThreadsBodySchema.safeParse({ threads: [] }).success).toBe(false)
    expect(
      claraCaseLogCreateBodySchema.safeParse({ category: 'Update', body: 'Done' }).success
    ).toBe(true)
    expect(claraCaseLogCreateBodySchema.safeParse({ category: '', body: 'Done' }).success).toBe(
      false
    )
    expect(claraCaseLogUpdateBodySchema.safeParse({}).success).toBe(false)
  })

  it('validates list filters', () => {
    expect(
      claraCaseListQuerySchema.safeParse({ space: 's1', view: 'archived', limit: 20 }).success
    ).toBe(true)
    expect(claraCaseListQuerySchema.safeParse({}).success).toBe(true)
    expect(claraCaseListQuerySchema.safeParse({ view: 'closed' }).success).toBe(false)
  })
})

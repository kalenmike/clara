import { describe, expect, it } from 'vitest'
import type {
  ClaraCaseDetail,
  ClaraCaseLog,
  ClaraCaseSummary,
  ClaraCaseThread,
} from '@clara/api-contract'
import {
  CASE_LOG_CATEGORY_SUGGESTIONS,
  caseActorLabel,
  caseArchiveNotice,
  caseContainsThread,
  caseDeleteNotice,
  caseDetailPath,
  caseEmptyDescription,
  caseEmptyTitle,
  caseLogCategories,
  caseLogSourceLabel,
  caseThreadPath,
  caseThreadRemoveWarning,
  DEFAULT_CASE_VIEW,
  groupCaseThreads,
  linkedThreadCountLabel,
  sortCases,
  threadRefKey,
} from './case-presentation'

const actor = { kind: 'human' as const, id: 'owner', name: 'Owner' }

export function caseSummary(overrides: Partial<ClaraCaseSummary> = {}): ClaraCaseSummary {
  return {
    id: 'case-1',
    spaceID: 'space-1',
    name: 'Case one',
    description: 'Description',
    createdBy: actor,
    createdAt: 1,
    updatedAt: 2,
    explicitThreadCount: 1,
    threadCount: 1,
    logCount: 0,
    ...overrides,
  }
}

export function caseThread(overrides: Partial<ClaraCaseThread> = {}): ClaraCaseThread {
  return {
    harnessID: 'harness-1',
    threadID: 'thread-1',
    spaceID: 'space-1',
    title: 'Primary thread',
    explicit: true,
    ...overrides,
  }
}

export function caseLog(overrides: Partial<ClaraCaseLog> = {}): ClaraCaseLog {
  return {
    id: 'log-1',
    caseID: 'case-1',
    body: 'Body',
    category: 'Update',
    createdBy: actor,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

describe('sortCases', () => {
  it('sorts by updatedAt descending and breaks ties by name', () => {
    const rows = [
      caseSummary({ id: 'old', updatedAt: 10, name: 'Old' }),
      caseSummary({ id: 'new-b', updatedAt: 50, name: 'Beta' }),
      caseSummary({ id: 'new-a', updatedAt: 50, name: 'Alpha' }),
    ]

    expect(sortCases(rows).map((item) => item.id)).toEqual(['new-a', 'new-b', 'old'])
  })
})

describe('case links and thread matching', () => {
  it('builds the Case detail path and linked chat path', () => {
    expect(caseDetailPath('case/1')).toBe('/activity/cases/case%2F1')
    expect(caseThreadPath('space-1', 'thread/1')).toBe('/s/space-1/t/thread%2F1')
    expect(caseThreadPath(undefined, 'thread-1')).toBeNull()
    expect(caseThreadPath('space-1', '   ')).toBeNull()
  })

  it('matches a thread in a Case by harness and thread ID', () => {
    const detail = {
      threads: [
        caseThread({ harnessID: 'h1', threadID: 't1' }),
        caseThread({ harnessID: 'h2', threadID: 't2', explicit: false }),
      ],
    } as Pick<ClaraCaseDetail, 'threads'>

    expect(caseContainsThread(detail, { harnessID: 'h1', threadID: 't1' })).toBe(true)
    expect(caseContainsThread(detail, { harnessID: 'h2', threadID: 't2' })).toBe(true)
    expect(caseContainsThread(detail, { harnessID: 'h1', threadID: 't2' })).toBe(false)
    expect(caseContainsThread(detail, { threadID: 't2' })).toBe(true)
  })

  it('keeps explicit links as roots and nests inherited descendants under them', () => {
    const root = caseThread({ threadID: 'root', explicit: true })
    const descendant = caseThread({
      threadID: 'child',
      explicit: false,
      inheritedFrom: { harnessID: 'harness-1', threadID: 'root' },
    })
    const grandchild = caseThread({
      threadID: 'grandchild',
      explicit: false,
      inheritedFrom: { harnessID: 'harness-1', threadID: 'root' },
    })
    const other = caseThread({ threadID: 'other', explicit: true })

    const groups = groupCaseThreads([root, descendant, other, grandchild])

    expect(groups.map((group) => group.root.threadID)).toEqual(['root', 'other'])
    expect(groups[0]?.descendants.map((item) => item.threadID)).toEqual(['child', 'grandchild'])
    expect(groups[1]?.descendants).toEqual([])
    expect(threadRefKey(root)).toBe('harness-1\u0000root')
  })

  it('does not drop an inherited row that names no matching explicit ancestor', () => {
    const orphan = caseThread({
      threadID: 'orphan',
      explicit: false,
      inheritedFrom: { harnessID: 'harness-1', threadID: 'missing' },
    })

    const groups = groupCaseThreads([orphan])

    expect(groups).toHaveLength(1)
    expect(groups[0]?.root.threadID).toBe('orphan')
    expect(groups[0]?.root.explicit).toBe(false)
  })
})

describe('log categories and authors', () => {
  it('suggests the standard categories plus distinct categories already present', () => {
    const categories = caseLogCategories([
      caseLog({ category: 'Research' }),
      caseLog({ category: 'update' }),
      caseLog({ category: 'Summary' }),
      caseLog({ category: 'Decision log' }),
    ])

    expect(categories.slice(0, CASE_LOG_CATEGORY_SUGGESTIONS.length)).toEqual([
      'Summary',
      'Update',
      'Decision',
      'Open question',
      'Next step',
    ])
    expect(categories).toContain('Research')
    expect(categories).toContain('Decision log')
    expect(categories.filter((category) => category.toLowerCase() === 'update')).toHaveLength(1)
  })

  it('labels human and agent authors distinctly', () => {
    expect(caseActorLabel({ kind: 'human', id: 'u1', name: 'Owner' })).toBe('Human · Owner')
    expect(caseActorLabel({ kind: 'agent', id: 'a1', name: 'Build' })).toBe('Agent · Build')
    expect(caseActorLabel({ kind: 'agent', id: 'a1', name: ' ' })).toBe('Agent')
  })

  it('names the source thread for agent log links', () => {
    expect(
      caseLogSourceLabel(
        caseLog({
          sourceThread: { harnessID: 'h1', threadID: 't1', title: 'Research' },
        })
      )
    ).toBe('Research')
    expect(caseLogSourceLabel(caseLog({ sourceThread: { harnessID: 'h1', threadID: 't1' } }))).toBe(
      't1'
    )
    expect(caseLogSourceLabel(caseLog())).toBeUndefined()
  })
})

describe('case notices and empty copy', () => {
  it('opens on the open view and counts linked threads', () => {
    expect(DEFAULT_CASE_VIEW).toBe('open')
    expect(linkedThreadCountLabel(0)).toBe('0 linked threads')
    expect(linkedThreadCountLabel(1)).toBe('1 linked thread')
    expect(linkedThreadCountLabel(3)).toBe('3 linked threads')
  })

  it('describes empty views without promising auto-created Cases', () => {
    expect(caseEmptyTitle(true)).toBe('No Cases yet')
    expect(caseEmptyTitle(true, 'archived')).toBe('No archived Cases')
    expect(caseEmptyTitle(false)).toBe('No Space selected')
    expect(caseEmptyDescription(true)).toContain('Create a Case')
    expect(caseEmptyDescription(true)).not.toMatch(/automatically|started from a thread/i)
    expect(caseEmptyDescription(true, 'archived')).toContain('Restore')
    expect(caseEmptyDescription(false)).toContain('Space')
  })

  it('states that deleting or archiving never modifies linked threads', () => {
    const deleteCopy = caseDeleteNotice('Migration')
    expect(deleteCopy).toContain('"Migration"')
    expect(deleteCopy).toContain('Linked threads are never modified or deleted')

    const archiveCopy = caseArchiveNotice('Migration')
    expect(archiveCopy).toContain('read-only')
    expect(archiveCopy).toContain('Linked threads are never modified')

    const removeCopy = caseThreadRemoveWarning('Parent thread')
    expect(removeCopy).toContain('"Parent thread"')
    expect(removeCopy).toContain('Descendants included only through it will no longer appear')
  })
})

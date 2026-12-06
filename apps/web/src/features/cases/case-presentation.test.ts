import { describe, expect, it } from 'vitest'
import type {
  ClaraCaseDetail,
  ClaraCaseRevision,
  ClaraCaseSummary,
  ClaraCaseThread,
} from '@clara/api-contract'
import {
  caseActionVisibility,
  caseDeleteWarning,
  caseDetailPath,
  caseEmptyDescription,
  caseStepErrors,
  caseSummarySections,
  caseThreadPath,
  caseStatusFilterLabel,
  caseStatusLabel,
  completionCount,
  completionLabel,
  DEFAULT_CASE_STATUS_FILTER,
  sortCases,
  toggleCaseStatus,
} from './case-presentation'

function summary(overrides: Partial<ClaraCaseSummary> = {}): ClaraCaseSummary {
  return {
    id: 'case-1',
    threadID: 'thread-1',
    harnessID: 'harness-1',
    title: 'Case one',
    status: 'active',
    stage: 'tracking',
    completion: { completed: 1, total: 2, rate: 0.5 },
    subthreadCount: 1,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  }
}

function revision(overrides: Partial<ClaraCaseRevision> = {}): ClaraCaseRevision {
  return {
    id: 'rev-1',
    kind: 'current',
    schemaVersion: 1,
    summary: 'Current summary',
    state: 'applied',
    createdAt: 1,
    ...overrides,
  }
}

function thread(overrides: Partial<ClaraCaseThread> = {}): ClaraCaseThread {
  return {
    harnessID: 'harness-1',
    threadID: 'thread-1',
    role: 'root',
    title: 'Primary thread',
    completion: { completed: 0, total: 0 },
    ...overrides,
  }
}

function detail(overrides: Partial<ClaraCaseDetail> = {}): ClaraCaseDetail {
  return {
    case: summary(),
    request: 'Do the work',
    notes: '',
    revisions: [],
    threads: [thread()],
    steps: [],
    ...overrides,
  }
}

describe('case completion', () => {
  it('renders a missing rate as No plan instead of 0%', () => {
    expect(completionLabel({ completed: 0, total: 0 })).toBe('No plan')
    expect(completionLabel({ completed: 0, total: 0, rate: 0 })).toBe('0%')
    expect(completionLabel({ completed: 1, total: 2, rate: 0.5 })).toBe('50%')
  })

  it('shows the count only when the hub reports plan items', () => {
    expect(completionCount({ completed: 0, total: 0 })).toBe('')
    expect(completionCount({ completed: 2, total: 5, rate: 0.4 })).toBe('2/5')
  })
})

describe('sortCases', () => {
  it('puts active Cases first, then drafts and closed Cases, newest first', () => {
    const rows = [
      summary({ id: 'closed', status: 'closed', updatedAt: 40 }),
      summary({ id: 'draft', status: 'draft', updatedAt: 50 }),
      summary({ id: 'active-old', status: 'active', updatedAt: 10 }),
      summary({ id: 'active-new', status: 'active', updatedAt: 60 }),
    ]

    expect(sortCases(rows).map((item) => item.id)).toEqual([
      'active-new',
      'active-old',
      'draft',
      'closed',
    ])
  })
})

describe('case summary sections', () => {
  it('prefers the Case summary fields and falls back to the newest revision text', () => {
    const value = caseSummarySections(
      detail({
        case: summary({
          summary: 'Current from the Case',
          intentSummary: undefined,
          outcomeSummary: undefined,
        }),
        revisions: [
          revision({ id: 'intent-old', kind: 'intent', intent: 'Old intent', createdAt: 1 }),
          revision({ id: 'intent-new', kind: 'intent', intent: 'New intent', createdAt: 2 }),
          revision({ id: 'current', kind: 'current', summary: 'Current revision', createdAt: 3 }),
          revision({ id: 'outcome', kind: 'outcome', outcome: 'Outcome revision', createdAt: 4 }),
        ],
      })
    )

    expect(value).toEqual({
      intent: 'New intent',
      current: 'Current from the Case',
      outcome: 'Outcome revision',
    })
  })

  it('does not promote an invalid revision into a summary', () => {
    const value = caseSummarySections(
      detail({
        case: summary({
          summary: undefined,
          intentSummary: undefined,
          outcomeSummary: undefined,
        }),
        revisions: [
          revision({
            id: 'applied',
            kind: 'current',
            summary: 'Applied summary',
            state: 'applied',
            createdAt: 1,
          }),
          revision({
            id: 'invalid',
            kind: 'current',
            summary: '{"broken":',
            state: 'invalid',
            error: 'Invalid JSON',
            createdAt: 2,
          }),
        ],
      })
    )

    expect(value.current).toBe('Applied summary')
  })

  it('leaves a summary empty when the only revision is invalid', () => {
    const value = caseSummarySections(
      detail({
        case: summary({ summary: undefined }),
        revisions: [
          revision({
            id: 'invalid',
            kind: 'current',
            summary: '{"broken":',
            state: 'invalid',
            error: 'Invalid JSON',
            createdAt: 2,
          }),
        ],
      })
    )

    expect(value.current).toBeUndefined()
  })
})

describe('case links', () => {
  it('builds the Case detail path and the linked chat path', () => {
    expect(caseDetailPath('case/1')).toBe('/activity/cases/case%2F1')
    expect(caseThreadPath('space-1', 'thread/1')).toBe('/s/space-1/t/thread%2F1')
    expect(caseThreadPath(undefined, 'thread-1')).toBeNull()
  })

  it('has no thread path for an unlinked draft', () => {
    expect(caseThreadPath('space-1', undefined)).toBeNull()
    expect(caseThreadPath('space-1', '   ')).toBeNull()
  })
})

describe('case defaults and empty copy', () => {
  it('opens Cases on every status', () => {
    expect(DEFAULT_CASE_STATUS_FILTER).toEqual([])
  })

  it('points an empty Activity at creating a Case or a Space', () => {
    expect(caseEmptyDescription(true)).toContain('Create a new Case')
    expect(caseEmptyDescription(false)).toContain('Create a Space')
  })
})

describe('case status filter', () => {
  it('labels each status and the filter as a whole', () => {
    expect(caseStatusLabel('active')).toBe('Active')
    expect(caseStatusLabel('draft')).toBe('Draft')
    expect(caseStatusLabel('closed')).toBe('Closed')

    expect(caseStatusFilterLabel([])).toBe('All statuses')
    expect(caseStatusFilterLabel(['active'])).toBe('Active')
    expect(caseStatusFilterLabel(['closed', 'active'])).toBe('Active, Closed')
  })

  it('deselects from all to the complement and collapses a full selection', () => {
    expect(toggleCaseStatus([], 'draft')).toEqual(['active', 'closed'])
    expect(toggleCaseStatus(['active', 'closed'], 'active')).toEqual(['closed'])
    expect(toggleCaseStatus(['active', 'draft'], 'closed')).toEqual([])
    expect(toggleCaseStatus(['active'], 'active')).toEqual([])
  })
})

describe('case action visibility', () => {
  it('keeps plans and lifecycle controls for a linked Case', () => {
    expect(caseActionVisibility(detail())).toEqual({
      plans: true,
      lifecycle: true,
      delete: true,
    })
  })

  it('keeps only delete for an unlinked draft', () => {
    expect(
      caseActionVisibility(detail({ case: summary({ threadID: undefined, harnessID: undefined }) }))
    ).toEqual({
      plans: false,
      lifecycle: false,
      delete: true,
    })
  })
})

describe('case delete warning', () => {
  it('names every linked thread in the confirmation', () => {
    const warning = caseDeleteWarning('My Case', 3)
    expect(warning).toContain('all 3 linked threads')
    expect(warning).toContain('All linked threads are deleted.')
  })

  it('stays readable for one thread and for an unlinked draft', () => {
    expect(caseDeleteWarning('My Case', 1)).toContain('its linked thread')
    expect(caseDeleteWarning('', 0)).toContain('deletes the draft Case')
  })
})

describe('caseStepErrors', () => {
  it('lists only steps the hub marked with an error', () => {
    expect(
      caseStepErrors([
        { step: 'close', error: 'Thread archive failed' },
        { step: 'summary' },
        { step: 'reopen', error: 'Harness offline' },
      ])
    ).toEqual([
      { step: 'close', error: 'Thread archive failed' },
      { step: 'reopen', error: 'Harness offline' },
    ])
  })
})

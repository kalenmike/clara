import { describe, expect, it } from 'vitest'
import type { ClaraCaseDetail, ClaraProject, ClaraProjectLocation } from '@clara/api-contract'
import { caseStartableLocations, caseStartThreadOptions } from './case-start'

function detail(overrides: Partial<ClaraCaseDetail> = {}): ClaraCaseDetail {
  return {
    case: {
      id: 'case-1',
      spaceID: 'space-1',
      projectID: 'project-1',
      title: 'Draft case',
      status: 'draft',
      stage: 'created',
      completion: { completed: 0, total: 0 },
      subthreadCount: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    request: '',
    notes: '',
    revisions: [],
    threads: [],
    steps: [],
    ...overrides,
  }
}

function location(overrides: Partial<ClaraProjectLocation> = {}): ClaraProjectLocation {
  return {
    id: 'location-1',
    projectID: 'project-1',
    harnessID: 'harness-1',
    harnessKind: 'opencode',
    harnessLabel: 'OpenCode',
    online: true,
    directory: '/work/clara',
    harnessProjectIDs: [],
    linked: true,
    ...overrides,
  }
}

function project(locations: ClaraProjectLocation[]): ClaraProject {
  return {
    id: 'project-1',
    spaceID: 'space-1',
    canonical: '/work/clara',
    time: { created: 1, updated: 1 },
    locations,
  }
}

describe('caseStartableLocations', () => {
  it('keeps only linked locations whose harness is online', () => {
    const startable = caseStartableLocations(
      project([
        location({ id: 'online' }),
        location({ id: 'offline', online: false }),
        location({ id: 'unlinked', linked: false }),
      ])
    )

    expect(startable.map((item) => item.id)).toEqual(['online'])
  })

  it('returns nothing without a project', () => {
    expect(caseStartableLocations(undefined)).toEqual([])
  })
})

describe('caseStartThreadOptions', () => {
  it('always forwards the Case ID and notes as unsent draft text', () => {
    expect(caseStartThreadOptions(detail({ notes: 'Remember the follow-up' }))).toEqual({
      caseID: 'case-1',
      draftText: 'Remember the follow-up',
    })
  })

  it('keeps an empty string so an unrelated empty draft is never reused', () => {
    expect(caseStartThreadOptions(detail({ notes: '' }))).toEqual({
      caseID: 'case-1',
      draftText: '',
    })
  })

  it('adds the selected model without dropping the Case link or notes', () => {
    expect(
      caseStartThreadOptions(detail({ notes: 'Draft' }), {
        id: 'model-1',
        providerID: 'provider-1',
      })
    ).toEqual({
      caseID: 'case-1',
      draftText: 'Draft',
      model: { id: 'model-1', providerID: 'provider-1' },
    })
  })
})

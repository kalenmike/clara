import { describe, expect, it } from 'vitest'
import { caseListStatuses } from './use-cases'

describe('caseListStatuses', () => {
  it('fans out the empty (all) filter to one hub query per status', () => {
    expect(caseListStatuses([])).toEqual(['active', 'draft', 'closed'])
  })

  it('keeps a single selected status as one query', () => {
    expect(caseListStatuses(['draft'])).toEqual(['draft'])
    expect(caseListStatuses(['closed'])).toEqual(['closed'])
  })

  it('fans out multiple statuses in canonical order', () => {
    expect(caseListStatuses(['closed', 'active'])).toEqual(['active', 'closed'])
  })

  it('treats a full selection as all statuses', () => {
    expect(caseListStatuses(['active', 'draft', 'closed'])).toEqual(['active', 'draft', 'closed'])
  })
})

import { describe, expect, it } from 'vitest'
import { caseListStatuses } from './use-cases'

describe('caseListStatuses', () => {
  it('fans out the all filter to one hub query per status', () => {
    expect(caseListStatuses('all')).toEqual(['active', 'draft', 'closed'])
  })

  it('keeps a concrete status as one query', () => {
    expect(caseListStatuses('draft')).toEqual(['draft'])
    expect(caseListStatuses('closed')).toEqual(['closed'])
  })
})

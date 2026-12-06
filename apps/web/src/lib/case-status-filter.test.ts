import { describe, expect, it } from 'vitest'
import {
  caseStatusFilterLabel,
  hasCaseStatus,
  isAllCaseStatuses,
  normalizeCaseStatusFilter,
  toggleCaseStatus,
} from './case-status-filter'

describe('normalizeCaseStatusFilter', () => {
  it('keeps known statuses in canonical order', () => {
    expect(normalizeCaseStatusFilter(['closed', 'active'])).toEqual(['active', 'closed'])
  })

  it('drops unknown and repeated statuses', () => {
    expect(normalizeCaseStatusFilter(['draft', 'archived', 'draft', 3, null])).toEqual(['draft'])
  })

  it('collapses an empty array and a full selection to all', () => {
    expect(normalizeCaseStatusFilter([])).toEqual([])
    expect(normalizeCaseStatusFilter(['active', 'draft', 'closed'])).toEqual([])
  })

  it('treats a non-array as all', () => {
    expect(normalizeCaseStatusFilter('draft')).toEqual([])
    expect(normalizeCaseStatusFilter(undefined)).toEqual([])
  })
})

describe('case status helpers', () => {
  it('treats empty and full filters as all', () => {
    expect(isAllCaseStatuses([])).toBe(true)
    expect(isAllCaseStatuses(['active', 'draft', 'closed'])).toBe(true)
    expect(isAllCaseStatuses(['draft'])).toBe(false)
  })

  it('checks every status when the filter is all', () => {
    expect(hasCaseStatus([], 'draft')).toBe(true)
    expect(hasCaseStatus(['active'], 'draft')).toBe(false)
    expect(hasCaseStatus(['active', 'draft'], 'draft')).toBe(true)
  })

  it('toggles to the complement and back to all', () => {
    expect(toggleCaseStatus([], 'active')).toEqual(['draft', 'closed'])
    expect(toggleCaseStatus(['draft', 'closed'], 'draft')).toEqual(['closed'])
    expect(toggleCaseStatus(['draft'], 'active')).toEqual(['active', 'draft'])
    expect(toggleCaseStatus(['active', 'draft'], 'closed')).toEqual([])
  })

  it('labels the filter for the trigger', () => {
    expect(caseStatusFilterLabel([])).toBe('All statuses')
    expect(caseStatusFilterLabel(['active'])).toBe('Active')
    expect(caseStatusFilterLabel(['closed', 'active'])).toBe('Active, Closed')
  })
})

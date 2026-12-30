import { describe, expect, it } from 'vitest'
import { UI_KIT_GROUPS } from './discover'
import { filterEntries } from './filter'

const entries = UI_KIT_GROUPS.flatMap((group) => group.entries)

describe('UI kit filtering', () => {
  it('returns everything for the all filter', () => {
    expect(filterEntries(entries, { kind: 'all' }, '').map((entry) => entry.id)).toEqual(
      entries.map((entry) => entry.id)
    )
  })

  it('filters to a category', () => {
    const ids = filterEntries(entries, { kind: 'category', id: 'forms' }, '').map(
      (entry) => entry.id
    )
    expect(ids).toContain('input')
    expect(ids).toContain('radio-group')
    expect(ids).not.toContain('button')
  })

  it('filters to a single item', () => {
    expect(
      filterEntries(entries, { kind: 'item', id: 'dialog' }, '').map((entry) => entry.id)
    ).toEqual(['dialog'])
  })

  it('matches search text across module names and exports', () => {
    const ids = filterEntries(entries, { kind: 'all' }, 'RADIO').map((entry) => entry.id)
    expect(ids).toContain('radio-group')
    expect(ids).toContain('dropdown-menu')
    expect(filterEntries(entries, { kind: 'all' }, 'DialogTitle').length).toBeGreaterThan(0)
  })

  it('shows no component cards for a view filter', () => {
    expect(filterEntries(entries, { kind: 'view', id: 'typography' }, '')).toEqual([])
    expect(filterEntries(entries, { kind: 'view', id: 'colors' }, '')).toEqual([])
    expect(filterEntries(entries, { kind: 'view', id: 'icons' }, '')).toEqual([])
  })

  it('combines a category filter with search text', () => {
    expect(
      filterEntries(entries, { kind: 'category', id: 'overlays' }, 'tooltip').map(
        (entry) => entry.id
      )
    ).toEqual(['tooltip'])
  })
})

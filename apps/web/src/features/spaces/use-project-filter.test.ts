import { describe, expect, it } from 'vitest'
import { pruneProjectFilter } from './use-project-filter'

describe('pruneProjectFilter', () => {
  it('keeps only project IDs that still exist', () => {
    expect(pruneProjectFilter(['a', 'gone'], ['a', 'b'])).toEqual(['a'])
  })

  it('keeps every project when the filter covers them all', () => {
    expect(pruneProjectFilter(['a', 'b'], ['a', 'b'])).toBeNull()
  })

  it('falls back to all projects when nothing remains', () => {
    expect(pruneProjectFilter(['gone'], ['a', 'b'])).toBeNull()
  })

  it('leaves an unfiltered selection alone', () => {
    expect(pruneProjectFilter(null, ['a', 'b'])).toBeNull()
  })
})

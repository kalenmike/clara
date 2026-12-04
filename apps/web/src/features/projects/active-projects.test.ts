import { describe, expect, it } from 'vitest'
import {
  addActiveProject,
  pruneActiveProjects,
  removeActiveProject,
  sameProjectIDs,
  toggleActiveProject,
} from './active-projects'

describe('active project selection', () => {
  it('appends a project and drops the oldest choice at the limit', () => {
    expect(addActiveProject(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
    expect(addActiveProject(['a', 'b', 'c', 'd', 'e'], 'f')).toEqual(['b', 'c', 'd', 'e', 'f'])
  })

  it('does not duplicate a project that is already selected', () => {
    expect(addActiveProject(['a', 'b'], 'a')).toEqual(['a', 'b'])
  })

  it('removes a selected project', () => {
    expect(removeActiveProject(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
    expect(removeActiveProject(['a'], 'missing')).toEqual(['a'])
  })

  it('toggles a choice without dropping the open project', () => {
    expect(toggleActiveProject(['a', 'b'], 'c', 'a')).toEqual(['a', 'b', 'c'])
    expect(toggleActiveProject(['a', 'b', 'c'], 'b', 'a')).toEqual(['a', 'c'])
    expect(toggleActiveProject(['a', 'b'], 'a', 'a')).toEqual(['a', 'b'])
  })

  it('refuses a sixth choice while full', () => {
    expect(toggleActiveProject(['a', 'b', 'c', 'd', 'e'], 'f', 'a')).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ])
  })

  it('drops projects that no longer exist', () => {
    expect(pruneActiveProjects(['a', 'gone', 'b'], new Set(['a', 'b']), 'a')).toEqual(['a', 'b'])
  })

  it('always keeps the open project, evicting the oldest other choice when full', () => {
    const next = pruneActiveProjects(
      ['a', 'b', 'c', 'd', 'e'],
      new Set(['a', 'b', 'c', 'd', 'e', 'f']),
      'f'
    )
    expect(next).toEqual(['b', 'c', 'd', 'e', 'f'])
  })

  it('compares ordered IDs', () => {
    expect(sameProjectIDs(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(sameProjectIDs(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(sameProjectIDs(['a'], ['a', 'b'])).toBe(false)
  })
})

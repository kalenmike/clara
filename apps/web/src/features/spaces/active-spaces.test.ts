import { describe, expect, it } from 'vitest'
import {
  addActiveSpace,
  pruneActiveSpaces,
  removeActiveSpace,
  sameSpaceIDs,
  toggleActiveSpace,
} from './active-spaces'

describe('active space selection', () => {
  it('appends a project and drops the oldest choice at the limit', () => {
    expect(addActiveSpace(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
    expect(addActiveSpace(['a', 'b', 'c', 'd', 'e'], 'f')).toEqual(['b', 'c', 'd', 'e', 'f'])
  })

  it('does not duplicate a project that is already selected', () => {
    expect(addActiveSpace(['a', 'b'], 'a')).toEqual(['a', 'b'])
  })

  it('removes a selected project', () => {
    expect(removeActiveSpace(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
    expect(removeActiveSpace(['a'], 'missing')).toEqual(['a'])
  })

  it('toggles a choice without dropping the open project', () => {
    expect(toggleActiveSpace(['a', 'b'], 'c', 'a')).toEqual(['a', 'b', 'c'])
    expect(toggleActiveSpace(['a', 'b', 'c'], 'b', 'a')).toEqual(['a', 'c'])
    expect(toggleActiveSpace(['a', 'b'], 'a', 'a')).toEqual(['a', 'b'])
  })

  it('refuses a sixth choice while full', () => {
    expect(toggleActiveSpace(['a', 'b', 'c', 'd', 'e'], 'f', 'a')).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ])
  })

  it('drops projects that no longer exist', () => {
    expect(pruneActiveSpaces(['a', 'gone', 'b'], new Set(['a', 'b']), 'a')).toEqual(['a', 'b'])
  })

  it('always keeps the open project, evicting the oldest other choice when full', () => {
    const next = pruneActiveSpaces(
      ['a', 'b', 'c', 'd', 'e'],
      new Set(['a', 'b', 'c', 'd', 'e', 'f']),
      'f'
    )
    expect(next).toEqual(['b', 'c', 'd', 'e', 'f'])
  })

  it('compares ordered IDs', () => {
    expect(sameSpaceIDs(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(sameSpaceIDs(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(sameSpaceIDs(['a'], ['a', 'b'])).toBe(false)
  })
})

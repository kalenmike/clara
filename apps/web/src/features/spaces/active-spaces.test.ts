import { describe, expect, it } from 'vitest'
import {
  addActiveSpace,
  moveActiveSpace,
  pruneActiveSpaces,
  removeActiveSpace,
  resolveSpaceDropIndex,
  sameSpaceIDs,
  toggleActiveSpace,
} from './active-spaces'

describe('active space selection', () => {
  it('appends a space and drops the oldest choice at the limit', () => {
    expect(addActiveSpace(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
    expect(addActiveSpace(['a', 'b', 'c', 'd', 'e'], 'f')).toEqual(['b', 'c', 'd', 'e', 'f'])
  })

  it('does not duplicate a space that is already selected', () => {
    expect(addActiveSpace(['a', 'b'], 'a')).toEqual(['a', 'b'])
  })

  it('removes a selected space', () => {
    expect(removeActiveSpace(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
    expect(removeActiveSpace(['a'], 'missing')).toEqual(['a'])
  })

  it('toggles a choice without dropping the open space', () => {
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

  it('drops spaces that no longer exist', () => {
    expect(pruneActiveSpaces(['a', 'gone', 'b'], new Set(['a', 'b']), 'a')).toEqual(['a', 'b'])
  })

  it('always keeps the open space, evicting the oldest other choice when full', () => {
    const next = pruneActiveSpaces(
      ['a', 'b', 'c', 'd', 'e'],
      new Set(['a', 'b', 'c', 'd', 'e', 'f']),
      'f'
    )
    expect(next).toEqual(['b', 'c', 'd', 'e', 'f'])
  })

  it('moves a space to a new index and preserves the rest of the order', () => {
    expect(moveActiveSpace(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'c', 'a'])
    expect(moveActiveSpace(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b'])
    expect(moveActiveSpace(['a', 'b', 'c', 'd'], 'b', 2)).toEqual(['a', 'c', 'b', 'd'])
  })

  it('clamps a move target to the list bounds', () => {
    expect(moveActiveSpace(['a', 'b', 'c'], 'a', 99)).toEqual(['b', 'c', 'a'])
    expect(moveActiveSpace(['a', 'b', 'c'], 'c', -4)).toEqual(['c', 'a', 'b'])
  })

  it('ignores a missing space or an unchanged index', () => {
    expect(moveActiveSpace(['a', 'b'], 'missing', 0)).toEqual(['a', 'b'])
    expect(moveActiveSpace(['a', 'b'], 'a', 0)).toEqual(['a', 'b'])
  })

  it('resolves a downward drop between rows', () => {
    expect(resolveSpaceDropIndex(0, 2, 3)).toBe(1)
  })

  it('resolves a downward drop past the last row', () => {
    expect(resolveSpaceDropIndex(0, 3, 3)).toBe(2)
  })

  it('resolves an upward drop between rows', () => {
    expect(resolveSpaceDropIndex(2, 1, 3)).toBe(1)
  })

  it('resolves an upward drop above the first row', () => {
    expect(resolveSpaceDropIndex(2, 0, 3)).toBe(0)
  })

  it('resolves an insertion at the current position as a no-op', () => {
    expect(resolveSpaceDropIndex(1, 1, 3)).toBe(1)
    expect(resolveSpaceDropIndex(1, 2, 3)).toBe(1)
  })

  it('compares ordered IDs', () => {
    expect(sameSpaceIDs(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(sameSpaceIDs(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(sameSpaceIDs(['a'], ['a', 'b'])).toBe(false)
  })
})

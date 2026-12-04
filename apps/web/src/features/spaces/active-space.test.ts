import { describe, expect, it } from 'vitest'
import type { ClaraSpace } from '@clara/api-contract'
import { resolveActiveSpace, resolveRouteSpace } from './active-space'

function makeSpace(id: string): ClaraSpace {
  return {
    id,
    time: { created: 1, updated: 1, active: 1 },
    projects: [],
  }
}

const first = makeSpace('first')
const second = makeSpace('second')
const spaces = [first, second]

describe('resolveRouteSpace', () => {
  it('returns the space named by the route', () => {
    expect(resolveRouteSpace(spaces, 'second')).toBe(second)
  })

  it('returns null for the root start view', () => {
    expect(resolveRouteSpace(spaces, undefined)).toBeNull()
  })

  it('returns null when the route space does not exist', () => {
    expect(resolveRouteSpace(spaces, 'missing')).toBeNull()
  })
})

describe('resolveActiveSpace', () => {
  it('prefers the route space over the remembered one', () => {
    expect(resolveActiveSpace(spaces, 'second', 'first')).toBe(second)
  })

  it('never borrows another space when the route space is missing', () => {
    expect(resolveActiveSpace(spaces, 'missing', 'first')).toBeNull()
    expect(resolveActiveSpace(spaces, 'missing', null)).toBeNull()
  })

  it('uses the remembered space on the root start view', () => {
    expect(resolveActiveSpace(spaces, undefined, 'second')).toBe(second)
  })

  it('uses the first space only on a fresh root start view', () => {
    expect(resolveActiveSpace(spaces, undefined, null)).toBe(first)
    expect(resolveActiveSpace(spaces, undefined, 'missing')).toBe(first)
  })

  it('returns null when there is no space to show', () => {
    expect(resolveActiveSpace([], undefined, 'first')).toBeNull()
  })
})

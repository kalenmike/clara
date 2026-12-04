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
const projects = [first, second]

describe('resolveRouteSpace', () => {
  it('returns the project named by the route', () => {
    expect(resolveRouteSpace(projects, 'second')).toBe(second)
  })

  it('returns null for the root start view', () => {
    expect(resolveRouteSpace(projects, undefined)).toBeNull()
  })

  it('returns null when the route project does not exist', () => {
    expect(resolveRouteSpace(projects, 'missing')).toBeNull()
  })
})

describe('resolveActiveSpace', () => {
  it('prefers the route project over the remembered one', () => {
    expect(resolveActiveSpace(projects, 'second', 'first')).toBe(second)
  })

  it('never borrows another project when the route project is missing', () => {
    expect(resolveActiveSpace(projects, 'missing', 'first')).toBeNull()
    expect(resolveActiveSpace(projects, 'missing', null)).toBeNull()
  })

  it('uses the remembered project on the root start view', () => {
    expect(resolveActiveSpace(projects, undefined, 'second')).toBe(second)
  })

  it('uses the first project only on a fresh root start view', () => {
    expect(resolveActiveSpace(projects, undefined, null)).toBe(first)
    expect(resolveActiveSpace(projects, undefined, 'missing')).toBe(first)
  })

  it('returns null when there is no project to show', () => {
    expect(resolveActiveSpace([], undefined, 'first')).toBeNull()
  })
})

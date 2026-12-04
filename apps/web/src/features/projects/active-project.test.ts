import { describe, expect, it } from 'vitest'
import type { ClaraProject } from '@clara/api-contract'
import { resolveActiveProject, resolveRouteProject } from './active-project'

function makeProject(id: string): ClaraProject {
  return {
    id,
    time: { created: 1, updated: 1, active: 1 },
    workspaces: [],
  }
}

const first = makeProject('first')
const second = makeProject('second')
const projects = [first, second]

describe('resolveRouteProject', () => {
  it('returns the project named by the route', () => {
    expect(resolveRouteProject(projects, 'second')).toBe(second)
  })

  it('returns null for the root start view', () => {
    expect(resolveRouteProject(projects, undefined)).toBeNull()
  })

  it('returns null when the route project does not exist', () => {
    expect(resolveRouteProject(projects, 'missing')).toBeNull()
  })
})

describe('resolveActiveProject', () => {
  it('prefers the route project over the remembered one', () => {
    expect(resolveActiveProject(projects, 'second', 'first')).toBe(second)
  })

  it('never borrows another project when the route project is missing', () => {
    expect(resolveActiveProject(projects, 'missing', 'first')).toBeNull()
    expect(resolveActiveProject(projects, 'missing', null)).toBeNull()
  })

  it('uses the remembered project on the root start view', () => {
    expect(resolveActiveProject(projects, undefined, 'second')).toBe(second)
  })

  it('uses the first project only on a fresh root start view', () => {
    expect(resolveActiveProject(projects, undefined, null)).toBe(first)
    expect(resolveActiveProject(projects, undefined, 'missing')).toBe(first)
  })

  it('returns null when there is no project to show', () => {
    expect(resolveActiveProject([], undefined, 'first')).toBeNull()
  })
})

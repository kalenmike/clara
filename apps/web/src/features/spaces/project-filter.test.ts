import { describe, expect, it } from 'vitest'
import type { ClaraProjectLocation, ClaraSession } from '@clara/api-contract'
import { normalizeProjectFilter } from '@/lib/project-filter'
import {
  filterSessionsByProject,
  isProjectChecked,
  toggleProjectFilter,
  visibleProjects,
} from './project-filter'

function makeSession(input: {
  id: string
  projectID?: string
  harnessID?: string
  directory?: string
}): ClaraSession {
  return {
    id: input.id,
    ...(input.projectID ? { projectID: input.projectID } : {}),
    ...(input.harnessID ? { harnessID: input.harnessID } : {}),
    harnessProjectID: 'harness-project-1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: 0 },
    location: { directory: input.directory ?? '/work/app' },
  }
}

function makeLocation(input: {
  id: string
  projectID: string
  harnessID: string
  directory: string
}): ClaraProjectLocation {
  return {
    id: input.id,
    projectID: input.projectID,
    harnessID: input.harnessID,
    harnessKind: 'test',
    harnessLabel: input.harnessID,
    online: true,
    directory: input.directory,
    canonical: input.directory,
    harnessProjectIDs: [`harness-project-${input.id}`],
    linked: true,
  }
}

describe('normalizeProjectFilter', () => {
  it('treats a non-array as all projects', () => {
    expect(normalizeProjectFilter(undefined)).toBeNull()
    expect(normalizeProjectFilter('project_1')).toBeNull()
    expect(normalizeProjectFilter({ id: 'project_1' })).toBeNull()
  })

  it('drops empty, repeated, and non-string IDs but keeps order', () => {
    expect(normalizeProjectFilter(['b', '', 'a', 'b', 3, null, 'a'])).toEqual(['b', 'a'])
  })

  it('keeps an empty array distinct from all projects', () => {
    expect(normalizeProjectFilter([])).toEqual([])
  })
})

describe('visibleProjects', () => {
  const projects = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

  it('keeps every project when the filter is null', () => {
    expect(visibleProjects(projects, null)).toEqual(projects)
  })

  it('keeps only the filtered projects', () => {
    expect(visibleProjects(projects, ['c', 'a']).map((project) => project.id)).toEqual(['a', 'c'])
  })

  it('hides every project when the filter is empty', () => {
    expect(visibleProjects(projects, [])).toEqual([])
  })
})

describe('isProjectChecked', () => {
  it('checks every project when the filter is null', () => {
    expect(isProjectChecked(null, 'a')).toBe(true)
  })

  it('checks only listed projects otherwise', () => {
    expect(isProjectChecked(['a'], 'a')).toBe(true)
    expect(isProjectChecked(['a'], 'b')).toBe(false)
  })
})

describe('toggleProjectFilter', () => {
  const all = ['a', 'b', 'c']

  it('unchecks one project from all in project order', () => {
    expect(toggleProjectFilter(null, all, 'b')).toEqual(['a', 'c'])
  })

  it('checks a project while preserving the project order', () => {
    expect(toggleProjectFilter(['c'], all, 'a')).toEqual(['a', 'c'])
  })

  it('keeps the last checked project checked', () => {
    expect(toggleProjectFilter(['b'], all, 'b')).toEqual(['b'])
  })

  it('collapses back to all when every project is checked', () => {
    expect(toggleProjectFilter(['a', 'b'], all, 'c')).toBeNull()
  })

  it('returns all projects when the project list is empty', () => {
    expect(toggleProjectFilter(['a'], [], 'a')).toBeNull()
  })

  it('returns all projects when the only project is unchecked', () => {
    expect(toggleProjectFilter(null, ['a'], 'a')).toBeNull()
  })
})

describe('filterSessionsByProject', () => {
  const locations = [
    makeLocation({
      id: 'location-a',
      projectID: 'project_a',
      harnessID: 'harness_1',
      directory: '/work/a',
    }),
  ]

  it('leaves sessions unchanged when the filter is null', () => {
    const sessions = [makeSession({ id: 'one', projectID: 'project_a' })]

    expect(filterSessionsByProject(sessions, null, locations).map((session) => session.id)).toEqual(
      ['one']
    )
  })

  it('keeps sessions whose recorded project is in the filter', () => {
    const sessions = [
      makeSession({ id: 'one', projectID: 'project_a' }),
      makeSession({ id: 'two', projectID: 'project_b' }),
    ]

    expect(
      filterSessionsByProject(sessions, ['project_a'], locations).map((session) => session.id)
    ).toEqual(['one'])
  })

  it('resolves a session project through its location', () => {
    const session = makeSession({
      id: 'one',
      harnessID: 'harness_1',
      directory: '/work/a',
    })

    expect(filterSessionsByProject([session], ['project_a'], locations)).toEqual([session])
    expect(filterSessionsByProject([session], ['project_b'], locations)).toEqual([])
  })

  it('hides sessions with no resolvable project while filtering', () => {
    const session = makeSession({
      id: 'unknown',
      harnessID: 'harness_2',
      directory: '/work/elsewhere',
    })

    expect(filterSessionsByProject([session], ['project_a'], locations)).toEqual([])
  })
})

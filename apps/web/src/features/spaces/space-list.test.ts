import { describe, expect, it } from 'vitest'
import type { ClaraProject, ClaraProjectLocation, ClaraSpace } from '@clara/api-contract'
import {
  filterVisibleSpaces,
  spaceLabel,
  spaceRecency,
  spaceProjectSummary,
  sortSpacesByRecency,
} from './space-list'

function makeLocation(
  id: string,
  directory: string,
  harnessID = 'harness-1'
): ClaraProjectLocation {
  return {
    id,
    projectID: 'project-1',
    harnessID,
    harnessKind: 'test',
    harnessLabel: 'Test harness',
    online: true,
    directory,
    canonical: directory,
    harnessProjectIDs: ['harness-project-1'],
    linked: true,
  }
}

function makeProject(input: {
  id: string
  canonical: string
  active: number
  updated?: number
  name?: string
}): ClaraProject {
  return {
    id: input.id,
    spaceID: 'space-1',
    canonical: input.canonical,
    name: input.name,
    time: {
      created: input.active,
      updated: input.updated ?? input.active,
      active: input.active,
    },
    locations: [makeLocation('location-1', input.canonical)],
  }
}

function makeSpace(input: {
  id: string
  canonical: string
  active: number
  updated?: number
  name?: string
  projects?: ClaraProject[]
}): ClaraSpace {
  return {
    id: input.id,
    name: input.name,
    time: {
      created: input.active,
      updated: input.updated ?? input.active,
      active: input.active,
    },
    projects: input.projects ?? [makeProject(input)],
  }
}

describe('spaceLabel', () => {
  it('prefers a server name and falls back to the first project folder', () => {
    expect(spaceLabel(makeSpace({ id: '1', canonical: '/home/jet/clara', active: 1 }))).toBe(
      'clara'
    )
    expect(
      spaceLabel(makeSpace({ id: '1', canonical: '/home/jet/clara', active: 1, name: 'Work' }))
    ).toBe('Work')
    expect(spaceLabel(makeSpace({ id: 'root', canonical: '/', active: 1 }))).toBe('Untitled space')
  })

  it('uses the first project folder when the space has several projects', () => {
    const space = makeSpace({ id: '1', canonical: '/home/jet/clara', active: 1 })
    space.projects = [
      makeProject({ id: 'project-1', canonical: '/home/jet/clara', active: 1 }),
      makeProject({ id: 'project-2', canonical: '/home/jet/other', active: 1 }),
    ]

    expect(spaceLabel(space)).toBe('clara')
  })
})

describe('spaceProjectSummary', () => {
  it('summarizes a single location and a multi-location project', () => {
    const single = makeSpace({ id: 'single', canonical: '/work/app', active: 1 })
    expect(spaceProjectSummary(single)).toBe('Test harness · /work/app')

    const shared = makeSpace({ id: 'shared', canonical: '/work/app', active: 1 })
    shared.projects[0]!.locations = [
      makeLocation('app-1', '/work/app', 'harness-a'),
      makeLocation('app-2', '/work/app', 'harness-b'),
    ]
    expect(spaceProjectSummary(shared)).toBe('1 project · 2 locations')

    const mixed = makeSpace({ id: 'mixed', canonical: '/work/app', active: 1 })
    mixed.projects = [
      makeProject({ id: 'app', canonical: '/work/app', active: 1 }),
      makeProject({ id: 'docs', canonical: '/work/docs', active: 1 }),
    ]
    expect(spaceProjectSummary(mixed)).toBe('2 projects · 1 harness')
  })

  it('reports no projects for an empty space', () => {
    const space = makeSpace({ id: 'empty', canonical: '/work/empty', active: 1 })
    space.projects = []
    expect(spaceProjectSummary(space)).toBe('No projects')
  })
})

describe('spaceRecency', () => {
  it('uses active, then updated, then created', () => {
    const space = makeSpace({ id: '1', canonical: '/a', active: 10 })
    expect(spaceRecency(space)).toBe(10)
    expect(spaceRecency({ ...space, time: { ...space.time, active: 0, updated: 8 } })).toBe(8)
    expect(spaceRecency({ ...space, time: { created: 3, updated: 0, active: 0 } })).toBe(3)
  })
})

describe('sortSpacesByRecency', () => {
  it('puts the newest activity first and does not mutate the input', () => {
    const older = makeSpace({ id: 'older', canonical: '/older', active: 5 })
    const newer = makeSpace({ id: 'newer', canonical: '/newer', active: 10 })
    const spaces = [older, newer]
    expect(sortSpacesByRecency(spaces).map((space) => space.id)).toEqual(['newer', 'older'])
    expect(spaces.map((space) => space.id)).toEqual(['older', 'newer'])
  })
})

describe('filterVisibleSpaces', () => {
  const spaces = [
    makeSpace({ id: 'active', canonical: '/active', active: 2 }),
    makeSpace({ id: 'empty', canonical: '/empty', active: 1 }),
    makeSpace({ id: 'unknown', canonical: '/unknown', active: 3 }),
  ]

  it('keeps every space when empty spaces are shown', () => {
    expect(filterVisibleSpaces(spaces, new Map([['empty', false]]), true)).toEqual(spaces)
  })

  it('hides spaces known to have no sessions', () => {
    const hasSessions = new Map([
      ['active', true],
      ['empty', false],
      ['unknown', true],
    ])
    expect(filterVisibleSpaces(spaces, hasSessions, false).map((space) => space.id)).toEqual([
      'active',
      'unknown',
    ])
  })

  it('keeps spaces whose session lookup is unknown', () => {
    expect(filterVisibleSpaces(spaces, new Map([['empty', false]]), false)).toEqual([
      spaces[0],
      spaces[2],
    ])
  })

  it('keeps spaces with an incomplete harness answer when counts look empty', () => {
    const hasSessions = new Map([
      ['active', false],
      ['empty', false],
    ])
    expect(
      filterVisibleSpaces(spaces, hasSessions, false, new Set(['active'])).map((space) => space.id)
    ).toEqual(['active', 'unknown'])
  })
})

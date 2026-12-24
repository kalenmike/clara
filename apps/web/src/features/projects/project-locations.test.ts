import { describe, expect, it } from 'vitest'
import type {
  ClaraProject,
  ClaraProjectLocation,
  ClaraThread,
  ClaraSpace,
} from '@clara/api-contract'
import {
  isLocationStartable,
  locationHarnessLabels,
  missingDirectoryRecoveryLocation,
  projectLabel,
  projectLocations,
  resolveSpaceLocationTarget,
  threadLocation,
  threadProjectLabel,
  spaceSpansHarnesses,
} from './project-locations'

function makeLocation(input: {
  id: string
  harnessID: string
  harnessLabel?: string
  online?: boolean
  linked?: boolean
  label?: string
  directory?: string
  canonical?: string
  vcs?: string
  harnessHost?: ClaraProjectLocation['harnessHost']
  projectID?: string
}): ClaraProjectLocation {
  const directory = input.directory ?? `/work/${input.id}`
  return {
    id: input.id,
    projectID: input.projectID ?? 'project_1',
    harnessID: input.harnessID,
    harnessKind: 'test',
    harnessLabel: input.harnessLabel ?? input.harnessID,
    ...(input.harnessHost ? { harnessHost: input.harnessHost } : {}),
    online: input.online ?? true,
    directory,
    canonical: input.canonical ?? directory,
    ...(input.label ? { label: input.label } : {}),
    ...(input.vcs ? { vcs: input.vcs } : {}),
    harnessProjectIDs: [`harness-project-${input.id}`],
    linked: input.linked ?? true,
  }
}

function makeProject(locations: ClaraProjectLocation[], id = 'project_1'): ClaraProject {
  return {
    id,
    spaceID: 'space_1',
    canonical: locations[0]?.canonical ?? '/work',
    time: { created: 0, updated: 0, active: 0 },
    locations,
  }
}

function makeSpace(projects: ClaraProject[]): ClaraSpace {
  return {
    id: 'space_1',
    time: { created: 0, updated: 0, active: 0 },
    projects,
  }
}

function makeThread(input: {
  id: string
  updated: number
  harnessID: string
  directory: string
  projectID?: string
}): ClaraThread {
  return {
    id: input.id,
    harnessID: input.harnessID,
    ...(input.projectID ? { projectID: input.projectID } : {}),
    harnessProjectID: 'harness-project-1',
    model: { id: `model-${input.id}`, providerID: 'provider' },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: input.updated },
    location: { directory: input.directory },
  }
}

describe('projectLocations', () => {
  it('keeps linked locations across harnesses and drops unlinked ones', () => {
    const linkedOffline = makeLocation({
      id: 'offline',
      harnessID: 'harness_b',
      online: false,
    })
    const unlinked = makeLocation({ id: 'unlinked', harnessID: 'harness_c', linked: false })
    const linkedOnline = makeLocation({ id: 'online', harnessID: 'harness_a' })

    expect(
      projectLocations(makeProject([linkedOffline, unlinked, linkedOnline])).map(
        (location) => location.id
      )
    ).toEqual(['offline', 'online'])
  })
})

describe('threadLocation', () => {
  const locations = () => [
    makeLocation({ id: 'main', harnessID: 'harness_a', directory: '/work/clara' }),
    makeLocation({ id: 'task', harnessID: 'harness_a', directory: '/work/clara-task' }),
    makeLocation({ id: 'other', harnessID: 'harness_b', directory: '/work/other' }),
  ]

  it('prefers the project recorded on the thread', () => {
    const thread = makeThread({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: '/work/clara-task',
      projectID: 'project_1',
    })

    expect(threadLocation(thread, locations())?.id).toBe('task')
  })

  it('matches the harness and directory', () => {
    const thread = makeThread({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: '/work/clara-task/',
    })

    expect(threadLocation(thread, locations())?.id).toBe('task')
  })

  it('falls back to the harness so older payloads still get a label', () => {
    const thread = makeThread({
      id: 'one',
      updated: 10,
      harnessID: 'harness_b',
      directory: '/work/unknown',
    })

    expect(threadLocation(thread, locations())?.id).toBe('other')
  })

  it('returns undefined when no location belongs to the harness', () => {
    const thread = makeThread({
      id: 'one',
      updated: 10,
      harnessID: 'harness_c',
      directory: '/work/clara',
    })

    expect(threadLocation(thread, locations())).toBeUndefined()
  })
})

describe('missingDirectoryRecoveryLocation', () => {
  it('prefers the project default location on the same harness', () => {
    const project = {
      ...makeProject([
        makeLocation({ id: 'first', harnessID: 'harness_a', directory: '/work/first' }),
        makeLocation({ id: 'main', harnessID: 'harness_a', directory: '/work/main' }),
        makeLocation({ id: 'default', harnessID: 'harness_a', directory: '/work/default' }),
      ]),
      canonical: '/work/main',
      defaultLocationID: 'default',
    }

    expect(missingDirectoryRecoveryLocation(project, { harnessID: 'harness_a' }, '/gone')?.id).toBe(
      'default'
    )
  })

  it('falls back to the canonical main location without a default', () => {
    const project = {
      ...makeProject([
        makeLocation({ id: 'first', harnessID: 'harness_a', directory: '/work/first' }),
        makeLocation({ id: 'main', harnessID: 'harness_a', directory: '/work/main' }),
      ]),
      canonical: '/work/main',
    }

    expect(missingDirectoryRecoveryLocation(project, { harnessID: 'harness_a' }, '/gone')?.id).toBe(
      'main'
    )
  })

  it('excludes the missing path using normalized path comparison', () => {
    const project = {
      ...makeProject([
        makeLocation({ id: 'gone', harnessID: 'harness_a', directory: '/work/gone/' }),
        makeLocation({ id: 'main', harnessID: 'harness_a', directory: '/work/main' }),
      ]),
      defaultLocationID: 'gone',
    }

    expect(
      missingDirectoryRecoveryLocation(project, { harnessID: 'harness_a' }, '/work/gone')?.id
    ).toBe('main')
  })

  it('never selects a location on another harness', () => {
    const project = {
      ...makeProject([
        makeLocation({ id: 'other', harnessID: 'harness_b', directory: '/work/other' }),
        makeLocation({ id: 'same', harnessID: 'harness_a', directory: '/work/same' }),
      ]),
      defaultLocationID: 'other',
    }

    expect(
      missingDirectoryRecoveryLocation(project, { harnessID: 'harness_a' }, '/work/gone')?.id
    ).toBe('same')
    expect(
      missingDirectoryRecoveryLocation(
        { ...project, locations: project.locations.slice(0, 1) },
        { harnessID: 'harness_a' },
        '/work/gone'
      )
    ).toBeUndefined()
  })

  it('returns undefined when every candidate is the missing directory', () => {
    const project = {
      ...makeProject([
        makeLocation({ id: 'gone', harnessID: 'harness_a', directory: '/work/gone' }),
      ]),
      defaultLocationID: 'gone',
    }

    expect(
      missingDirectoryRecoveryLocation(project, { harnessID: 'harness_a' }, '/work/gone')
    ).toBeUndefined()
  })
})

describe('projectLabel', () => {
  it('uses a custom project name before a location label and folder', () => {
    const project = {
      ...makeProject([
        makeLocation({
          id: 'labeled',
          harnessID: 'harness_a',
          directory: '/work/doggyfood',
          label: 'Dog food',
        }),
      ]),
      name: 'Project name',
    }

    expect(projectLabel(project)).toBe('Project name')
    expect(projectLabel({ ...project, name: undefined })).toBe('Dog food')
  })

  it('uses the project name when no location has a label', () => {
    const project = {
      ...makeProject([makeLocation({ id: 'plain', harnessID: 'harness_a' })]),
      name: 'Project name',
    }

    expect(projectLabel(project)).toBe('Project name')
  })

  it('falls back to the canonical folder', () => {
    const project = makeProject([
      makeLocation({ id: 'plain', harnessID: 'harness_a', canonical: '/work/plain-app' }),
    ])

    expect(projectLabel(project)).toBe('plain-app')
  })
})

describe('threadProjectLabel', () => {
  const project = makeProject([
    makeLocation({
      id: 'main',
      harnessID: 'harness_a',
      directory: '/work/clara',
      projectID: 'project_1',
    }),
  ])

  it('names the project label instead of the session directory', () => {
    const labeled = makeProject([
      makeLocation({
        id: 'main',
        harnessID: 'harness_a',
        directory: '/work/clara',
        projectID: 'project_1',
        label: 'Clara app',
      }),
    ])
    const thread = makeThread({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: '/home/me/.local/share/opencode/worktree/abc/relay-split',
      projectID: 'project_1',
    })

    expect(threadProjectLabel(thread, [labeled])).toBe('Clara app')
  })

  it('keeps the project folder for a worktree thread', () => {
    const thread = makeThread({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: '/home/me/.local/share/opencode/worktree/abc/relay-split',
      projectID: 'project_1',
    })

    expect(threadProjectLabel(thread, [project])).toBe('clara')
  })

  it('falls back to the thread folder when the project is unknown', () => {
    const thread = makeThread({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: '/work/other-app',
    })

    expect(threadProjectLabel(thread, [project])).toBe('other-app')
  })

  it('normalizes a Windows folder name for an unknown project', () => {
    const thread = makeThread({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: 'C:\\work\\doggyfood',
    })

    expect(threadProjectLabel(thread, [project])).toBe('doggyfood')
  })

  it('returns undefined while a draft has no directory yet', () => {
    const thread = makeThread({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: '   ',
    })

    expect(threadProjectLabel(thread, [project])).toBeUndefined()
  })
})

describe('resolveSpaceLocationTarget', () => {
  it('prefers the location last used for the project', () => {
    const first = makeLocation({ id: 'first', harnessID: 'harness_a' })
    const second = makeLocation({ id: 'second', harnessID: 'harness_a' })
    const space = makeSpace([makeProject([first, second])])

    const target = resolveSpaceLocationTarget(space, 'project_1', second.id)

    expect(target.location?.id).toBe('second')
    expect(target.startable).toBe(true)
  })

  it('prefers the first online location when nothing was used before', () => {
    const offline = makeLocation({ id: 'offline', harnessID: 'harness_a', online: false })
    const online = makeLocation({ id: 'online', harnessID: 'harness_a' })
    const space = makeSpace([makeProject([offline, online])])

    const target = resolveSpaceLocationTarget(space, null, null)

    expect(target.location?.id).toBe('online')
    expect(target.startable).toBe(true)
  })

  it('returns the first linked location but marks it unstartable when all are offline', () => {
    const first = makeLocation({ id: 'first', harnessID: 'harness_a', online: false })
    const second = makeLocation({ id: 'second', harnessID: 'harness_b', online: false })
    const space = makeSpace([makeProject([first, second])])

    const target = resolveSpaceLocationTarget(space, null, null)

    expect(target.location?.id).toBe('first')
    expect(target.startable).toBe(false)
    expect(isLocationStartable(first)).toBe(false)
  })

  it('selects a location on the requested harness without crossing harnesses', () => {
    const harnessA = makeLocation({ id: 'a', harnessID: 'harness_a' })
    const harnessB = makeLocation({ id: 'b', harnessID: 'harness_b' })
    const space = makeSpace([makeProject([harnessA, harnessB])])

    expect(resolveSpaceLocationTarget(space, null, harnessB.id).location?.id).toBe('b')

    const moved = resolveSpaceLocationTarget(space, null, harnessB.id, {
      harnessID: 'harness_a',
    })
    expect(moved.location?.id).toBe('a')
    expect(moved.location?.harnessID).toBe('harness_a')
  })

  it('returns no target when the requested harness has no linked location', () => {
    const space = makeSpace([makeProject([makeLocation({ id: 'a', harnessID: 'harness_a' })])])

    const target = resolveSpaceLocationTarget(space, null, null, {
      harnessID: 'harness_missing',
    })

    expect(target.location).toBeNull()
    expect(target.startable).toBe(false)
  })

  it('restricts candidate projects to the filtered IDs', () => {
    const selected = makeProject(
      [makeLocation({ id: 'selected', harnessID: 'harness_a' })],
      'project_selected'
    )
    const filteredOut = makeProject(
      [makeLocation({ id: 'filtered', harnessID: 'harness_a' })],
      'project_filtered'
    )
    const space = makeSpace([selected, filteredOut])

    const target = resolveSpaceLocationTarget(space, 'project_filtered', 'filtered', {
      projectIDs: new Set(['project_selected']),
    })

    expect(target.project?.id).toBe('project_selected')
    expect(target.location?.id).toBe('selected')
    expect(target.startable).toBe(true)
  })

  it('falls back from a filtered-out default project to a selected project', () => {
    const selected = makeProject(
      [makeLocation({ id: 'selected', harnessID: 'harness_a' })],
      'project_selected'
    )
    const filteredOut = makeProject(
      [makeLocation({ id: 'filtered', harnessID: 'harness_a' })],
      'project_filtered'
    )
    const space = { ...makeSpace([selected, filteredOut]), defaultProjectID: 'project_filtered' }

    const target = resolveSpaceLocationTarget(space, null, null, {
      projectIDs: new Set(['project_selected']),
    })

    expect(target.project?.id).toBe('project_selected')
    expect(target.location?.id).toBe('selected')
  })
})

describe('project helpers', () => {
  it('detects spaces that span harnesses', () => {
    const single = makeSpace([
      makeProject([
        makeLocation({ id: 'a', harnessID: 'harness_a' }),
        makeLocation({ id: 'b', harnessID: 'harness_a' }),
      ]),
    ])
    const mixed = makeSpace([
      makeProject([
        makeLocation({ id: 'a', harnessID: 'harness_a' }),
        makeLocation({ id: 'b', harnessID: 'harness_b' }),
      ]),
    ])

    expect(spaceSpansHarnesses(single)).toBe(false)
    expect(spaceSpansHarnesses(mixed)).toBe(true)
  })

  it('adds a short harness id only when labels collide across harnesses', () => {
    const locations = [
      makeLocation({ id: 'a1', harnessID: 'harness-aaa111', harnessLabel: 'OpenCode' }),
      makeLocation({ id: 'a2', harnessID: 'harness-aaa111', harnessLabel: 'OpenCode' }),
      makeLocation({ id: 'b1', harnessID: 'harness-bbb222', harnessLabel: 'OpenCode' }),
      makeLocation({ id: 'c1', harnessID: 'harness-ccc333', harnessLabel: 'Claude' }),
    ]

    const labels = locationHarnessLabels(locations)

    expect(labels.get('a1')).toBe('OpenCode (aaa111)')
    expect(labels.get('a2')).toBe('OpenCode (aaa111)')
    expect(labels.get('b1')).toBe('OpenCode (bbb222)')
    expect(labels.get('c1')).toBe('Claude')
  })

  it('uses the reported host to tell identical harness labels apart', () => {
    const locations = [
      makeLocation({
        id: 'local',
        harnessID: 'harness-aaa111',
        harnessLabel: 'OpenCode',
        harnessHost: { hostname: 'build-box', installMethod: 'local' },
      }),
      makeLocation({
        id: 'remote',
        harnessID: 'harness-bbb222',
        harnessLabel: 'OpenCode',
        harnessHost: { hostname: 'prod', installMethod: 'ssh' },
      }),
    ]

    const labels = locationHarnessLabels(locations)

    expect(labels.get('local')).toBe('OpenCode · build-box')
    expect(labels.get('remote')).toBe('OpenCode · prod · SSH')
  })
})

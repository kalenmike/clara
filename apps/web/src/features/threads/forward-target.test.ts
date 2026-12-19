import { describe, expect, it } from 'vitest'
import type {
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
  ClaraThread,
} from '@clara/api-contract'
import {
  defaultForwardProject,
  forwardInheritsSourceSettings,
  forwardProjectCandidates,
  resolveForwardLocation,
  resolveSourceForwardTarget,
} from './forward'

function makeLocation(input: {
  id: string
  harnessID?: string
  projectID?: string
  online?: boolean
  linked?: boolean
  directory?: string
  canonical?: string
  label?: string
}): ClaraProjectLocation {
  const directory = input.directory ?? `/work/${input.id}`
  return {
    id: input.id,
    projectID: input.projectID ?? 'project_1',
    harnessID: input.harnessID ?? 'harness_a',
    harnessKind: 'test',
    harnessLabel: input.harnessID ?? 'harness_a',
    online: input.online ?? true,
    directory,
    canonical: input.canonical ?? directory,
    ...(input.label ? { label: input.label } : {}),
    harnessProjectIDs: [`harness-project-${input.id}`],
    linked: input.linked ?? true,
  }
}

function makeProject(
  locations: ClaraProjectLocation[],
  options: { id?: string; name?: string; defaultLocationID?: string } = {}
): ClaraProject {
  const id = options.id ?? 'project_1'
  return {
    id,
    spaceID: 'space_1',
    canonical: locations[0]?.canonical ?? `/work/${id}`,
    ...(options.name ? { name: options.name } : {}),
    time: { created: 0, updated: 0 },
    ...(options.defaultLocationID ? { defaultLocationID: options.defaultLocationID } : {}),
    locations: locations.map((location) => ({ ...location, projectID: id })),
  }
}

function makeSpace(projects: ClaraProject[], defaultProjectID?: string): ClaraSpace {
  return {
    id: 'space_1',
    time: { created: 0, updated: 0, active: 0 },
    ...(defaultProjectID ? { defaultProjectID } : {}),
    projects,
  }
}

function makeThread(input: {
  projectID?: string
  harnessID?: string
  directory: string
}): Pick<ClaraThread, 'projectID' | 'harnessID' | 'location'> {
  return {
    ...(input.projectID ? { projectID: input.projectID } : {}),
    ...(input.harnessID ? { harnessID: input.harnessID } : {}),
    location: { directory: input.directory },
  }
}

describe('forwardProjectCandidates', () => {
  it('returns the single active Project', () => {
    const project = makeProject([makeLocation({ id: 'main' })])
    const space = makeSpace([project])

    expect(forwardProjectCandidates(space, null).map((item) => item.id)).toEqual(['project_1'])
  })

  it('returns every visible Project that has a linked online Location', () => {
    const online = makeProject(
      [makeLocation({ id: 'a', online: true }), makeLocation({ id: 'b', online: false })],
      { id: 'project_online' }
    )
    const offline = makeProject([makeLocation({ id: 'c', online: false })], {
      id: 'project_offline',
    })
    const unlinked = makeProject([makeLocation({ id: 'd', linked: false })], {
      id: 'project_unlinked',
    })
    const space = makeSpace([online, offline, unlinked])

    expect(forwardProjectCandidates(space, null).map((project) => project.id)).toEqual([
      'project_online',
    ])
  })

  it('restricts candidates to the filtered Projects and keeps space order', () => {
    const first = makeProject([makeLocation({ id: 'a' })], { id: 'project_a' })
    const second = makeProject([makeLocation({ id: 'b' })], { id: 'project_b' })
    const third = makeProject([makeLocation({ id: 'c' })], { id: 'project_c' })
    const space = makeSpace([first, second, third])

    expect(
      forwardProjectCandidates(space, ['project_c', 'project_a']).map((project) => project.id)
    ).toEqual(['project_a', 'project_c'])
  })

  it('returns no candidates without a space or with an empty filter', () => {
    const project = makeProject([makeLocation({ id: 'a' })])
    const space = makeSpace([project])

    expect(forwardProjectCandidates(null, null)).toEqual([])
    expect(forwardProjectCandidates(space, [])).toEqual([])
  })
})

describe('defaultForwardProject', () => {
  const candidates = () => [
    makeProject([makeLocation({ id: 'a' })], { id: 'project_a' }),
    makeProject([makeLocation({ id: 'b' })], { id: 'project_b' }),
    makeProject([makeLocation({ id: 'c' })], { id: 'project_c' }),
  ]

  it('returns the only candidate when there is one active Project', () => {
    const only = makeProject([makeLocation({ id: 'a' })], { id: 'project_only' })

    expect(
      defaultForwardProject(makeSpace([only]), [only], {
        sourceProjectID: 'project_other',
        lastProjectID: 'project_last',
      })?.id
    ).toBe('project_only')
  })

  it('preselects the source thread Project when it is a candidate', () => {
    const props = candidates()
    const space = makeSpace(props, 'project_b')

    expect(
      defaultForwardProject(space, props, {
        sourceProjectID: 'project_c',
        lastProjectID: 'project_b',
      })?.id
    ).toBe('project_c')
  })

  it('falls back to the space last-used Project when the source is not a candidate', () => {
    const props = candidates()
    const space = makeSpace(props, 'project_a')

    expect(
      defaultForwardProject(space, props, {
        sourceProjectID: 'project_hidden',
        lastProjectID: 'project_b',
      })?.id
    ).toBe('project_b')
  })

  it('falls back to the space default Project next', () => {
    const props = candidates()
    const space = makeSpace(props, 'project_c')

    expect(
      defaultForwardProject(space, props, {
        sourceProjectID: 'project_hidden',
        lastProjectID: 'project_hidden',
      })?.id
    ).toBe('project_c')
  })

  it('falls back to the first candidate when nothing else matches', () => {
    const props = candidates()
    const space = makeSpace(props, 'project_hidden')

    expect(
      defaultForwardProject(space, props, {
        sourceProjectID: 'project_hidden',
        lastProjectID: 'project_hidden',
      })?.id
    ).toBe('project_a')
  })
})

describe('resolveForwardLocation', () => {
  it('prefers the source thread Location when it belongs to the chosen Project', () => {
    const main = makeLocation({ id: 'main', directory: '/work/clara' })
    const task = makeLocation({ id: 'task', directory: '/work/clara-task' })
    const project = makeProject([main, task], { defaultLocationID: 'main' })
    const source = makeThread({
      projectID: 'project_1',
      harnessID: 'harness_a',
      directory: '/work/clara-task/',
    })

    expect(resolveForwardLocation(project, source, { lastLocationID: 'main' })?.id).toBe('task')
  })

  it('falls back to the Project last/default/online Location for a worktree source', () => {
    const main = makeLocation({ id: 'main', directory: '/work/clara' })
    const task = makeLocation({ id: 'task', directory: '/work/clara-task' })
    const project = makeProject([main, task], { defaultLocationID: 'main' })
    const worktree = makeThread({
      projectID: 'project_1',
      harnessID: 'harness_a',
      directory: '/work/clara-worktrees/feature',
    })

    expect(resolveForwardLocation(project, worktree, { lastLocationID: 'task' })?.id).toBe('task')
    expect(resolveForwardLocation(project, worktree)?.id).toBe('main')
  })

  it('prefers a startable Location on the source harness before another harness', () => {
    const otherHarness = makeLocation({
      id: 'other',
      harnessID: 'harness_b',
      directory: '/work/other',
    })
    const sameHarness = makeLocation({
      id: 'same',
      harnessID: 'harness_a',
      directory: '/work/same',
    })
    const project = makeProject([otherHarness, sameHarness], { defaultLocationID: 'other' })
    const worktree = makeThread({
      projectID: 'project_1',
      harnessID: 'harness_a',
      directory: '/work/tree',
    })

    expect(resolveForwardLocation(project, worktree, { lastLocationID: 'other' })?.id).toBe('same')
  })

  it('uses a different harness Location when the source harness has no startable Location', () => {
    const offlineSource = makeLocation({
      id: 'offline_source',
      harnessID: 'harness_a',
      online: false,
    })
    const onlineOther = makeLocation({
      id: 'online_other',
      harnessID: 'harness_b',
      directory: '/work/other',
    })
    const project = makeProject([offlineSource, onlineOther])
    const source = makeThread({
      projectID: 'project_1',
      harnessID: 'harness_a',
      directory: '/work/tree',
    })

    const location = resolveForwardLocation(project, source)

    expect(location?.id).toBe('online_other')
    expect(location?.harnessID).toBe('harness_b')
  })

  it('inherits source agent/model settings only when the harness is unchanged', () => {
    expect(forwardInheritsSourceSettings('harness_a', 'harness_a')).toBe(true)
    expect(forwardInheritsSourceSettings('harness_a', 'harness_b')).toBe(false)
    expect(forwardInheritsSourceSettings(undefined, 'harness_a')).toBe(false)
  })

  it('ignores an unlinked or offline source Location and another Project', () => {
    const unlinked = makeLocation({
      id: 'unlinked',
      directory: '/work/clara',
      linked: false,
    })
    const online = makeLocation({ id: 'online', directory: '/work/other' })
    const project = makeProject([unlinked, online])
    const source = makeThread({
      projectID: 'project_other',
      harnessID: 'harness_a',
      directory: '/work/clara',
    })

    expect(resolveForwardLocation(project, source)?.id).toBe('online')
    expect(
      resolveForwardLocation(makeProject([makeLocation({ id: 'offline', online: false })]), source)
    ).toBeUndefined()
  })
})

describe('resolveSourceForwardTarget', () => {
  it('uses the source Project when the space still has a startable Location for it', () => {
    const main = makeLocation({ id: 'main', directory: '/work/clara' })
    const task = makeLocation({ id: 'task', directory: '/work/clara-task' })
    const sourceProject = makeProject([main, task], { id: 'project_source' })
    const otherProject = makeProject([makeLocation({ id: 'other' })], { id: 'project_other' })
    const space = makeSpace([otherProject, sourceProject])
    const source = makeThread({
      projectID: 'project_source',
      harnessID: 'harness_a',
      directory: '/work/clara-worktrees/feature',
    })

    const target = resolveSourceForwardTarget(space, source, (projectID) =>
      projectID === 'project_source' ? 'task' : null
    )

    expect(target?.project.id).toBe('project_source')
    expect(target?.location.id).toBe('task')
  })

  it('resolves a Project by directory when the source has no Project ID', () => {
    const location = makeLocation({ id: 'main', directory: '/work/clara' })
    const project = makeProject([location], { id: 'project_source' })
    const source = makeThread({ harnessID: 'harness_a', directory: '/work/clara' })

    expect(resolveSourceForwardTarget(makeSpace([project]), source)?.project.id).toBe(
      'project_source'
    )
  })

  it('returns no fallback when the source Project has no startable Location', () => {
    const offline = makeLocation({ id: 'offline', online: false })
    const project = makeProject([offline], { id: 'project_source' })
    const source = makeThread({
      projectID: 'project_source',
      harnessID: 'harness_a',
      directory: '/work/clara',
    })

    expect(resolveSourceForwardTarget(makeSpace([project]), source)).toBeUndefined()
    expect(resolveSourceForwardTarget(null, source)).toBeUndefined()
    expect(resolveSourceForwardTarget(makeSpace([project]), null)).toBeUndefined()
  })
})

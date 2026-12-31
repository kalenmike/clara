import { describe, expect, it } from 'vitest'
import type { ClaraProject, ClaraProjectLocation, ClaraThread } from '@clara/api-contract'
import { groupThreadsByProject } from './thread-project-groups'

function makeLocation(input: {
  id: string
  projectID: string
  harnessID?: string
  directory?: string
  label?: string
}): ClaraProjectLocation {
  const directory = input.directory ?? `/work/${input.id}`
  return {
    id: input.id,
    projectID: input.projectID,
    harnessID: input.harnessID ?? 'harness_a',
    harnessKind: 'test',
    harnessLabel: input.harnessID ?? 'harness_a',
    online: true,
    directory,
    canonical: directory,
    ...(input.label ? { label: input.label } : {}),
    harnessProjectIDs: [`harness-project-${input.id}`],
    linked: true,
  }
}

function makeProject(input: {
  id: string
  name?: string
  locations: ClaraProjectLocation[]
}): ClaraProject {
  return {
    id: input.id,
    spaceID: 'space_1',
    canonical: input.locations[0]?.canonical ?? '/work',
    ...(input.name ? { name: input.name } : {}),
    time: { created: 0, updated: 0 },
    locations: input.locations,
  }
}

function makeThread(input: {
  id: string
  updated?: number
  harnessID?: string
  directory?: string
  projectID?: string
  saved?: boolean
}): ClaraThread {
  return {
    id: input.id,
    harnessID: input.harnessID ?? 'harness_a',
    ...(input.projectID ? { projectID: input.projectID } : {}),
    ...(input.saved ? { saved: true } : {}),
    harnessProjectID: 'harness-project-1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: input.updated ?? 0 },
    location: { directory: input.directory ?? '/work/main' },
  }
}

describe('groupThreadsByProject', () => {
  it('groups by recorded project id and preserves thread order', () => {
    const alpha = makeProject({
      id: 'project_alpha',
      name: 'Alpha',
      locations: [makeLocation({ id: 'alpha_main', projectID: 'project_alpha' })],
    })
    const beta = makeProject({
      id: 'project_beta',
      name: 'Beta',
      locations: [makeLocation({ id: 'beta_main', projectID: 'project_beta' })],
    })
    const threads = [
      makeThread({ id: 'a1', projectID: 'project_alpha', updated: 5 }),
      makeThread({ id: 'b1', projectID: 'project_beta', updated: 4 }),
      makeThread({ id: 'a2', projectID: 'project_alpha', updated: 3 }),
    ]

    const groups = groupThreadsByProject(threads, [alpha, beta], [])

    expect(groups.map((group) => group.key)).toEqual(['project_alpha', 'project_beta'])
    expect(groups[0].label).toBe('Alpha')
    expect(groups[0].threads.map((thread) => thread.id)).toEqual(['a1', 'a2'])
    expect(groups[1].threads.map((thread) => thread.id)).toEqual(['b1'])
  })

  it('resolves a project through a location when the thread records none', () => {
    const alpha = makeProject({
      id: 'project_alpha',
      name: 'Alpha',
      locations: [
        makeLocation({
          id: 'alpha_main',
          projectID: 'project_alpha',
          harnessID: 'harness_a',
          directory: '/work/alpha',
        }),
      ],
    })
    const thread = makeThread({
      id: 'located',
      harnessID: 'harness_a',
      directory: '/work/alpha',
    })

    const groups = groupThreadsByProject([thread], [alpha], alpha.locations)

    expect(groups).toHaveLength(1)
    expect(groups[0].project).toBe(alpha)
    expect(groups[0].threads.map((item) => item.id)).toEqual(['located'])
  })
})

describe('groupThreadsByProject ordering and empty projects', () => {
  it('emits project groups in the order of the supplied projects', () => {
    const alpha = makeProject({
      id: 'project_alpha',
      name: 'Alpha',
      locations: [makeLocation({ id: 'alpha_main', projectID: 'project_alpha' })],
    })
    const beta = makeProject({
      id: 'project_beta',
      name: 'Beta',
      locations: [makeLocation({ id: 'beta_main', projectID: 'project_beta' })],
    })
    const threads = [
      makeThread({ id: 'b1', projectID: 'project_beta' }),
      makeThread({ id: 'a1', projectID: 'project_alpha' }),
    ]

    const groups = groupThreadsByProject(threads, [alpha, beta], [])

    expect(groups.map((group) => group.key)).toEqual(['project_alpha', 'project_beta'])
  })

  it('skips projects that hold no threads', () => {
    const alpha = makeProject({
      id: 'project_alpha',
      name: 'Alpha',
      locations: [makeLocation({ id: 'alpha_main', projectID: 'project_alpha' })],
    })
    const empty = makeProject({
      id: 'project_empty',
      name: 'Empty',
      locations: [makeLocation({ id: 'empty_main', projectID: 'project_empty' })],
    })
    const threads = [makeThread({ id: 'a1', projectID: 'project_alpha' })]

    const groups = groupThreadsByProject(threads, [alpha, empty], [])

    expect(groups.map((group) => group.key)).toEqual(['project_alpha'])
  })
})

describe('groupThreadsByProject unresolved threads', () => {
  it('appends unresolved threads as a trailing Other group', () => {
    const alpha = makeProject({
      id: 'project_alpha',
      name: 'Alpha',
      locations: [makeLocation({ id: 'alpha_main', projectID: 'project_alpha' })],
    })
    const threads = [
      makeThread({ id: 'orphan_1', projectID: 'project_missing' }),
      makeThread({ id: 'a1', projectID: 'project_alpha' }),
      makeThread({ id: 'orphan_2' }),
    ]

    const groups = groupThreadsByProject(threads, [alpha], [])

    expect(groups.map((group) => group.key)).toEqual(['project_alpha', 'other'])
    expect(groups[1].project).toBeNull()
    expect(groups[1].label).toBe('Other')
    expect(groups[1].threads.map((thread) => thread.id)).toEqual(['orphan_1', 'orphan_2'])
  })

  it('groups a saved thread under its stored project with no current locations', () => {
    const alpha = makeProject({
      id: 'project_alpha',
      name: 'Alpha',
      locations: [],
    })
    const saved = makeThread({
      id: 'saved',
      projectID: 'project_alpha',
      harnessID: 'removed_harness',
      saved: true,
    })

    const groups = groupThreadsByProject([saved], [alpha], [])

    expect(groups.map((group) => group.key)).toEqual(['project_alpha'])
    expect(groups[0].threads.map((thread) => thread.id)).toEqual(['saved'])
  })

  it('keeps a saved thread without a resolvable project in Other', () => {
    const alpha = makeProject({
      id: 'project_alpha',
      name: 'Alpha',
      locations: [],
    })
    const saved = makeThread({
      id: 'saved_orphan',
      harnessID: 'removed_harness',
      saved: true,
    })

    const groups = groupThreadsByProject([saved], [alpha], [])

    expect(groups.map((group) => group.key)).toEqual(['other'])
    expect(groups[0].project).toBeNull()
    expect(groups[0].threads.map((thread) => thread.id)).toEqual(['saved_orphan'])
  })

  it('does not mutate the input thread array', () => {
    const alpha = makeProject({
      id: 'project_alpha',
      name: 'Alpha',
      locations: [makeLocation({ id: 'alpha_main', projectID: 'project_alpha' })],
    })
    const threads = [
      makeThread({ id: 'a1', projectID: 'project_alpha' }),
      makeThread({ id: 'orphan', projectID: 'project_missing' }),
    ]
    const snapshot = threads.map((thread) => thread.id)

    groupThreadsByProject(threads, [alpha], [])

    expect(threads).toHaveLength(2)
    expect(threads.map((thread) => thread.id)).toEqual(snapshot)
    expect(alpha.locations).toHaveLength(1)
  })
})

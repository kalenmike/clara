import { describe, expect, it } from 'vitest'
import type {
  ClaraProject,
  ClaraProjectLocation,
  ClaraThread,
  ClaraSpace,
} from '@clara/api-contract'
import {
  directoryDisplayName,
  directoryMachineLabels,
  directoryStartableLocations,
  directoryVcsLabel,
  isLocationStartable,
  locationHarnessLabels,
  missingDirectoryRecoveryLocation,
  preferredDirectoryLocation,
  projectLabel,
  projectLocations,
  resolveSpaceLocationTarget,
  threadLocation,
  threadProjectLabel,
  spaceSpansHarnesses,
  uniqueLocationDirectories,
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

describe('uniqueLocationDirectories', () => {
  it('collapses the same directory across harnesses and keeps its candidates', () => {
    const opencode = makeLocation({
      id: 'opencode',
      harnessID: 'harness_o',
      directory: '/work/shared',
    })
    const claude = makeLocation({
      id: 'claude',
      harnessID: 'harness_c',
      directory: '/work/shared',
    })
    const other = makeLocation({
      id: 'other',
      harnessID: 'harness_o',
      directory: '/work/other',
    })

    const directories = uniqueLocationDirectories([opencode, claude, other], opencode.id)

    expect(directories.map((directory) => directory.key)).toEqual(['/work/shared', '/work/other'])
    expect(directories[0]?.locations.map((location) => location.id)).toEqual(['opencode', 'claude'])
    expect(directories[0]?.lastUsed?.id).toBe('opencode')
    expect(directories[1]?.lastUsed).toBeUndefined()
  })

  it('drops unlinked locations and ignores an unknown last-used location', () => {
    const unlinked = makeLocation({
      id: 'unlinked',
      harnessID: 'harness_a',
      linked: false,
    })
    const linked = makeLocation({ id: 'linked', harnessID: 'harness_a' })

    const directories = uniqueLocationDirectories([unlinked, linked], 'missing')

    expect(directories).toHaveLength(1)
    expect(directories[0]?.locations.map((location) => location.id)).toEqual(['linked'])
    expect(directories[0]?.lastUsed).toBeUndefined()
    expect(directories[0]?.preferred.id).toBe('linked')
  })

  it('keeps unlinked locations for the settings list', () => {
    const unlinked = makeLocation({
      id: 'unlinked',
      harnessID: 'harness_a',
      directory: '/work/shared',
      linked: false,
    })
    const linked = makeLocation({
      id: 'linked',
      harnessID: 'harness_b',
      directory: '/work/shared',
    })

    const directories = uniqueLocationDirectories([unlinked, linked], null, {
      includeUnlinked: true,
    })

    expect(directories).toHaveLength(1)
    expect(directories[0]?.locations.map((location) => location.id)).toEqual(['unlinked', 'linked'])
  })
})

describe('directoryStartableLocations', () => {
  it('keeps only online locations that can open the directory', () => {
    const opencode = makeLocation({
      id: 'opencode',
      harnessID: 'harness_o',
      directory: '/work/shared',
    })
    const claudeOffline = makeLocation({
      id: 'claude',
      harnessID: 'harness_c',
      directory: '/work/shared',
      online: false,
    })
    const elsewhere = makeLocation({
      id: 'elsewhere',
      harnessID: 'harness_o',
      directory: '/work/other',
    })

    expect(
      directoryStartableLocations(
        makeSpace([makeProject([opencode, claudeOffline, elsewhere])]),
        '/work/shared'
      )
    ).toEqual([opencode])
  })
})

describe('preferredDirectoryLocation', () => {
  const startableLocations = () => {
    const opencode = makeLocation({
      id: 'opencode',
      harnessID: 'harness_o',
      directory: '/work/shared',
    })
    const claude = makeLocation({
      id: 'claude',
      harnessID: 'harness_c',
      directory: '/work/shared',
    })
    return [opencode, claude]
  }

  it('uses the harness from the newest thread in the directory', () => {
    const [opencode, claude] = startableLocations()
    const directory = uniqueLocationDirectories([opencode!, claude!])[0]!

    const target = preferredDirectoryLocation(directory, [
      makeThread({
        id: 'older',
        updated: 10,
        harnessID: opencode!.harnessID,
        directory: '/work/shared',
      }),
      makeThread({
        id: 'newer',
        updated: 30,
        harnessID: claude!.harnessID,
        directory: '/work/shared',
      }),
    ])

    expect(target?.id).toBe('claude')
  })

  it('keeps the picker when the newest thread harness is offline', () => {
    const opencode = makeLocation({
      id: 'opencode',
      harnessID: 'harness_o',
      directory: '/work/shared',
    })
    const claudeOffline = makeLocation({
      id: 'claude',
      harnessID: 'harness_c',
      directory: '/work/shared',
      online: false,
    })
    const directory = uniqueLocationDirectories([opencode, claudeOffline])[0]!

    const target = preferredDirectoryLocation(directory, [
      makeThread({
        id: 'newer',
        updated: 30,
        harnessID: claudeOffline.harnessID,
        directory: '/work/shared',
      }),
    ])

    expect(target).toBeUndefined()
  })

  it('falls back to the remembered location when the directory has no threads', () => {
    const [opencode, claude] = startableLocations()
    const directory = uniqueLocationDirectories([opencode!, claude!], claude!.id)[0]!

    expect(preferredDirectoryLocation(directory, [])?.id).toBe('claude')
  })

  it('returns undefined without a thread history or remembered location', () => {
    const [opencode, claude] = startableLocations()
    const directory = uniqueLocationDirectories([opencode!, claude!])[0]!

    expect(preferredDirectoryLocation(directory, [])).toBeUndefined()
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

describe('directory display helpers', () => {
  it('uses the last path segment unless the location has a label', () => {
    const [labeled] = uniqueLocationDirectories([
      makeLocation({
        id: 'labeled',
        harnessID: 'harness-a',
        directory: '/work/client-app',
        label: 'Client app',
      }),
    ])
    const [unix] = uniqueLocationDirectories([
      makeLocation({ id: 'unix', harnessID: 'harness-a', directory: '/work/clara/' }),
    ])
    const [windows] = uniqueLocationDirectories([
      makeLocation({ id: 'windows', harnessID: 'harness-a', directory: 'C:\\work\\clara' }),
    ])
    const [root] = uniqueLocationDirectories([
      makeLocation({ id: 'root', harnessID: 'harness-a', directory: '/' }),
    ])

    expect(directoryDisplayName(labeled!)).toBe('Client app')
    expect(directoryDisplayName(unix!)).toBe('clara')
    expect(directoryDisplayName(windows!)).toBe('clara')
    expect(directoryDisplayName(root!)).toBe('/')
  })

  it('uses the project name only when the project has one directory', () => {
    const main = makeLocation({ id: 'main', harnessID: 'harness-a', directory: '/work/app' })
    const extra = makeLocation({ id: 'extra', harnessID: 'harness-a', directory: '/work/copy' })
    const single = { ...makeProject([main]), id: main.projectID, name: 'Renamed' }
    const [directory] = uniqueLocationDirectories([main])

    expect(directoryDisplayName(directory!, [single])).toBe('Renamed')
    expect(directoryDisplayName(directory!, [{ ...single, locations: [main, extra] }])).toBe('app')
  })

  it('uses a label from any harness in the directory', () => {
    const [directory] = uniqueLocationDirectories([
      makeLocation({ id: 'unlabeled', harnessID: 'harness-a', directory: '/work/app' }),
      makeLocation({
        id: 'labeled',
        harnessID: 'harness-b',
        directory: '/work/app',
        label: 'Shared app',
      }),
    ])

    expect(directoryDisplayName(directory!)).toBe('Shared app')
  })

  it('uppercases a reported VCS and ignores directories without one', () => {
    const [fromAnotherHarness] = uniqueLocationDirectories([
      makeLocation({ id: 'a', harnessID: 'harness-a', directory: '/work/app' }),
      makeLocation({
        id: 'b',
        harnessID: 'harness-b',
        directory: '/work/app',
        vcs: 'git',
      }),
    ])
    const [plain] = uniqueLocationDirectories([
      makeLocation({ id: 'plain', harnessID: 'harness-a', directory: '/work/plain' }),
    ])

    expect(directoryVcsLabel(fromAnotherHarness!)).toBe('GIT')
    expect(directoryVcsLabel(plain!)).toBeUndefined()
  })

  it('lists unique machines and falls back to harness labels without a host', () => {
    const [machines] = uniqueLocationDirectories([
      makeLocation({
        id: 'local',
        harnessID: 'harness-a',
        directory: '/work/app',
        harnessHost: { hostname: 'build-box', installMethod: 'local' },
      }),
      makeLocation({
        id: 'remote',
        harnessID: 'harness-b',
        directory: '/work/app',
        harnessHost: { hostname: 'prod', installMethod: 'ssh' },
      }),
      makeLocation({
        id: 'duplicate',
        harnessID: 'harness-c',
        directory: '/work/app',
        harnessHost: { hostname: 'build-box' },
      }),
    ])
    const [fallback] = uniqueLocationDirectories([
      makeLocation({
        id: 'opencode',
        harnessID: 'harness-a',
        directory: '/work/plain',
        harnessLabel: 'OpenCode',
      }),
      makeLocation({
        id: 'claude',
        harnessID: 'harness-b',
        directory: '/work/plain',
        harnessLabel: 'Claude',
      }),
    ])

    expect(directoryMachineLabels(machines!)).toEqual(['build-box', 'prod · SSH'])
    expect(directoryMachineLabels(fallback!)).toEqual(['OpenCode', 'Claude'])
  })
})

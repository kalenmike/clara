import { describe, expect, it } from 'vitest'
import type { ClaraProject, ClaraProjectWorkspace, ClaraSession } from '@clara/api-contract'
import {
  directoryDisplayName,
  directoryMachineLabels,
  directoryStartableWorkspaces,
  directoryVcsLabel,
  isWorkspaceStartable,
  preferredDirectoryWorkspace,
  projectSessionWorkspaces,
  projectSpansHarnesses,
  resolveProjectWorkspaceTarget,
  sessionDirectoryLabel,
  sessionWorkspace,
  uniqueWorkspaceDirectories,
  workspaceHarnessLabels,
} from './project-workspaces'

function makeWorkspace(input: {
  id: string
  harnessID: string
  harnessLabel?: string
  online?: boolean
  linked?: boolean
  label?: string
  directory?: string
  vcs?: string
  harnessHost?: ClaraProjectWorkspace['harnessHost']
}): ClaraProjectWorkspace {
  const directory = input.directory ?? `/work/${input.id}`
  return {
    id: input.id,
    harnessID: input.harnessID,
    harnessKind: 'test',
    harnessLabel: input.harnessLabel ?? input.harnessID,
    ...(input.harnessHost ? { harnessHost: input.harnessHost } : {}),
    online: input.online ?? true,
    active: false,
    directory,
    canonical: directory,
    ...(input.label ? { label: input.label } : {}),
    ...(input.vcs ? { vcs: input.vcs } : {}),
    projectIDs: [`harness-project-${input.id}`],
    linked: input.linked ?? true,
  }
}

function makeProject(workspaces: ClaraProjectWorkspace[]): ClaraProject {
  return {
    id: 'proj_1',
    time: { created: 0, updated: 0, active: 0 },
    workspaces,
  }
}

function makeSession(input: {
  id: string
  updated: number
  harnessID: string
  workspaceID?: string
  directory: string
}): ClaraSession {
  return {
    id: input.id,
    harnessID: input.harnessID,
    ...(input.workspaceID ? { workspaceID: input.workspaceID } : {}),
    projectID: 'project_1',
    model: { id: `model-${input.id}`, providerID: 'provider' },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: input.updated },
    location: { directory: input.directory },
  }
}

describe('projectSessionWorkspaces', () => {
  it('keeps linked workspaces across harnesses and drops unlinked ones', () => {
    const linkedOffline = makeWorkspace({ id: 'offline', harnessID: 'harness_b', online: false })
    const unlinked = makeWorkspace({ id: 'unlinked', harnessID: 'harness_c', linked: false })
    const linkedOnline = makeWorkspace({ id: 'online', harnessID: 'harness_a' })

    expect(
      projectSessionWorkspaces(makeProject([linkedOffline, unlinked, linkedOnline])).map(
        (workspace) => workspace.id
      )
    ).toEqual(['offline', 'online'])
  })
})

describe('sessionWorkspace', () => {
  const workspaces = () => [
    makeWorkspace({ id: 'main', harnessID: 'harness_a', directory: '/work/clara' }),
    makeWorkspace({ id: 'task', harnessID: 'harness_a', directory: '/work/clara-task' }),
    makeWorkspace({ id: 'other', harnessID: 'harness_b', directory: '/work/other' }),
  ]

  it('prefers the workspace id recorded on the session', () => {
    const session = makeSession({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      workspaceID: 'task',
      directory: '/work/clara-task',
    })

    expect(sessionWorkspace(session, workspaces())?.id).toBe('task')
  })

  it('matches the harness and directory when the workspace id is missing', () => {
    const session = makeSession({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: '/work/clara-task/',
    })

    expect(sessionWorkspace(session, workspaces())?.id).toBe('task')
  })

  it('falls back to the harness so older payloads still get a label', () => {
    const session = makeSession({
      id: 'one',
      updated: 10,
      harnessID: 'harness_b',
      directory: '/work/unknown',
    })

    expect(sessionWorkspace(session, workspaces())?.id).toBe('other')
  })

  it('returns undefined when no workspace belongs to the harness', () => {
    const session = makeSession({
      id: 'one',
      updated: 10,
      harnessID: 'harness_c',
      directory: '/work/clara',
    })

    expect(sessionWorkspace(session, workspaces())).toBeUndefined()
  })
})

describe('sessionDirectoryLabel', () => {
  const workspaces = () => [
    makeWorkspace({
      id: 'labeled',
      harnessID: 'harness_a',
      directory: '/work/doggyfood',
      label: 'Dog food',
    }),
    makeWorkspace({ id: 'plain', harnessID: 'harness_a', directory: '/work/plain-app' }),
  ]

  it('uses the workspace label when the session resolves to a workspace', () => {
    const session = makeSession({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      workspaceID: 'labeled',
      directory: '/work/doggyfood',
    })

    expect(sessionDirectoryLabel(session, workspaces())).toBe('Dog food')
  })

  it('matches a workspace by canonical directory when its id is missing', () => {
    const session = makeSession({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: '/work/plain-app/',
    })

    expect(sessionDirectoryLabel(session, workspaces())).toBe('plain-app')
  })

  it('falls back to the folder name without a matching workspace', () => {
    const session = makeSession({
      id: 'one',
      updated: 10,
      harnessID: 'harness_b',
      directory: '/work/other-app',
    })

    expect(sessionDirectoryLabel(session, workspaces())).toBe('other-app')
  })

  it('normalizes a Windows folder name', () => {
    const session = makeSession({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: 'C:\\work\\doggyfood',
    })

    expect(sessionDirectoryLabel(session, workspaces())).toBe('doggyfood')
  })

  it('returns undefined while a draft has no directory yet', () => {
    const session = makeSession({
      id: 'one',
      updated: 10,
      harnessID: 'harness_a',
      directory: '   ',
    })

    expect(sessionDirectoryLabel(session, workspaces())).toBeUndefined()
  })
})

describe('uniqueWorkspaceDirectories', () => {
  it('collapses the same directory across harnesses and keeps its candidates', () => {
    const opencode = makeWorkspace({
      id: 'opencode',
      harnessID: 'harness_o',
      directory: '/work/shared',
    })
    const claude = makeWorkspace({
      id: 'claude',
      harnessID: 'harness_c',
      directory: '/work/shared',
    })
    const other = makeWorkspace({ id: 'other', harnessID: 'harness_o', directory: '/work/other' })

    const directories = uniqueWorkspaceDirectories([opencode, claude, other], opencode.id)

    expect(directories.map((directory) => directory.key)).toEqual(['/work/shared', '/work/other'])
    expect(directories[0]?.workspaces.map((workspace) => workspace.id)).toEqual([
      'opencode',
      'claude',
    ])
    expect(directories[0]?.lastUsed?.id).toBe('opencode')
    expect(directories[1]?.lastUsed).toBeUndefined()
  })

  it('drops unlinked workspaces and ignores an unknown last-used workspace', () => {
    const unlinked = makeWorkspace({
      id: 'unlinked',
      harnessID: 'harness_a',
      linked: false,
    })
    const linked = makeWorkspace({ id: 'linked', harnessID: 'harness_a' })

    const directories = uniqueWorkspaceDirectories([unlinked, linked], 'missing')

    expect(directories).toHaveLength(1)
    expect(directories[0]?.workspaces.map((workspace) => workspace.id)).toEqual(['linked'])
    expect(directories[0]?.lastUsed).toBeUndefined()
    expect(directories[0]?.preferred.id).toBe('linked')
  })

  it('keeps unlinked workspaces for the settings list', () => {
    const unlinked = makeWorkspace({
      id: 'unlinked',
      harnessID: 'harness_a',
      directory: '/work/shared',
      linked: false,
    })
    const linked = makeWorkspace({
      id: 'linked',
      harnessID: 'harness_b',
      directory: '/work/shared',
    })

    const directories = uniqueWorkspaceDirectories([unlinked, linked], null, {
      includeUnlinked: true,
    })

    expect(directories).toHaveLength(1)
    expect(directories[0]?.workspaces.map((workspace) => workspace.id)).toEqual([
      'unlinked',
      'linked',
    ])
  })
})

describe('directoryStartableWorkspaces', () => {
  it('keeps only online workspaces that can open the directory', () => {
    const opencode = makeWorkspace({
      id: 'opencode',
      harnessID: 'harness_o',
      directory: '/work/shared',
    })
    const claudeOffline = makeWorkspace({
      id: 'claude',
      harnessID: 'harness_c',
      directory: '/work/shared',
      online: false,
    })
    const elsewhere = makeWorkspace({
      id: 'elsewhere',
      harnessID: 'harness_o',
      directory: '/work/other',
    })

    expect(
      directoryStartableWorkspaces(
        makeProject([opencode, claudeOffline, elsewhere]),
        '/work/shared'
      )
    ).toEqual([opencode])
  })
})

describe('preferredDirectoryWorkspace', () => {
  const startableWorkspaces = () => {
    const opencode = makeWorkspace({
      id: 'opencode',
      harnessID: 'harness_o',
      directory: '/work/shared',
    })
    const claude = makeWorkspace({
      id: 'claude',
      harnessID: 'harness_c',
      directory: '/work/shared',
    })
    return [opencode, claude]
  }

  it('uses the harness from the newest session in the directory', () => {
    const [opencode, claude] = startableWorkspaces()
    const directory = uniqueWorkspaceDirectories([opencode, claude])[0]!

    const target = preferredDirectoryWorkspace(directory, [
      makeSession({
        id: 'older',
        updated: 10,
        harnessID: opencode!.harnessID,
        workspaceID: opencode!.id,
        directory: '/work/shared',
      }),
      makeSession({
        id: 'newer',
        updated: 30,
        harnessID: claude!.harnessID,
        workspaceID: claude!.id,
        directory: '/work/shared',
      }),
    ])

    expect(target?.id).toBe('claude')
  })

  it('keeps the picker when the newest session harness is offline', () => {
    const opencode = makeWorkspace({
      id: 'opencode',
      harnessID: 'harness_o',
      directory: '/work/shared',
    })
    const claudeOffline = makeWorkspace({
      id: 'claude',
      harnessID: 'harness_c',
      directory: '/work/shared',
      online: false,
    })
    const directory = uniqueWorkspaceDirectories([opencode, claudeOffline])[0]!

    const target = preferredDirectoryWorkspace(directory, [
      makeSession({
        id: 'newer',
        updated: 30,
        harnessID: claudeOffline.harnessID,
        workspaceID: claudeOffline.id,
        directory: '/work/shared',
      }),
    ])

    expect(target).toBeUndefined()
  })

  it('falls back to the remembered workspace when the directory has no sessions', () => {
    const [opencode, claude] = startableWorkspaces()
    const directory = uniqueWorkspaceDirectories([opencode!, claude!], claude!.id)[0]!

    expect(preferredDirectoryWorkspace(directory, [])?.id).toBe('claude')
  })

  it('returns undefined without a session history or remembered workspace', () => {
    const [opencode, claude] = startableWorkspaces()
    const directory = uniqueWorkspaceDirectories([opencode!, claude!])[0]!

    expect(preferredDirectoryWorkspace(directory, [])).toBeUndefined()
  })
})

describe('resolveProjectWorkspaceTarget', () => {
  it('prefers the workspace last used for the project', () => {
    const first = makeWorkspace({ id: 'first', harnessID: 'harness_a' })
    const second = makeWorkspace({ id: 'second', harnessID: 'harness_a' })
    const project = makeProject([first, second])

    const target = resolveProjectWorkspaceTarget(project, second.id)

    expect(target.workspace?.id).toBe('second')
    expect(target.startable).toBe(true)
  })

  it('prefers the first online workspace when nothing was used before', () => {
    const offline = makeWorkspace({ id: 'offline', harnessID: 'harness_a', online: false })
    const online = makeWorkspace({ id: 'online', harnessID: 'harness_a' })
    const project = makeProject([offline, online])

    const target = resolveProjectWorkspaceTarget(project, null)

    expect(target.workspace?.id).toBe('online')
    expect(target.startable).toBe(true)
  })

  it('returns the first linked workspace but marks it unstartable when all are offline', () => {
    const first = makeWorkspace({ id: 'first', harnessID: 'harness_a', online: false })
    const second = makeWorkspace({ id: 'second', harnessID: 'harness_b', online: false })
    const project = makeProject([first, second])

    const target = resolveProjectWorkspaceTarget(project, null)

    expect(target.workspace?.id).toBe('first')
    expect(target.startable).toBe(false)
    expect(isWorkspaceStartable(first)).toBe(false)
  })

  it('selects a workspace on the requested harness without crossing harnesses', () => {
    const harnessA = makeWorkspace({ id: 'a', harnessID: 'harness_a' })
    const harnessB = makeWorkspace({ id: 'b', harnessID: 'harness_b' })
    const project = makeProject([harnessA, harnessB])

    expect(resolveProjectWorkspaceTarget(project, harnessB.id).workspace?.id).toBe('b')

    const moved = resolveProjectWorkspaceTarget(project, harnessB.id, { harnessID: 'harness_a' })
    expect(moved.workspace?.id).toBe('a')
    expect(moved.workspace?.harnessID).toBe('harness_a')
  })

  it('returns no target when the requested harness has no linked workspace', () => {
    const project = makeProject([makeWorkspace({ id: 'a', harnessID: 'harness_a' })])

    const target = resolveProjectWorkspaceTarget(project, null, { harnessID: 'harness_missing' })

    expect(target.workspace).toBeNull()
    expect(target.startable).toBe(false)
  })
})

describe('project helpers', () => {
  it('detects projects that span harnesses', () => {
    const single = makeProject([
      makeWorkspace({ id: 'a', harnessID: 'harness_a' }),
      makeWorkspace({ id: 'b', harnessID: 'harness_a' }),
    ])
    const mixed = makeProject([
      makeWorkspace({ id: 'a', harnessID: 'harness_a' }),
      makeWorkspace({ id: 'b', harnessID: 'harness_b' }),
    ])

    expect(projectSpansHarnesses(single)).toBe(false)
    expect(projectSpansHarnesses(mixed)).toBe(true)
  })

  it('adds a short harness id only when labels collide across harnesses', () => {
    const workspaces = [
      makeWorkspace({ id: 'a1', harnessID: 'harness-aaa111', harnessLabel: 'OpenCode' }),
      makeWorkspace({ id: 'a2', harnessID: 'harness-aaa111', harnessLabel: 'OpenCode' }),
      makeWorkspace({ id: 'b1', harnessID: 'harness-bbb222', harnessLabel: 'OpenCode' }),
      makeWorkspace({ id: 'c1', harnessID: 'harness-ccc333', harnessLabel: 'Claude' }),
    ]

    const labels = workspaceHarnessLabels(workspaces)

    expect(labels.get('a1')).toBe('OpenCode (aaa111)')
    expect(labels.get('a2')).toBe('OpenCode (aaa111)')
    expect(labels.get('b1')).toBe('OpenCode (bbb222)')
    expect(labels.get('c1')).toBe('Claude')
  })

  it('uses the reported host to tell identical harness labels apart', () => {
    const workspaces = [
      makeWorkspace({
        id: 'local',
        harnessID: 'harness-aaa111',
        harnessLabel: 'OpenCode',
        harnessHost: { hostname: 'build-box', installMethod: 'local' },
      }),
      makeWorkspace({
        id: 'remote',
        harnessID: 'harness-bbb222',
        harnessLabel: 'OpenCode',
        harnessHost: { hostname: 'prod', installMethod: 'ssh' },
      }),
    ]

    const labels = workspaceHarnessLabels(workspaces)

    expect(labels.get('local')).toBe('OpenCode · build-box')
    expect(labels.get('remote')).toBe('OpenCode · prod · SSH')
  })
})

describe('directory display helpers', () => {
  it('uses the last path segment unless the workspace has a label', () => {
    const [labeled] = uniqueWorkspaceDirectories([
      makeWorkspace({
        id: 'labeled',
        harnessID: 'harness-a',
        directory: '/work/client-app',
        label: 'Client app',
      }),
    ])
    const [unix] = uniqueWorkspaceDirectories([
      makeWorkspace({ id: 'unix', harnessID: 'harness-a', directory: '/work/clara/' }),
    ])
    const [windows] = uniqueWorkspaceDirectories([
      makeWorkspace({ id: 'windows', harnessID: 'harness-a', directory: 'C:\\work\\clara' }),
    ])
    const [root] = uniqueWorkspaceDirectories([
      makeWorkspace({ id: 'root', harnessID: 'harness-a', directory: '/' }),
    ])

    expect(directoryDisplayName(labeled)).toBe('Client app')
    expect(directoryDisplayName(unix)).toBe('clara')
    expect(directoryDisplayName(windows)).toBe('clara')
    expect(directoryDisplayName(root)).toBe('/')
  })

  it('uses a label from any harness in the directory', () => {
    const [directory] = uniqueWorkspaceDirectories([
      makeWorkspace({ id: 'unlabeled', harnessID: 'harness-a', directory: '/work/app' }),
      makeWorkspace({
        id: 'labeled',
        harnessID: 'harness-b',
        directory: '/work/app',
        label: 'Shared app',
      }),
    ])

    expect(directoryDisplayName(directory!)).toBe('Shared app')
  })

  it('uppercases a reported VCS and ignores directories without one', () => {
    const [fromAnotherHarness] = uniqueWorkspaceDirectories([
      makeWorkspace({ id: 'a', harnessID: 'harness-a', directory: '/work/app' }),
      makeWorkspace({ id: 'b', harnessID: 'harness-b', directory: '/work/app', vcs: 'git' }),
    ])
    const [plain] = uniqueWorkspaceDirectories([
      makeWorkspace({ id: 'plain', harnessID: 'harness-a', directory: '/work/plain' }),
    ])

    expect(directoryVcsLabel(fromAnotherHarness)).toBe('GIT')
    expect(directoryVcsLabel(plain)).toBeUndefined()
  })

  it('lists unique machines and falls back to harness labels without a host', () => {
    const [machines] = uniqueWorkspaceDirectories([
      makeWorkspace({
        id: 'local',
        harnessID: 'harness-a',
        directory: '/work/app',
        harnessHost: { hostname: 'build-box', installMethod: 'local' },
      }),
      makeWorkspace({
        id: 'remote',
        harnessID: 'harness-b',
        directory: '/work/app',
        harnessHost: { hostname: 'prod', installMethod: 'ssh' },
      }),
      makeWorkspace({
        id: 'duplicate',
        harnessID: 'harness-c',
        directory: '/work/app',
        harnessHost: { hostname: 'build-box' },
      }),
    ])
    const [fallback] = uniqueWorkspaceDirectories([
      makeWorkspace({
        id: 'opencode',
        harnessID: 'harness-a',
        directory: '/work/plain',
        harnessLabel: 'OpenCode',
      }),
      makeWorkspace({
        id: 'claude',
        harnessID: 'harness-b',
        directory: '/work/plain',
        harnessLabel: 'Claude',
      }),
    ])

    expect(directoryMachineLabels(machines)).toEqual(['build-box', 'prod · SSH'])
    expect(directoryMachineLabels(fallback)).toEqual(['OpenCode', 'Claude'])
  })
})

import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
  ClaraThread,
} from '@clara/api-contract'
import { MoveThreadDialog, moveLocationOptions } from '@/components/chat/move-thread-dialog'

const moveMock = vi.hoisted(() => ({
  mutate: vi.fn(),
  isPending: false,
}))

vi.mock('@/features/threads/use-move-thread', () => ({
  useMoveThread: () => moveMock,
}))

vi.mock('@clara/ui/components/dialog', () => ({
  Dialog: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
    open === false ? null : <>{children}</>,
  DialogContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
}))

function makeLocation(input: Partial<ClaraProjectLocation> & { id: string }): ClaraProjectLocation {
  const directory = input.directory ?? `/work/${input.id}`
  return {
    id: input.id,
    projectID: input.projectID ?? 'project-1',
    harnessID: input.harnessID ?? 'harness-1',
    harnessKind: 'opencode',
    harnessLabel: 'Laptop',
    online: input.online ?? true,
    directory,
    canonical: input.canonical ?? directory,
    ...(input.label ? { label: input.label } : {}),
    harnessProjectIDs: [],
    linked: input.linked ?? true,
  }
}

function makeProject(locations: ClaraProjectLocation[], id = 'project-1'): ClaraProject {
  return {
    id,
    spaceID: 'space-1',
    canonical: locations[0]?.canonical ?? '/work',
    time: { created: 0, updated: 0 },
    locations,
  }
}

function makeSpace(projects: ClaraProject[]): ClaraSpace {
  return {
    id: 'space-1',
    time: { created: 0, updated: 0, active: 0 },
    projects,
  }
}

function makeThread(
  input: {
    directory?: string
    projectID?: string | null
    harnessID?: string | null
  } = {}
): ClaraThread {
  const projectID = input.projectID === undefined ? 'project-1' : input.projectID
  const harnessID = input.harnessID === undefined ? 'harness-1' : input.harnessID
  return {
    id: 'thread-1',
    title: 'Fix the build',
    ...(harnessID ? { harnessID } : {}),
    ...(projectID ? { projectID } : {}),
    harnessProjectID: 'harness-project-1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: 0 },
    location: { directory: input.directory ?? '/work/main' },
  }
}

function buttonOpeningTag(html: string, label: string): string {
  const buttons = html.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? []
  const match = buttons.find((button) => button.includes(label))
  expect(match).toBeDefined()
  const markup = match ?? ''
  return markup.slice(0, markup.indexOf('>') + 1)
}

function buttonIsDisabled(html: string, label: string): boolean {
  return /\sdisabled(?:="")?(?=[\s>])/.test(buttonOpeningTag(html, label))
}

function renderDialog(input: {
  open?: boolean
  thread?: ClaraThread | null
  space?: ClaraSpace | null
  loading?: boolean
  pending?: boolean
}): string {
  moveMock.isPending = input.pending ?? false
  return renderToStaticMarkup(
    <MoveThreadDialog
      open={input.open ?? true}
      thread={input.thread === undefined ? makeThread() : input.thread}
      space={input.space}
      loading={input.loading ?? false}
      onOpenChange={vi.fn()}
    />
  )
}

beforeEach(() => {
  moveMock.mutate.mockReset()
  moveMock.isPending = false
})

describe('moveLocationOptions', () => {
  it('keeps only locations on the thread project and harness', () => {
    const space = makeSpace([
      makeProject([
        makeLocation({ id: 'main', label: 'Main app', directory: '/work/main' }),
        makeLocation({
          id: 'task',
          label: 'Task worktree',
          directory: '/work/task',
        }),
        makeLocation({
          id: 'other-harness',
          harnessID: 'harness-2',
          directory: '/work/other-harness',
        }),
        makeLocation({
          id: 'mismatched-project',
          projectID: 'project-2',
          directory: '/work/mismatched-project',
        }),
      ]),
      makeProject(
        [
          makeLocation({
            id: 'other-project',
            projectID: 'project-2',
            directory: '/work/other-project',
          }),
        ],
        'project-2'
      ),
    ])

    const options = moveLocationOptions(makeThread({ directory: '/work/main' }), space)

    expect(options.project?.id).toBe('project-1')
    expect(options.candidates.map((candidate) => candidate.id)).toEqual(['main', 'task'])
    expect(options.candidates[0]).toMatchObject({
      current: true,
      selectable: false,
      statusText: 'Current · Online',
    })
    expect(options.candidates[1]).toMatchObject({
      current: false,
      selectable: true,
      statusText: 'Online',
    })
  })

  it('matches the current directory against both canonical and directory paths', () => {
    const space = makeSpace([
      makeProject([
        makeLocation({
          id: 'main',
          directory: '/work/main',
          canonical: '/work/main-real',
        }),
        makeLocation({ id: 'task', directory: '/work/task' }),
      ]),
    ])

    const options = moveLocationOptions(makeThread({ directory: '/work/main-real/' }), space)

    expect(options.candidates[0]).toMatchObject({
      current: true,
      selectable: false,
      statusText: 'Current · Online',
    })
    expect(options.candidates[1]?.selectable).toBe(true)
  })

  it('marks offline and unlinked locations as disabled with clear status text', () => {
    const space = makeSpace([
      makeProject([
        makeLocation({ id: 'available', label: 'Available', directory: '/work/available' }),
        makeLocation({ id: 'offline', online: false, label: 'Offline row' }),
        makeLocation({ id: 'unlinked', linked: false, label: 'Unlinked row' }),
        makeLocation({
          id: 'unlinked-offline',
          linked: false,
          online: false,
          label: 'Unlinked offline row',
        }),
      ]),
    ])

    const options = moveLocationOptions(makeThread(), space)
    const byID = new Map(options.candidates.map((candidate) => [candidate.id, candidate]))

    expect(byID.get('available')).toMatchObject({ selectable: true, statusText: 'Online' })
    expect(byID.get('offline')).toMatchObject({
      selectable: false,
      online: false,
      statusText: 'Offline',
    })
    expect(byID.get('unlinked')).toMatchObject({
      selectable: false,
      linked: false,
      statusText: 'Not linked · Online',
    })
    expect(byID.get('unlinked-offline')).toMatchObject({
      selectable: false,
      statusText: 'Not linked · Offline',
    })
  })

  it('keeps an unregistered current directory visible while allowing registered moves', () => {
    const space = makeSpace([
      makeProject([
        makeLocation({ id: 'main', label: 'Main app', directory: '/work/main' }),
        makeLocation({ id: 'task', label: 'Task worktree', directory: '/work/task' }),
      ]),
    ])

    const options = moveLocationOptions(makeThread({ directory: '/work/removed-worktree' }), space)

    expect(options.current).toEqual({
      directory: '/work/removed-worktree',
      label: 'removed-worktree',
      registered: false,
      online: false,
      statusText: 'Current · Unavailable',
    })
    expect(options.candidates.every((candidate) => candidate.selectable)).toBe(true)
  })

  it('returns no candidates without a matching project and harness', () => {
    const space = makeSpace([makeProject([makeLocation({ id: 'main', label: 'Main app' })])])

    const noProject = moveLocationOptions(makeThread({ projectID: null }), space)
    const noHarness = moveLocationOptions(makeThread({ harnessID: null }), space)

    expect(noProject.project).toBeNull()
    expect(noProject.candidates).toEqual([])
    expect(noHarness.project?.id).toBe('project-1')
    expect(noHarness.candidates).toEqual([])
  })
})

describe('MoveThreadDialog', () => {
  const locations = [
    makeLocation({ id: 'main', label: 'Main app', directory: '/work/main' }),
    makeLocation({ id: 'task', label: 'Task worktree', directory: '/work/task' }),
    makeLocation({
      id: 'offline',
      label: 'Offline row',
      directory: '/work/offline',
      online: false,
    }),
    makeLocation({
      id: 'unlinked',
      label: 'Unlinked row',
      directory: '/work/unlinked',
      linked: false,
    }),
  ]

  it('lists locations with online status and disables the current, offline, and unlinked rows', () => {
    const html = renderDialog({
      thread: makeThread({ directory: '/work/main' }),
      space: makeSpace([makeProject(locations)]),
    })

    expect(html).toContain('Move location')
    expect(html).toContain('Current location')
    expect(html).toContain('Current · Online')
    expect(html).toContain('Not linked · Online')
    expect(html).toContain('Offline')
    expect(buttonIsDisabled(html, 'Main app')).toBe(true)
    expect(buttonIsDisabled(html, 'Offline row')).toBe(true)
    expect(buttonIsDisabled(html, 'Unlinked row')).toBe(true)
    expect(buttonIsDisabled(html, 'Task worktree')).toBe(false)
    expect(buttonIsDisabled(html, 'Move')).toBe(true)
    expect(buttonIsDisabled(html, 'Cancel')).toBe(false)
  })

  it('shows an unregistered current path as unavailable and still offers project locations', () => {
    const html = renderDialog({
      thread: makeThread({ directory: '/work/removed-worktree' }),
      space: makeSpace([
        makeProject([
          makeLocation({ id: 'main', label: 'Main app', directory: '/work/main' }),
          makeLocation({ id: 'task', label: 'Task worktree', directory: '/work/task' }),
        ]),
      ]),
    })

    expect(html).toContain('/work/removed-worktree')
    expect(html).toContain('Current · Unavailable')
    expect(buttonIsDisabled(html, 'Main app')).toBe(false)
    expect(buttonIsDisabled(html, 'Task worktree')).toBe(false)
  })

  it('explains when no project location on the thread harness is available', () => {
    const html = renderDialog({
      thread: makeThread({ directory: '/work/main' }),
      space: null,
    })

    expect(html).toContain('No project location on this thread’s harness is available')
    expect(html).toContain('/work/main')
  })

  it('explains when only the current location is registered', () => {
    const html = renderDialog({
      thread: makeThread({ directory: '/work/main' }),
      space: makeSpace([
        makeProject([makeLocation({ id: 'main', label: 'Main app', directory: '/work/main' })]),
      ]),
    })

    expect(html).toContain('No project location on this thread’s harness is available to move to')
    expect(buttonIsDisabled(html, 'Main app')).toBe(true)
  })

  it('disables cancel and move while a move is pending', () => {
    const html = renderDialog({
      thread: makeThread({ directory: '/work/main' }),
      space: makeSpace([makeProject(locations)]),
      pending: true,
    })

    expect(buttonIsDisabled(html, 'Cancel')).toBe(true)
    expect(buttonIsDisabled(html, 'Move')).toBe(true)
    expect(buttonIsDisabled(html, 'Task worktree')).toBe(true)
  })

  it('stays closed when open is false', () => {
    expect(
      renderDialog({
        open: false,
        thread: makeThread(),
        space: makeSpace([makeProject(locations)]),
      })
    ).toBe('')
  })
})

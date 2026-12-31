import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraSpace, ClaraThread } from '@clara/api-contract'
import { Sidebar, SidebarContent } from '@/components/layout/sidebar'
import { threadFilterFromProjectFilter, type ThreadFilter } from '@/features/threads/thread-filter'
import type { ThreadProjectGroup } from '@/features/threads/thread-project-groups'

const sidebarState = vi.hoisted(() => ({
  spaces: [] as ClaraSpace[],
  threads: [] as ClaraThread[],
  archivedThreads: [] as ClaraThread[],
  activeThreads: {} as Record<string, unknown>,
  openSections: {
    spaces: false,
    attention: false,
    working: false,
    drafts: false,
    snoozed: false,
    archived: false,
  },
  threadFilter: null as ThreadFilter | null,
  groupByProject: false,
  threadListCalls: [] as Array<{ spaceID: string | null; search: string; enabled: boolean }>,
  archivedListCalls: [] as Array<{ spaceID: string | null; search: string; enabled: boolean }>,
}))

function makeSpace(): ClaraSpace {
  return {
    id: 'space-1',
    time: { created: 0, updated: 0, active: 0 },
    projects: [
      {
        id: 'project-1',
        spaceID: 'space-1',
        canonical: '/work/one',
        time: { created: 0, updated: 0 },
        locations: [],
      },
    ],
  }
}

function makeSavedThread(input: { id: string; projectID?: string; spaceID?: string }): ClaraThread {
  return {
    id: input.id,
    title: 'Recovered thread',
    ...(input.spaceID ? { spaceID: input.spaceID } : {}),
    ...(input.projectID ? { projectID: input.projectID } : {}),
    saved: true,
    history: { source: 'log', status: 'ready' },
    harnessProjectID: 'harness-project-1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: 0 },
    location: { directory: '/work/one' },
  }
}

/** The outer HTML of the div marked by an attribute, using div depth to find its close. */
function divContaining(html: string, attribute: string): string | null {
  const markerIndex = html.indexOf(attribute)
  if (markerIndex < 0) return null
  const openingStart = html.lastIndexOf('<div', markerIndex)
  if (openingStart < 0) return null
  const tags = /<(\/?)div\b[^>]*>/g
  tags.lastIndex = openingStart
  let depth = 0
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    depth += match[1] ? -1 : 1
    if (depth === 0) return html.slice(openingStart, match.index + match[0].length)
  }
  return null
}

beforeEach(() => {
  sidebarState.spaces = []
  sidebarState.threads = []
  sidebarState.archivedThreads = []
  sidebarState.activeThreads = {}
  sidebarState.openSections = {
    spaces: false,
    attention: false,
    working: false,
    drafts: false,
    snoozed: false,
    archived: false,
  }
  sidebarState.threadFilter = null
  sidebarState.groupByProject = false
  sidebarState.threadListCalls = []
  sidebarState.archivedListCalls = []
})

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ relayStatus: 'offline' }),
}))

vi.mock('@/lib/storage', () => ({
  ACTIVE_SPACE_LIMIT: 5,
  SIDEBAR_WIDTH_MAX: 480,
  SIDEBAR_WIDTH_MIN: 208,
  readGroupThreadsByProject: () => sidebarState.groupByProject,
  readLastSpace: () => null,
  readSidebarSections: () => ({ ...sidebarState.openSections }),
  saveGroupThreadsByProject: vi.fn(),
  saveLastSpace: vi.fn(),
  saveSidebarSections: vi.fn(),
}))

const paneState = vi.hoisted(() => ({ open: true }))

vi.mock('@/components/layout/sidebar-width', () => ({
  useSidebarWidthState: () => ({
    width: 288,
    dragging: false,
    handleProps: {},
    open: paneState.open,
    toggle: vi.fn(),
  }),
}))

vi.mock('@/components/layout/sidebar-nav', () => ({
  visibleSidebarNavItems: () => [],
  isSidebarNavItemActive: () => false,
}))

vi.mock('@/components/layout/harness-banner-state', () => ({
  spaceHarnessBanners: () => ({ offline: false, outdatedCount: 0 }),
}))

vi.mock('@/components/layout/connection-health', () => ({
  ConnectionHealth: () => <div data-stub="connection-health" />,
}))

vi.mock('@/components/brand/clara-mark', () => ({
  ClaraMark: () => <div data-stub="clara-mark" />,
}))

vi.mock('@/components/brand/clara-wordmark', () => ({
  ClaraWordmark: () => <span>Clara</span>,
}))

vi.mock('@/components/layout/thread-filter-button', () => ({
  ThreadFilterButton: ({ active }: { active: boolean }) => (
    <div data-stub="thread-filter-button" data-active={active ? 'true' : 'false'} />
  ),
}))

vi.mock('@/components/layout/thread-filter-dialog', () => ({
  ThreadFilterDialog: () => null,
}))

vi.mock('@/components/layout/sidebar-archived-today-divider', () => ({
  SidebarArchivedTodayDivider: () => <div data-stub="archived-divider" />,
}))

vi.mock('@/components/layout/sidebar-empty-state', () => ({
  SidebarSectionEmptyState: () => <div data-stub="empty-state" />,
}))

vi.mock('@/components/layout/sidebar-project-group', () => ({
  SidebarProjectGroup: ({
    group,
    children,
  }: {
    group: ThreadProjectGroup
    children: ReactNode
  }) => <div data-group-key={group.key}>{children}</div>,
}))

vi.mock('@/components/layout/sidebar-thread-row', () => ({
  SidebarThreadRow: ({ thread }: { thread: ClaraThread }) => (
    <div
      data-stub="thread-row"
      data-thread-id={thread.id}
      data-saved={thread.saved ? 'true' : undefined}
    />
  ),
}))

vi.mock('@/components/layout/sidebar-thread-search', () => ({
  SidebarThreadSearch: () => <div data-stub="thread-search" />,
}))

vi.mock('@/components/spaces/add-space-dialog', () => ({
  AddSpaceDialog: () => null,
}))

vi.mock('@/components/spaces/active-spaces-section', () => ({
  ActiveSpacesSection: () => <div data-stub="spaces" />,
}))

vi.mock('@/components/spaces/space-selector-dialog', () => ({
  SpaceSelectorDialog: () => null,
}))

vi.mock('@/components/master-control/master-control', () => ({
  MasterControlButton: () => null,
}))

vi.mock('@/components/threads/thread-action-dialog', () => ({
  ThreadActionDialog: () => null,
}))

vi.mock('@/features/chat/use-permissions', () => ({
  useLocationPendingPermissions: () => ({ requests: [] }),
}))

vi.mock('@/features/shortcuts/thread-list-focus', () => ({
  subscribeThreadListFocus: () => () => undefined,
  takeThreadListFocusRequest: () => false,
  threadListFocusOrder: () => [],
}))

vi.mock('@/features/running/running-tools', () => ({
  countRunningCommands: () => 0,
}))

vi.mock('@/features/running/use-local-machine', () => ({
  useLocalMachine: () => ({ status: 'unavailable', hostname: '' }),
}))

vi.mock('@/features/running/use-running-tools', () => ({
  useRunningTools: () => ({ data: undefined }),
}))

vi.mock('@/features/spaces/active-spaces-store', () => ({
  pinOpenedSpace: vi.fn(),
}))

vi.mock('@/features/spaces/use-active-spaces', () => ({
  useActiveSpaces: () => ({
    spaceIDs: [],
    unloadedKey: null,
    toggle: vi.fn(),
    move: vi.fn(),
  }),
}))

vi.mock('@/features/threads/use-thread-filter', () => ({
  useThreadFilter: () => ({ filter: sidebarState.threadFilter, setFilter: vi.fn() }),
}))

vi.mock('@/features/spaces/use-space-shortcuts', () => ({
  useSpaceShortcuts: vi.fn(),
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  findSpace: (spaces: readonly ClaraSpace[] | undefined, spaceID: string | null | undefined) =>
    spaces?.find((space) => space.id === spaceID) ?? null,
  useArchivedSpaces: () => ({ data: [], isLoading: false, isSuccess: true }),
  useHarnesses: () => ({ data: [] }),
  useSpaces: () => ({
    data: sidebarState.spaces,
    isLoading: false,
    isSuccess: true,
    refetch: vi.fn(),
  }),
}))

vi.mock('@/features/threads/use-waiting-threads', () => ({
  useWaitingThreads: () => ({ data: {} }),
}))

vi.mock('@/features/threads/use-threads', () => ({
  useActiveThreads: () => ({ data: sidebarState.activeThreads }),
  useArchivedThreads: (spaceID: string | null, search: string, enabled?: boolean) => {
    sidebarState.archivedListCalls.push({
      spaceID,
      search,
      enabled: enabled ?? true,
    })
    return {
      data: { pages: [{ data: sidebarState.archivedThreads }] },
      isLoading: false,
      isSuccess: true,
      isPlaceholderData: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    }
  },
  useThreads: (spaceID: string | null, search: string, enabled?: boolean) => {
    sidebarState.threadListCalls.push({
      spaceID,
      search,
      enabled: enabled ?? true,
    })
    return {
      data: { data: sidebarState.threads },
      isLoading: false,
      isSuccess: true,
      isPlaceholderData: false,
      isError: false,
      refetch: vi.fn(),
    }
  },
}))

vi.mock('@/features/threads/use-archive-threads', () => ({
  useArchiveThreads: () => ({ mutate: vi.fn() }),
}))

vi.mock('@/features/threads/use-delete-threads', () => ({
  useDeleteThreads: () => ({ mutate: vi.fn() }),
}))

vi.mock('@/features/threads/use-delete-navigation', () => ({
  useDeleteThreadNavigation: () => vi.fn(),
}))

vi.mock('@/features/threads/use-attention-dim', () => ({
  useAttentionDimDuration: () => ({ durationMs: 0 }),
  useAttentionDimmedIDs: () => new Set<string>(),
}))

vi.mock('@/features/threads/use-new-thread', () => ({
  useNewThread: () => ({ startNew: vi.fn(), canStart: false, pending: false }),
}))

vi.mock('@/features/threads/use-thread-mailbox', () => ({
  useThreadMailboxSignals: () => ({ signals: new Map(), pendingIDs: new Set() }),
}))

vi.mock('@/features/threads/thread-action', () => ({
  useThreadAction: () => ({ isPending: false, mutate: vi.fn() }),
  describeThreadActionOutcome: () => undefined,
  threadActionVerb: () => 'move',
}))

vi.mock('@/hooks/use-debounced-value', () => ({
  useDebouncedValue: <T,>(value: T) => value,
}))

vi.mock('@/hooks/use-local-day-start', () => ({
  useLocalDayStart: () => 0,
}))

vi.mock('@/hooks/use-media-query', () => ({
  useMediaQuery: () => false,
}))

function renderSpaceSidebar(path = '/s/space-1') {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/s/:spaceId" element={<SidebarContent />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('sidebar navigation region', () => {
  it('makes both sidebar surfaces a non-tabbable navigation region', () => {
    for (const scope of ['sidebar', 'drawer'] as const) {
      const html = renderToStaticMarkup(
        <MemoryRouter>
          <SidebarContent scope={scope} />
        </MemoryRouter>
      )
      const region = html.match(/<div[^>]*data-navigation-region=""[^>]*>/)?.[0] ?? ''

      expect(region).toContain('tabindex="-1"')
      expect(region).toContain('focus-visible:ring-2')
      expect(html).not.toContain('data-navigation-scroll')
    }
  })

  it('marks the sidebar resize separator as native', () => {
    paneState.open = true
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>
    )
    const separator = html.match(/<div[^>]*role="separator"[^>]*>/)?.[0] ?? ''

    expect(separator).toContain('data-navigation-native=""')
    expect(separator).toContain('aria-label="Resize sidebar"')
  })

  it('keeps the desktop sidebar mounted but inert while collapsed', () => {
    paneState.open = false
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>
    )
    const aside = html.match(/<aside[^>]*>/)?.[0] ?? ''

    expect(aside).toContain('id="app-sidebar-pane"')
    expect(aside).toContain('aria-hidden="true"')
    expect(aside).toContain('inert=""')
    expect(aside).not.toContain('md:flex')
    paneState.open = true
  })
})

describe('sidebar saved threads', () => {
  it('requests thread lists for a space with no locations', () => {
    sidebarState.spaces = [makeSpace()]

    renderSpaceSidebar()

    expect(sidebarState.threadListCalls.length).toBeGreaterThan(0)
    expect(
      sidebarState.threadListCalls.every((call) => call.spaceID === 'space-1' && call.enabled)
    ).toBe(true)
    expect(sidebarState.archivedListCalls.length).toBeGreaterThan(0)
    expect(
      sidebarState.archivedListCalls.every((call) => call.spaceID === 'space-1' && call.enabled)
    ).toBe(true)
  })

  it('renders a saved row without a current location', () => {
    sidebarState.spaces = [makeSpace()]
    sidebarState.threads = [
      makeSavedThread({ id: 'saved-1', spaceID: 'space-1', projectID: 'project-1' }),
    ]

    const html = renderSpaceSidebar()

    expect(html).toContain('data-thread-id="saved-1"')
    expect(html).toContain('data-saved="true"')
  })

  it('keeps a filtered saved row by its stored project without a current location', () => {
    sidebarState.spaces = [makeSpace()]
    sidebarState.threadFilter = threadFilterFromProjectFilter(['project-1'])
    sidebarState.threads = [
      makeSavedThread({ id: 'saved-1', spaceID: 'space-1', projectID: 'project-1' }),
      makeSavedThread({ id: 'saved-2', spaceID: 'space-1', projectID: 'project-2' }),
    ]

    const html = renderSpaceSidebar()

    expect(html).toContain('data-thread-id="saved-1"')
    expect(html).not.toContain('data-thread-id="saved-2"')
  })

  it('marks the filter button and summarizes an active filter', () => {
    sidebarState.spaces = [makeSpace()]
    sidebarState.threadFilter = threadFilterFromProjectFilter(['project-1'])

    const html = renderSpaceSidebar()

    expect(html).toContain('data-stub="thread-filter-button" data-active="true"')
    expect(html).toContain('Filter active · 1 condition')
  })

  it('groups a saved row under its stored project without a current location', () => {
    sidebarState.spaces = [makeSpace()]
    sidebarState.groupByProject = true
    sidebarState.threads = [
      makeSavedThread({ id: 'saved-1', spaceID: 'space-1', projectID: 'project-1' }),
    ]

    const html = renderSpaceSidebar()

    expect(html).toContain('data-group-key="project-1"')
    expect(html).toContain('data-thread-id="saved-1"')
  })

  it('keeps a saved row without a resolvable project visible', () => {
    sidebarState.spaces = [makeSpace()]
    sidebarState.groupByProject = true
    sidebarState.threads = [makeSavedThread({ id: 'saved-orphan', spaceID: 'space-1' })]

    const html = renderSpaceSidebar()

    expect(html).toContain('data-group-key="other"')
    expect(html).toContain('data-thread-id="saved-orphan"')
  })
})

describe('sidebar scroll layout', () => {
  it('keeps pinned sections outside the primary scroll region with many Attention rows', () => {
    sidebarState.spaces = [makeSpace()]
    const attentionThreads = Array.from({ length: 24 }, (_, index) =>
      makeSavedThread({
        id: `attention-${index}`,
        spaceID: 'space-1',
        projectID: 'project-1',
      })
    )
    const workingThread = makeSavedThread({
      id: 'working-1',
      spaceID: 'space-1',
      projectID: 'project-1',
    })
    const snoozedThread = {
      ...makeSavedThread({
        id: 'snoozed-1',
        spaceID: 'space-1',
        projectID: 'project-1',
      }),
      metadata: { snoozed: true },
    }
    const archivedThread = {
      ...makeSavedThread({
        id: 'archived-1',
        spaceID: 'space-1',
        projectID: 'project-1',
      }),
      time: { created: 0, updated: 0, archived: 1 },
    }
    sidebarState.activeThreads = { [workingThread.id]: true }
    sidebarState.threads = [...attentionThreads, workingThread, snoozedThread]
    sidebarState.archivedThreads = [archivedThread]
    sidebarState.openSections = {
      ...sidebarState.openSections,
      working: true,
      snoozed: true,
      archived: true,
    }

    const html = renderSpaceSidebar()
    const primary = divContaining(html, 'data-sidebar-scroll="primary"')
    const pinned = divContaining(html, 'data-sidebar-pinned=""')

    expect(primary).not.toBeNull()
    expect(pinned).not.toBeNull()
    expect(primary).toContain('overflow-y-auto')
    expect(primary).toContain('min-h-0')
    expect(primary).toContain('data-thread-id="attention-0"')
    expect(primary).toContain('data-thread-id="attention-23"')
    for (const id of ['working-1', 'snoozed-1', 'archived-1']) {
      expect(primary).not.toContain(`data-thread-id="${id}"`)
      expect(pinned).toContain(`data-thread-id="${id}"`)
    }
  })
})

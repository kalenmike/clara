import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { Sidebar, SidebarContent } from '@/components/layout/sidebar'

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ relayStatus: 'offline' }),
}))

vi.mock('@/lib/storage', () => ({
  SIDEBAR_WIDTH_MAX: 480,
  SIDEBAR_WIDTH_MIN: 208,
  readGroupThreadsByProject: () => false,
  readLastSpace: () => null,
  readSidebarSections: () => ({
    spaces: false,
    inbox: false,
    outbox: false,
    drafts: false,
    snoozed: false,
    archived: false,
  }),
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

vi.mock('@/components/layout/project-filter-popover', () => ({
  ProjectFilterPopover: () => <div data-stub="project-filter" />,
}))

vi.mock('@/components/layout/sidebar-archived-today-divider', () => ({
  SidebarArchivedTodayDivider: () => <div data-stub="archived-divider" />,
}))

vi.mock('@/components/layout/sidebar-empty-state', () => ({
  SidebarSectionEmptyState: () => <div data-stub="empty-state" />,
}))

vi.mock('@/components/layout/sidebar-project-group', () => ({
  SidebarProjectGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock('@/components/layout/sidebar-thread-row', () => ({
  SidebarThreadRow: () => <div data-stub="thread-row" />,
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

vi.mock('@/features/spaces/use-project-filter', () => ({
  useProjectFilter: () => ({ filter: null, setFilter: vi.fn() }),
}))

vi.mock('@/features/spaces/use-space-shortcuts', () => ({
  useSpaceShortcuts: vi.fn(),
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  findSpace: () => undefined,
  useArchivedSpaces: () => ({ data: [], isLoading: false, isSuccess: true }),
  useHarnesses: () => ({ data: [] }),
  useSpaces: () => ({ data: [], isLoading: false, isSuccess: true, refetch: vi.fn() }),
}))

vi.mock('@/features/threads/use-waiting-threads', () => ({
  useWaitingThreads: () => ({ data: {} }),
}))

vi.mock('@/features/threads/use-threads', () => ({
  useActiveThreads: () => ({ data: {} }),
  useArchivedThreads: () => ({
    data: { pages: [] },
    isLoading: false,
    isSuccess: true,
    isPlaceholderData: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
  useThreads: () => ({
    data: { data: [] },
    isLoading: false,
    isSuccess: true,
    isPlaceholderData: false,
    isError: false,
    refetch: vi.fn(),
  }),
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

vi.mock('@/features/threads/use-inbox-dim', () => ({
  useInboxDimDuration: () => ({ durationMs: 0 }),
  useInboxDimmedIDs: () => new Set<string>(),
}))

vi.mock('@/features/threads/use-new-thread', () => ({
  useNewThread: () => ({ startNew: vi.fn(), canStart: false, pending: false }),
}))

vi.mock('@/features/threads/use-thread-mailbox', () => ({
  useThreadMailboxSignals: () => ({ signals: {}, pendingIDs: new Set() }),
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

describe('sidebar navigation region', () => {
  it('makes both sidebar surfaces a non-tabbable region with one scroll owner', () => {
    for (const scope of ['sidebar', 'drawer'] as const) {
      const html = renderToStaticMarkup(
        <MemoryRouter>
          <SidebarContent scope={scope} />
        </MemoryRouter>
      )
      const region = html.match(/<div[^>]*data-navigation-region=""[^>]*>/)?.[0] ?? ''
      const scroller = html.match(/<div[^>]*data-navigation-scroll=""[^>]*>/)?.[0] ?? ''

      expect(region).toContain('tabindex="-1"')
      expect(region).toContain('focus-visible:ring-2')
      expect(html.match(/data-navigation-scroll=""/g)).toHaveLength(1)
      expect(scroller).toContain('overflow-y-auto')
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

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useClaraConnection } from '@clara/sdk-react'
import type { ClaraThread } from '@clara/api-contract'
import { harnessHostSummary } from '@clara/shared-types'
import { toast } from '@clara/ui/components/sonner'
import { Button } from '@clara/ui/components/button'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { Text } from '@clara/ui/components/typography'
import { SidebarSection as SidebarDisclosure } from '@clara/ui/patterns/sidebar-section'
import { ClaraMark } from '@/components/brand/clara-mark'
import { ClaraWordmark } from '@/components/brand/clara-wordmark'
import { ConnectionHealth } from '@/components/layout/connection-health'
import { spaceHarnessBanners } from '@/components/layout/harness-banner-state'
import { SidebarArchivedTodayDivider } from '@/components/layout/sidebar-archived-today-divider'
import { ThreadFilterButton } from '@/components/layout/thread-filter-button'
import { ThreadFilterDialog } from '@/components/layout/thread-filter-dialog'
import { ThreadFilterSummary } from '@/components/layout/thread-filter-summary'
import { SidebarSectionEmptyState } from '@/components/layout/sidebar-empty-state'
import {
  SidebarInfoCardHost,
  SidebarInfoCardStoreProvider,
} from '@/components/layout/sidebar-info-card'
import { createSidebarInfoCardStore } from '@/components/layout/sidebar-info-card-store'
import type { SidebarThreadCardBodyProps } from '@/components/layout/sidebar-thread-card'
import { SidebarProjectGroup } from '@/components/layout/sidebar-project-group'
import { AddSpaceDialog } from '@/components/spaces/add-space-dialog'
import { ActiveSpacesSection } from '@/components/spaces/active-spaces-section'
import { SpaceSelectorDialog } from '@/components/spaces/space-selector-dialog'
import { MasterControlButton } from '@/components/master-control/master-control'
import { isSidebarNavItemActive, visibleSidebarNavItems } from '@/components/layout/sidebar-nav'
import {
  isSidebarSectionAlwaysExpanded,
  sidebarSectionCountLabel,
  sidebarSectionHeading,
  sidebarSectionLabel,
  splitSidebarSections,
  visibleSidebarSections,
} from '@/components/layout/sidebar-sections'
import { SidebarThreadRow } from '@/components/layout/sidebar-thread-row'
import {
  SidebarThreadSearch,
  type SidebarThreadSearchHandle,
} from '@/components/layout/sidebar-thread-search'
import { ThreadActionDialog } from '@/components/threads/thread-action-dialog'
import { useLocationPendingPermissions } from '@/features/chat/use-permissions'
import {
  subscribeThreadListFocus,
  takeThreadListFocusRequest,
  threadListFocusOrder,
} from '@/features/shortcuts/thread-list-focus'
import { threadModeOf } from '@/features/chat/thread-mode'
import { resolveAttentionKind } from '@/features/notifications/attention'
import { countRunningCommands } from '@/features/running/running-tools'
import { useLocalMachine } from '@/features/running/use-local-machine'
import { useRunningTools } from '@/features/running/use-running-tools'
import { addActiveSpace } from '@/features/spaces/active-spaces'
import { resolveActiveSpace, resolveRouteSpace } from '@/features/spaces/active-space'
import { spaceActivationPath } from '@/features/spaces/active-thread'
import { sortSpacesByRecency } from '@/features/spaces/space-list'
import { pinOpenedSpace } from '@/features/spaces/active-spaces-store'
import { useActiveSpaces } from '@/features/spaces/use-active-spaces'
import { useSpaceShortcuts } from '@/features/spaces/use-space-shortcuts'
import { canStartIn } from '@/features/projects/project-devices'
import {
  locationHarnessLabels,
  threadProjectLabel,
  threadLocation as findThreadLocation,
  spaceLocations,
} from '@/features/projects/project-locations'
import { findSpace, useArchivedSpaces, useHarnesses, useSpaces } from '@/features/spaces/use-spaces'
import {
  projectGroupKey,
  readCollapsedProjectGroups,
  saveCollapsedProjectGroups,
} from '@/features/threads/collapsed-project-groups'
import { resolveDeleteFocusTarget } from '@/features/threads/delete-focus'
import { useDeleteThreadNavigation } from '@/features/threads/delete-navigation'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { filterThreads, type ThreadFilterContext } from '@/features/threads/thread-filter'
import {
  describeThreadActionOutcome,
  threadActionVerb,
  useThreadAction,
  type ThreadAction,
  type ThreadActionOutcomeCopy,
} from '@/features/threads/thread-action'
import {
  groupThreadsByProject,
  type ThreadProjectGroup,
} from '@/features/threads/thread-project-groups'
import {
  groupThreadsByMailbox,
  mergeThreadLists,
  splitArchivedThreadsByDay,
} from '@/features/threads/thread-sections'
import type {
  ThreadBatchAction,
  ThreadMenuState,
  ThreadMenuTarget,
} from '@/features/threads/thread-menu'
import { resolveThreadStatus } from '@/features/threads/thread-status'
import {
  mergeSelectionAfterDelete,
  pruneSelection,
  selectRange,
  type SelectionState,
} from '@/features/threads/thread-selection'
import { searchThreadRows } from '@/features/threads/thread-search'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import {
  runningSubagentParentIDs,
  threadListState,
  threadRows,
} from '@/features/threads/thread-subagents'
import { isThreadUnread } from '@/features/threads/thread-unread'
import { useArchiveThreads } from '@/features/threads/use-archive-threads'
import {
  useAttentionDimDuration,
  useAttentionDimmedIDs,
} from '@/features/threads/use-attention-dim'
import { useDeleteThreads } from '@/features/threads/use-delete-threads'
import { useThreadFilter } from '@/features/threads/use-thread-filter'
import { useThreadMailboxSignals } from '@/features/threads/use-thread-mailbox'
import { useActiveThreads, useArchivedThreads, useThreads } from '@/features/threads/use-threads'
import { useWaitingThreads } from '@/features/threads/use-waiting-threads'
import { useNewThread } from '@/features/threads/use-new-thread'
import { useSidebarWidthState } from '@/components/layout/sidebar-width'
import { designPxToRem } from '@/lib/ui-scale'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useLocalDayStart } from '@/hooks/use-local-day-start'
import { useMediaQuery } from '@/hooks/use-media-query'
import { NAVIGATION_INFO_ATTRIBUTE } from '@/features/navigation/region-navigation'
import { useNavigationRegion } from '@/features/navigation/use-navigation-region'
import { errorMessage } from '@/lib/errors'
import { labEngineReachable } from '@/lib/desktop-lab'
import { isTextEntryTarget } from '@/lib/keyboard'
import { isDesktop } from '@/lib/runtime'
import type { ReturnRouteState } from '@/lib/routes'
import {
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  readGroupThreadsByProject,
  readLastSpace,
  readSidebarSections,
  saveGroupThreadsByProject,
  saveLastSpace,
  saveSidebarSections,
  type SidebarSection,
} from '@/lib/storage'
import { cn } from '@clara/ui/lib/utils'
import { TrayIcon, SpinnerIcon, XIcon, PlusIcon } from '@phosphor-icons/react'

type SidebarSectionView = {
  id: SidebarSection
  label: string
  threads: ClaraThread[]
  /** Project subgroups when the sidebar is grouped by project. */
  groups?: ThreadProjectGroup[]
  /** Older rows are available from the next cursor page. */
  hasMore?: boolean
}

/** The rows in display order, whether a section is flat or grouped. */
function sectionThreads(section: SidebarSectionView): ClaraThread[] {
  return section.groups ? section.groups.flatMap((group) => group.threads) : section.threads
}

type FocusIntent =
  | { kind: 'dismiss' }
  | { kind: 'deleted'; ids: ReadonlySet<string> }
  | { kind: 'acted'; ids: ReadonlySet<string> }
  | { kind: 'failure'; failed: ReadonlySet<string> }

function showThreadActionOutcome(outcome: ThreadActionOutcomeCopy): void {
  if (outcome.tone === 'success') {
    toast.success(outcome.title)
  } else if (outcome.description) {
    toast.error(outcome.title, { description: outcome.description })
  } else {
    toast.error(outcome.title)
  }
}

/** Pause in typing before a search also asks the server. */
const SEARCH_DEBOUNCE_MS = 200

type OpenThreadSurface = {
  threadID: string
  surface: 'swipe' | 'info'
}

export function Sidebar() {
  const sidebar = useSidebarWidthState()
  if (!sidebar) throw new Error('Sidebar must be used inside SidebarWidthProvider')
  const { width, dragging, handleProps, open } = sidebar

  return (
    <aside
      id="app-sidebar-pane"
      data-sidebar-pane=""
      aria-hidden={open ? undefined : true}
      inert={!open}
      className={cn(
        'relative hidden shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground',
        open && 'md:flex'
      )}
      style={{ width: designPxToRem(width) }}
    >
      <SidebarContent scope="sidebar" />
      <div
        {...handleProps}
        data-navigation-native=""
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        aria-valuenow={width}
        aria-valuemin={SIDEBAR_WIDTH_MIN}
        aria-valuemax={SIDEBAR_WIDTH_MAX}
        tabIndex={0}
        className={cn(
          'group absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize touch-none outline-none',
          'focus-visible:bg-primary/10'
        )}
      >
        <div
          className={cn(
            'absolute inset-y-0 right-0 w-px transition-colors',
            dragging
              ? 'bg-primary'
              : 'bg-transparent group-hover:bg-primary/50 group-focus-visible:bg-primary'
          )}
        />
      </div>
    </aside>
  )
}

export function SidebarContent({
  onNavigate,
  scope = 'sidebar',
}: {
  onNavigate?: () => void
  scope?: 'sidebar' | 'drawer'
}) {
  const navigate = useNavigate()
  const navigateAfterDelete = useDeleteThreadNavigation()
  const todayStart = useLocalDayStart()
  const location = useLocation()
  const { pathname } = location
  const returnState: ReturnRouteState = {
    from: location.pathname + location.search + location.hash,
  }
  const { relayStatus } = useClaraConnection()
  const engineReachable = labEngineReachable(relayStatus)
  const navItems = visibleSidebarNavItems(isDesktop, engineReachable)
  const params = useParams<{ spaceId: string; threadId?: string }>()
  const spacesQuery = useSpaces()
  const archivedSpacesQuery = useArchivedSpaces()
  const spaces = useMemo(() => spacesQuery.data ?? [], [spacesQuery.data])
  const resolutionSpaces = useMemo(
    () => [...spaces, ...(archivedSpacesQuery.data ?? [])],
    [archivedSpacesQuery.data, spaces]
  )
  const [search, setSearch] = useState('')
  const [groupByProject, setGroupByProjectState] = useState(readGroupThreadsByProject)
  const [openSections, setOpenSections] = useState(readSidebarSections)
  const [collapsedProjectGroups, setCollapsedProjectGroups] = useState(
    () => new Set(readCollapsedProjectGroups())
  )
  const [selection, setSelection] = useState<SelectionState>({
    anchorID: null,
    selectedIDs: new Set(),
  })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [action, setAction] = useState<ThreadAction>('delete')
  const [addSpaceOpen, setAddSpaceOpen] = useState(false)
  const [spaceSelectorOpen, setSpaceSelectorOpen] = useState(false)
  const [threadFilterOpen, setThreadFilterOpen] = useState(false)
  const [snapshot, setSnapshot] = useState<ClaraThread[]>([])
  const [openThreadSurface, setOpenThreadSurface] = useState<OpenThreadSurface | null>(null)
  const [infoCardStore] = useState(createSidebarInfoCardStore)
  const threadInfoEntriesRef = useRef(new Map<string, SidebarThreadCardBodyProps>())
  const navigationCommands = useMemo(
    () => ({
      reveal: (item: HTMLElement) => {
        const threadID =
          item.getAttribute(NAVIGATION_INFO_ATTRIBUTE) ||
          item.getAttribute('data-sidebar-thread-id') ||
          item
            .querySelector<HTMLElement>('[data-sidebar-thread-id]')
            ?.getAttribute('data-sidebar-thread-id')
        if (!threadID) return false
        const body = threadInfoEntriesRef.current.get(threadID)
        if (!body) return false
        infoCardStore.open({ threadID, anchor: item, body })
        return true
      },
      dismiss: () => infoCardStore.dismiss(),
    }),
    [infoCardStore]
  )
  const regionRef = useNavigationRegion<HTMLDivElement>(navigationCommands)
  const searchControlRef = useRef<SidebarThreadSearchHandle>(null)
  const rowRefs = useRef(new Map<string, HTMLAnchorElement>())
  const focusBeforeDialogRef = useRef<HTMLElement | null>(null)
  const beforeOrderRef = useRef<string[]>([])
  const pendingOutcomeRef = useRef<ThreadActionOutcomeCopy | null>(null)
  const focusIntentRef = useRef<FocusIntent>({ kind: 'dismiss' })
  const batch = useThreadAction()
  const archiveBatch = useArchiveThreads()
  const deleteBatch = useDeleteThreads()
  const searchText = search.trim()
  const searching = searchText.length > 0
  const debouncedSearch = useDebouncedValue(searchText, SEARCH_DEBOUNCE_MS)
  /** Text the server is asked for. Clearing the box never waits on the delay. */
  const serverSearch = searching ? debouncedSearch : ''
  const setGroupByProject = useCallback((next: boolean) => {
    saveGroupThreadsByProject(next)
    setGroupByProjectState(next)
  }, [])
  const setProjectGroupOpen = useCallback((key: string, open: boolean) => {
    setCollapsedProjectGroups((current) => {
      const next = new Set(current)
      if (open) next.delete(key)
      else next.add(key)
      saveCollapsedProjectGroups([...next])
      return next
    })
  }, [])

  const spaceOptions = spaces
  const visibleSpaceOptions = spaceOptions

  const selectedSpace = useMemo(
    () => resolveActiveSpace(resolutionSpaces, params.spaceId, readLastSpace()),
    [params.spaceId, resolutionSpaces]
  )
  /** The space the route names, or null on the root start view. */
  const routeSpaceID = useMemo(
    () => resolveRouteSpace(resolutionSpaces, params.spaceId)?.id ?? null,
    [params.spaceId, resolutionSpaces]
  )
  const spaceLocationList = useMemo(() => spaceLocations(selectedSpace), [selectedSpace])
  const locationLabels = useMemo(
    () => locationHarnessLabels(spaceLocationList),
    [spaceLocationList]
  )
  const { filter: threadFilter, setFilter: setThreadFilter } = useThreadFilter(
    selectedSpace?.id ?? null
  )
  const threadFilterContext = useMemo<ThreadFilterContext>(
    () => ({
      projects: selectedSpace?.projects ?? [],
      locations: spaceLocationList,
      devices: selectedSpace?.devices ?? [],
    }),
    [selectedSpace, spaceLocationList]
  )
  const shownProjects = useMemo(() => selectedSpace?.projects ?? [], [selectedSpace])
  const filteredLocationList = useMemo(
    () => shownProjects.flatMap((project) => project.locations),
    [shownProjects]
  )
  const harnessesQuery = useHarnesses()
  const harnesses = useMemo(() => harnessesQuery.data ?? [], [harnessesQuery.data])
  const panelNeedsAttention = useMemo(() => {
    const banners = spaceHarnessBanners(harnesses, spaceLocationList)
    return Boolean(banners.offline || banners.outdatedCount)
  }, [harnesses, spaceLocationList])
  const supportsHover = useMediaQuery('(hover: hover) and (pointer: fine)')
  const dockedSidebar = useMediaQuery('(min-width: 48rem)')
  const showProjectLabels = !groupByProject && shownProjects.length > 1
  const setThreadSurface = useCallback(
    (threadID: string, surface: OpenThreadSurface['surface'], open: boolean) => {
      setOpenThreadSurface((current) => {
        if (open) return { threadID, surface }
        if (current?.threadID === threadID && current.surface === surface) return null
        return current
      })
    },
    []
  )
  const closeThreadSurface = useCallback(() => setOpenThreadSurface(null), [])
  useEffect(() => {
    closeThreadSurface()
    infoCardStore.dismiss()
  }, [closeThreadSurface, infoCardStore, location.hash, location.pathname, location.search])

  const {
    spaceIDs: activeSpaceIDs,
    unloadedKey: unloadedSpaces,
    toggle: toggleActiveSpace,
    move: moveActiveSpace,
  } = useActiveSpaces(spaceOptions, selectedSpace?.id ?? null, spacesQuery.isSuccess)
  // A synced pin can name a space created on another device after this list
  // loaded. Fetch it once, so the row shows and the next edit here keeps it.
  const refetchSpaces = spacesQuery.refetch
  useEffect(() => {
    if (unloadedSpaces) void refetchSpaces()
  }, [refetchSpaces, unloadedSpaces])
  const displayedSpaceIDs = useMemo(
    () => (selectedSpace ? addActiveSpace(activeSpaceIDs, selectedSpace.id) : activeSpaceIDs),
    [activeSpaceIDs, selectedSpace]
  )
  const activeSpaces = useMemo(() => {
    const byID = new Map(spaceOptions.map((space) => [space.id, space] as const))
    // The open space stays visible even when it is archived or newly empty.
    if (selectedSpace) byID.set(selectedSpace.id, selectedSpace)
    return displayedSpaceIDs.flatMap((spaceID) => {
      const space = byID.get(spaceID)
      return space ? [space] : []
    })
  }, [displayedSpaceIDs, spaceOptions, selectedSpace])
  const runningQuery = useRunningTools(displayedSpaceIDs, spacesQuery.isSuccess)
  const localMachine = useLocalMachine(runningQuery.data)
  const runningCommandCount =
    localMachine.status === 'ready'
      ? countRunningCommands(runningQuery.data, localMachine.hostname)
      : 0
  const selectorSpaces = useMemo(() => {
    const byID = new Map(visibleSpaceOptions.map((space) => [space.id, space] as const))
    if (selectedSpace) byID.set(selectedSpace.id, selectedSpace)
    for (const spaceID of activeSpaceIDs) {
      const space = findSpace(spaceOptions, spaceID)
      if (space) byID.set(space.id, space)
    }
    return sortSpacesByRecency([...byID.values()])
  }, [activeSpaceIDs, spaceOptions, selectedSpace, visibleSpaceOptions])

  /**
   * Saved history rows can belong to a Space with no current locations, so the
   * list queries follow the selected Space rather than its live locations.
   * Actions that need a live location stay gated on `filteredLocationList`.
   */
  const threadListsEnabled = Boolean(selectedSpace?.id)
  const threadsQuery = useThreads(selectedSpace?.id ?? null, serverSearch, threadListsEnabled)
  /**
   * The unsearched lists stay loaded so a search filters them at once, and so
   * new-thread defaults do not follow the search. Without a search they share
   * their cache entry with the queries beside them.
   */
  const recentThreadsQuery = useThreads(selectedSpace?.id ?? null, '', threadListsEnabled)
  const archivedQuery = useArchivedThreads(
    selectedSpace?.id ?? null,
    serverSearch,
    threadListsEnabled
  )
  const loadedArchivedQuery = useArchivedThreads(selectedSpace?.id ?? null, '', threadListsEnabled)
  const searchCurrent = serverSearch === searchText
  const threadsSettled = searchCurrent && !threadsQuery.isLoading && !threadsQuery.isPlaceholderData
  const archivedSettled =
    searchCurrent && !archivedQuery.isLoading && !archivedQuery.isPlaceholderData
  const searchPending = searching && threadListsEnabled && !(threadsSettled && archivedSettled)
  const archivedHasMore = archivedSettled && archivedQuery.hasNextPage

  // Only a space named by the route or chosen in the sidebar is remembered.
  // A derived fallback must never overwrite the person's last space.
  useEffect(() => {
    if (routeSpaceID) saveLastSpace(routeSpaceID)
  }, [routeSpaceID])

  // Opening a space pins it once. A synced list that leaves out the open space
  // must not pin it again, or two devices would keep undoing each other.
  const pinnedRouteRef = useRef<string | null>(null)
  useEffect(() => {
    if (!routeSpaceID) {
      pinnedRouteRef.current = null
      return
    }
    if (!spacesQuery.isSuccess || pinnedRouteRef.current === routeSpaceID) return
    const available = new Set(spaceOptions.map((space) => space.id))
    if (!available.has(routeSpaceID)) return
    pinnedRouteRef.current = routeSpaceID
    pinOpenedSpace(routeSpaceID, available)
  }, [routeSpaceID, spaceOptions, spacesQuery.isSuccess])

  const recentThreads = useMemo(
    () => recentThreadsQuery.data?.data ?? [],
    [recentThreadsQuery.data]
  )
  const threads = useMemo(
    () =>
      searchThreadRows({
        loaded: recentThreads,
        server: threadsQuery.data?.data ?? [],
        search: searchText,
        serverSettled: threadsSettled,
      }),
    [recentThreads, searchText, threadsQuery.data, threadsSettled]
  )
  const archivedThreads = useMemo(
    () =>
      searchThreadRows({
        loaded: loadedArchivedQuery.data?.pages.flatMap((page) => page.data) ?? [],
        server: archivedQuery.data?.pages.flatMap((page) => page.data) ?? [],
        search: searchText,
        serverSettled: archivedSettled,
      }),
    [archivedQuery.data, archivedSettled, loadedArchivedQuery.data, searchText]
  )
  const filteredThreads = useMemo(
    () => filterThreads(threads, threadFilter, threadFilterContext),
    [threadFilter, threads, threadFilterContext]
  )
  const filteredArchivedThreads = useMemo(
    () => filterThreads(archivedThreads, threadFilter, threadFilterContext),
    [archivedThreads, threadFilter, threadFilterContext]
  )
  const allThreads = useMemo(
    () => mergeThreadLists(filteredThreads, filteredArchivedThreads),
    [filteredArchivedThreads, filteredThreads]
  )
  /**
   * Roots and forks pass the gate; every other child is a delegated run that
   * belongs in its thread's Sub-agents dock. The decision never waits on a
   * harness catalog, so a failed or stale lookup cannot admit a sub-agent.
   */
  const topLevelThreads = useMemo(() => threadRows(allThreads), [allThreads])

  const activeQuery = useActiveThreads()
  const waitingQuery = useWaitingThreads()
  const runningSubagentParents = useMemo(
    () => runningSubagentParentIDs(allThreads, activeQuery.data),
    [activeQuery.data, allThreads]
  )
  const mailboxThreads = useMemo(
    () => topLevelThreads.filter((thread) => !isArchivedThread(thread) && !isSnoozedThread(thread)),
    [topLevelThreads]
  )
  const { signals: mailboxSignals, pendingIDs: mailboxPendingIDs } =
    useThreadMailboxSignals(mailboxThreads)

  /**
   * A new thread stays out of the mailbox until its own signals settle. Known
   * rows keep rendering, so one cold lookup never blanks the list.
   */
  const renderableThreads = useMemo(
    () => topLevelThreads.filter((thread) => !mailboxPendingIDs.has(thread.id)),
    [mailboxPendingIDs, topLevelThreads]
  )

  const { requests: permissions } = useLocationPendingPermissions(filteredLocationList)
  const awaitingInput = useMemo(
    () => new Set(permissions.map((request) => request.threadID)),
    [permissions]
  )

  const grouped = useMemo(
    // Group the full list: archived and snoozed threads are filtered out of the
    // mailbox pool above, but they still need their own sections.
    () => groupThreadsByMailbox(renderableThreads, mailboxSignals, activeQuery.data, awaitingInput),
    [renderableThreads, mailboxSignals, activeQuery.data, awaitingInput]
  )

  const threadMenuStates = useMemo(() => {
    const states = new Map<string, ThreadMenuState>()
    for (const thread of grouped.drafts) states.set(thread.id, { draft: true })
    for (const thread of grouped.working) states.set(thread.id, { working: true })
    return states
  }, [grouped])

  const { durationMs: attentionDimDurationMs } = useAttentionDimDuration()
  const dimmedAttentionIDs = useAttentionDimmedIDs(grouped.attention, attentionDimDurationMs)

  const sections = useMemo<SidebarSectionView[]>(
    () => [
      { id: 'attention', label: sidebarSectionLabel('attention'), threads: grouped.attention },
      { id: 'drafts', label: sidebarSectionLabel('drafts'), threads: grouped.drafts },
      { id: 'working', label: sidebarSectionLabel('working'), threads: grouped.working },
      { id: 'snoozed', label: sidebarSectionLabel('snoozed'), threads: grouped.snoozed },
      {
        id: 'archived',
        label: sidebarSectionLabel('archived'),
        threads: grouped.archived,
        hasMore: archivedHasMore,
      },
    ],
    [archivedHasMore, grouped]
  )

  const displaySections = useMemo<SidebarSectionView[]>(() => {
    if (!groupByProject) return sections
    return sections.map((section) => ({
      ...section,
      groups: groupThreadsByProject(section.threads, shownProjects, spaceLocationList),
    }))
  }, [groupByProject, sections, shownProjects, spaceLocationList])

  const visibleSections = useMemo(() => visibleSidebarSections(displaySections), [displaySections])
  const sectionGroups = useMemo(() => splitSidebarSections(visibleSections), [visibleSections])

  const renderedIDs = useMemo(() => {
    const ids: string[] = []
    for (const section of displaySections) {
      if (!(searching || isSidebarSectionAlwaysExpanded(section.id) || openSections[section.id])) {
        continue
      }
      if (!section.groups) {
        for (const thread of section.threads) ids.push(thread.id)
        continue
      }
      for (const group of section.groups) {
        const key = projectGroupKey(selectedSpace?.id ?? null, section.id, group.key)
        if (!searching && collapsedProjectGroups.has(key)) continue
        for (const thread of group.threads) ids.push(thread.id)
      }
    }
    return ids
  }, [collapsedProjectGroups, displaySections, openSections, searching, selectedSpace?.id])

  const projectOrderedIDs = useMemo(
    () => displaySections.flatMap((section) => sectionThreads(section).map((thread) => thread.id)),
    [displaySections]
  )

  const threadByID = useMemo(
    () => new Map(topLevelThreads.map((thread) => [thread.id, thread])),
    [topLevelThreads]
  )

  const selectedThreads = useMemo(
    () =>
      projectOrderedIDs.flatMap((id) => {
        const thread = threadByID.get(id)
        return thread && selection.selectedIDs.has(id) ? [thread] : []
      }),
    [projectOrderedIDs, selection.selectedIDs, threadByID]
  )

  const renderedIDsRef = useRef(renderedIDs)
  renderedIDsRef.current = renderedIDs

  useEffect(() => {
    const live = new Set(renderedIDs)
    for (const id of threadInfoEntriesRef.current.keys()) {
      if (!live.has(id)) threadInfoEntriesRef.current.delete(id)
    }
  }, [renderedIDs])

  // A row can disappear while its keyboard card is open. No observer is
  // needed: the sidebar rerenders when a row leaves, and the host follows the
  // store update.
  useEffect(() => {
    const open = infoCardStore.getSnapshot()
    if (open && !open.anchor.isConnected) infoCardStore.dismiss()
  })

  const selectionRef = useRef(selection)
  selectionRef.current = selection

  const { startNew, canStart, pending: createPending } = useNewThread(selectedSpace)

  const threadsLoading = recentThreadsQuery.isLoading || loadedArchivedQuery.isLoading
  const threadsError = threadsQuery.isError || archivedQuery.isError
  const threadsAvailable = [
    threadsQuery,
    archivedQuery,
    recentThreadsQuery,
    loadedArchivedQuery,
  ].some((query) => query.data !== undefined)
  const threadsErrorDetail = threadsError
    ? errorMessage(threadsQuery.error ?? archivedQuery.error)
    : null
  const listState = threadListState({
    threadsLoading,
    rowCount: renderableThreads.length,
    totalCount: allThreads.length,
    mailboxPending: mailboxPendingIDs.size > 0,
  })
  const listPending = listState === 'loading'
  const listChecking = listState === 'checking'

  const projectOrderedIDsRef = useRef(projectOrderedIDs)
  projectOrderedIDsRef.current = projectOrderedIDs

  const focusThreadList = useCallback(() => {
    const ordered = threadListFocusOrder(
      params.threadId,
      renderedIDsRef.current,
      projectOrderedIDsRef.current
    )
    for (const id of ordered) {
      const row = rowRefs.current.get(id)
      if (row) {
        row.focus()
        return
      }
    }
    searchControlRef.current?.focus()
  }, [params.threadId])

  useEffect(() => {
    const tryFocus = () => {
      const wide = window.matchMedia('(min-width: 768px)').matches
      const sheetOpen = Boolean(document.querySelector('[data-slot="sheet-content"]'))
      if (scope === 'sidebar' ? !wide : !sheetOpen) return
      if (!takeThreadListFocusRequest()) return
      focusThreadList()
    }

    const unsubscribe = subscribeThreadListFocus(tryFocus)
    const frame = requestAnimationFrame(tryFocus)
    return () => {
      unsubscribe()
      cancelAnimationFrame(frame)
    }
  }, [focusThreadList, scope])

  const select = useCallback((id: string) => {
    setSelection({ anchorID: id, selectedIDs: new Set() })
  }, [])

  const extendTo = useCallback(
    (id: string) => {
      setSelection((current) => selectRange(renderedIDs, current.anchorID, id))
    },
    [renderedIDs]
  )

  const targetRow = useCallback((id: string) => {
    const current = selectionRef.current
    if (current.selectedIDs.size > 1 && current.selectedIDs.has(id)) return
    setSelection({ anchorID: id, selectedIDs: new Set() })
  }, [])

  const beginAction = useCallback(
    (
      nextAction: ThreadAction,
      threads: readonly ClaraThread[],
      focusTarget?: HTMLElement | null
    ) => {
      focusIntentRef.current = { kind: 'dismiss' }
      beforeOrderRef.current = projectOrderedIDsRef.current
      pendingOutcomeRef.current = null
      const active = document.activeElement
      focusBeforeDialogRef.current = focusTarget ?? (active instanceof HTMLElement ? active : null)
      setAction(nextAction)
      setSnapshot([...threads])
      setDialogOpen(true)
    },
    []
  )

  const openDeleteConfirm = useCallback(() => {
    if (selectedThreads.length === 0) {
      toast.message(`Select threads to delete.`)
      return
    }

    beginAction('delete', selectedThreads)
  }, [beginAction, selectedThreads])

  const requestDelete = useCallback(
    (thread: ClaraThread) =>
      beginAction('delete', [thread], rowRefs.current.get(thread.id) ?? null),
    [beginAction]
  )

  const requestAction = useCallback(
    (nextAction: ThreadBatchAction, threads: readonly ClaraThread[]) => {
      beginAction(nextAction, threads)
    },
    [beginAction]
  )

  const closeDialog = useCallback(() => {
    setDialogOpen(false)
  }, [])

  const restoreFocus = useCallback((intent: FocusIntent) => {
    if (intent.kind === 'deleted') {
      const target = resolveDeleteFocusTarget(
        beforeOrderRef.current,
        renderedIDsRef.current,
        intent.ids
      )
      const row = target ? rowRefs.current.get(target) : undefined
      if (row) {
        row.focus()
        return
      }
      searchControlRef.current?.focus()
      return
    }

    if (intent.kind === 'acted') {
      for (const id of projectOrderedIDsRef.current) {
        if (!intent.ids.has(id)) continue
        const row = rowRefs.current.get(id)
        if (row) {
          row.focus()
          return
        }
      }
    }

    if (intent.kind === 'failure') {
      const failed = intent.failed
      for (const id of projectOrderedIDsRef.current) {
        if (!failed.has(id)) continue
        const row = rowRefs.current.get(id)
        if (row) {
          row.focus()
          return
        }
      }
      searchControlRef.current?.focus()
      return
    }

    const previous = focusBeforeDialogRef.current
    if (
      previous?.isConnected &&
      previous instanceof HTMLElement &&
      previous.dataset.sidebarThreadId
    ) {
      previous.focus()
      return
    }

    for (const id of projectOrderedIDsRef.current) {
      if (!selectionRef.current.selectedIDs.has(id)) continue
      const row = rowRefs.current.get(id)
      if (row) {
        row.focus()
        return
      }
    }

    searchControlRef.current?.focus()
  }, [])

  const confirmAction = useCallback(() => {
    const targets = snapshot
    const nextAction = action
    if (targets.length === 0) return
    if (nextAction === 'snooze' && batch.isPending) return

    if (nextAction === 'archive') {
      focusIntentRef.current = { kind: 'dismiss' }
      setDialogOpen(false)
      setSelection({ anchorID: null, selectedIDs: new Set() })
      archiveBatch.mutate(targets)
      return
    }

    if (nextAction === 'delete') {
      setDialogOpen(false)
      deleteBatch.mutate(targets, {
        onSuccess: (result) => {
          const outcome = describeThreadActionOutcome('delete', {
            completed: result.deleted,
            failed: result.failed,
          })
          if (outcome) showThreadActionOutcome(outcome)

          const completedIDs = new Set(result.deleted)
          const failedIDs = new Set(result.failed.map((item) => item.thread.id))
          const firstFailed =
            projectOrderedIDs.find((id) => failedIDs.has(id)) ?? result.failed[0]?.thread.id ?? null

          setSelection((current) =>
            mergeSelectionAfterDelete(current, completedIDs, failedIDs, firstFailed)
          )

          navigateAfterDelete(targets.filter((thread) => completedIDs.has(thread.id)))

          const intent: FocusIntent =
            failedIDs.size > 0
              ? { kind: 'failure', failed: failedIDs }
              : { kind: 'deleted', ids: completedIDs }

          requestAnimationFrame(() => {
            if (document.querySelector('[data-slot="dialog-content"]')) return
            restoreFocus(intent)
          })
        },
        onError: () => {
          const noun = targets.length === 1 ? 'thread' : 'threads'
          toast.error(`Could not delete ${targets.length} ${noun}`)
        },
      })
      return
    }

    batch.mutate(
      { action: nextAction, threads: targets },
      {
        onSuccess: (result) => {
          const outcome = describeThreadActionOutcome(nextAction, result)
          const failedIDs = new Set(result.failed.map((item) => item.thread.id))

          if (!outcome) {
            focusIntentRef.current = { kind: 'dismiss' }
            setDialogOpen(false)
            return
          }

          pendingOutcomeRef.current = outcome

          if (outcome.tone === 'success') {
            focusIntentRef.current = { kind: 'acted', ids: new Set(result.completed) }
            setSelection({ anchorID: null, selectedIDs: new Set() })
          } else {
            const firstFailed =
              projectOrderedIDs.find((id) => failedIDs.has(id)) ??
              result.failed[0]?.thread.id ??
              null

            focusIntentRef.current = { kind: 'failure', failed: failedIDs }
            setSelection({ anchorID: firstFailed, selectedIDs: failedIDs })
          }

          setDialogOpen(false)
        },
        onError: () => {
          focusIntentRef.current = { kind: 'dismiss' }
          const noun = targets.length === 1 ? 'thread' : 'threads'
          pendingOutcomeRef.current = {
            tone: 'error',
            title: `Could not ${threadActionVerb(nextAction)} ${targets.length} ${noun}`,
          }
          setDialogOpen(false)
        },
      }
    )
  }, [
    action,
    archiveBatch,
    batch,
    deleteBatch,
    navigate,
    params.spaceId,
    params.threadId,
    projectOrderedIDs,
    restoreFocus,
    selectedSpace?.id,
    snapshot,
  ])

  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      event.preventDefault()
      const intent = focusIntentRef.current
      const outcome = pendingOutcomeRef.current
      pendingOutcomeRef.current = null

      requestAnimationFrame(() => {
        if (outcome) showThreadActionOutcome(outcome)
        restoreFocus(intent)
      })
    },
    [restoreFocus]
  )

  useEffect(() => {
    setSelection({ anchorID: null, selectedIDs: new Set() })
    setDialogOpen(false)
  }, [params.spaceId])

  useEffect(() => {
    setSelection({ anchorID: null, selectedIDs: new Set() })
  }, [search])

  const threadsSucceeded = threadsQuery.isSuccess
  const archivedSucceeded = archivedQuery.isSuccess

  useEffect(() => {
    if (!threadsSucceeded || !archivedSucceeded) return
    const availableIDs = new Set(topLevelThreads.map((thread) => thread.id))
    const current = selectionRef.current
    const next = pruneSelection(current, availableIDs)
    if (next === current) return
    setSelection(next)
  }, [topLevelThreads, archivedSucceeded, threadsSucceeded])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (selection.selectedIDs.size === 0) return
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.repeat) return
      if (event.isComposing || event.keyCode === 229) return
      if (isTextEntryTarget(event.target)) return
      if (dialogOpen) return

      const wide = window.matchMedia('(min-width: 768px)').matches
      if (scope === 'sidebar' && !wide) return

      const sheetOpen = Boolean(document.querySelector('[data-slot="sheet-content"]'))
      if (scope === 'drawer' ? !sheetOpen : sheetOpen) return

      if (
        document.querySelector(
          '[data-slot="dialog-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"], [data-slot="popover-content"], [data-slot="hover-card-content"]'
        )
      ) {
        return
      }

      event.preventDefault()
      openDeleteConfirm()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [dialogOpen, openDeleteConfirm, scope, selection.selectedIDs.size])

  const selectSpace = (spaceID: string) => {
    saveLastSpace(spaceID)
    navigate(spaceActivationPath(spaceID, params.spaceId))
  }

  // The pinned sidebar is always mounted, so one listener covers the app shell
  // even when the Spaces section is collapsed or the mobile drawer is closed.
  useSpaceShortcuts({
    spaces: activeSpaces,
    onActivate: selectSpace,
    enabled: scope === 'sidebar',
  })

  const setSectionOpen = (section: SidebarSection, open: boolean) => {
    setOpenSections((current) => {
      const next = { ...current, [section]: open }
      saveSidebarSections(next)
      return next
    })
  }

  const renderThreadRow = (thread: ClaraThread, section: SidebarSectionView) => {
    const signals = mailboxSignals.get(thread.id)
    const attention = resolveAttentionKind(
      signals,
      threadModeOf(thread).kind,
      awaitingInput.has(thread.id)
    )
    const status = resolveThreadStatus({
      active: Boolean(activeQuery.data?.[thread.id]),
      attention: section.id === 'attention' || attention === 'question' ? attention : null,
    })
    const watchUnread = section.id === 'attention' || section.id === 'working'
    const unread = watchUnread && isThreadUnread(thread)
    const location = findThreadLocation(thread, spaceLocationList)
    const connection = harnesses.find((harness) => harness.harnessID === thread.harnessID)
    const harness = location
      ? {
          label: location.harnessLabel.trim() || location.harnessID,
          kind: location.harnessKind,
          host: harnessHostSummary(location.harnessHost),
          title: locationLabels.get(location.id),
        }
      : connection && {
          label: connection.label,
          kind: connection.kind,
          host: harnessHostSummary(connection.host),
        }
    const projectName = threadProjectLabel(thread, selectedSpace?.projects ?? [])
    const projectLabel = showProjectLabels && section.id !== 'drafts' ? projectName : undefined
    const waiting =
      Boolean(waitingQuery.data?.[thread.id]) ||
      (section.id === 'attention' && runningSubagentParents.has(thread.id))
    threadInfoEntriesRef.current.set(thread.id, {
      thread,
      harness,
      projectName,
      status,
      unread,
      waiting,
    })
    const swipeOpen =
      openThreadSurface?.threadID === thread.id && openThreadSurface.surface === 'swipe'
    const infoOpen =
      openThreadSurface?.threadID === thread.id && openThreadSurface.surface === 'info'
    const menuState = threadMenuStates.get(thread.id) ?? {}
    const contextTargets: ThreadMenuTarget[] =
      selection.selectedIDs.has(thread.id) && selectedThreads.length > 1
        ? selectedThreads.map((item) => ({
            thread: item,
            state: threadMenuStates.get(item.id) ?? {},
          }))
        : [{ thread, state: menuState }]
    return (
      <SidebarThreadRow
        key={thread.id}
        thread={thread}
        spaceID={selectedSpace?.id ?? thread.spaceID ?? ''}
        selected={thread.id === params.threadId}
        bulkSelected={selection.selectedIDs.has(thread.id)}
        status={status}
        waiting={waiting}
        unread={unread}
        canMarkUnread={watchUnread && !unread && thread.id !== params.threadId}
        onSelect={() => select(thread.id)}
        onExtend={() => extendTo(thread.id)}
        onContextTarget={() => targetRow(thread.id)}
        contextTargets={contextTargets}
        onNavigate={() => {
          closeThreadSurface()
          infoCardStore.dismiss()
          onNavigate?.()
        }}
        onRequestAction={requestAction}
        onRequestDelete={requestDelete}
        harness={harness}
        projectName={projectName}
        projectLabel={projectLabel}
        supportsHover={supportsHover}
        dimmed={section.id === 'attention' && dimmedAttentionIDs.has(thread.id)}
        docked={dockedSidebar}
        swipeOpen={swipeOpen}
        onSwipeOpenChange={(open) => {
          if (open) infoCardStore.dismiss()
          setThreadSurface(thread.id, 'swipe', open)
        }}
        infoOpen={infoOpen}
        onInfoOpenChange={(open) => {
          if (open) infoCardStore.dismiss()
          setThreadSurface(thread.id, 'info', open)
        }}
        linkRef={(element) => {
          if (element) rowRefs.current.set(thread.id, element)
          else rowRefs.current.delete(thread.id)
        }}
      />
    )
  }

  const renderEmptySection = (section: SidebarSectionView) => (
    <SidebarSectionEmptyState section={section.id} />
  )

  const renderArchivedThreadRows = (
    threads: readonly ClaraThread[],
    section: SidebarSectionView
  ) => {
    const { today, older } = splitArchivedThreadsByDay(threads, todayStart)
    return (
      <>
        {today.map((thread) => renderThreadRow(thread, section))}
        {today.length > 0 && older.length > 0 && <SidebarArchivedTodayDivider />}
        {older.map((thread) => renderThreadRow(thread, section))}
      </>
    )
  }

  const renderFlatThreadRows = (section: SidebarSectionView) => {
    if (section.threads.length === 0) return renderEmptySection(section)
    if (section.id === 'archived') return renderArchivedThreadRows(section.threads, section)
    return section.threads.map((thread) => renderThreadRow(thread, section))
  }

  const renderSectionBody = (section: SidebarSectionView) => {
    if (!section.groups) return renderFlatThreadRows(section)
    if (section.groups.length === 0) return renderEmptySection(section)

    return section.groups.map((group) => {
      const key = projectGroupKey(selectedSpace?.id ?? null, section.id, group.key)
      return (
        <div key={group.key} className="pb-1 last:pb-0">
          <SidebarProjectGroup
            group={group}
            open={searching || !collapsedProjectGroups.has(key)}
            onOpenChange={(next) => {
              if (!searching) setProjectGroupOpen(key, next)
            }}
            showAdd={section.id === 'attention'}
            addDisabled={createPending || !group.project?.locations.some(canStartIn)}
            onAddThread={() => {
              if (group.project) startNew(group.project)
            }}
          >
            {section.id === 'archived'
              ? renderArchivedThreadRows(group.threads, section)
              : group.threads.map((thread) => renderThreadRow(thread, section))}
          </SidebarProjectGroup>
        </div>
      )
    })
  }

  const renderSection = (section: SidebarSectionView) => {
    const heading = sidebarSectionHeading(section.label, sidebarSectionCountLabel(section))

    if (isSidebarSectionAlwaysExpanded(section.id)) {
      return (
        <div key={section.id} className="pb-2">
          <Text
            as="div"
            variant="micro"
            weight="medium"
            tone="muted"
            overline
            className="flex items-center gap-1.5 px-2.5 py-2.5 md:px-2 md:py-1.5"
          >
            <TrayIcon className="size-3.5 shrink-0 md:size-3" aria-hidden="true" />
            <Text as="span" variant="inherit" weight="medium" className="tabular-nums">
              {heading}
            </Text>
          </Text>
          {renderSectionBody(section)}
        </div>
      )
    }

    const open = searching || openSections[section.id]
    return (
      <SidebarDisclosure
        key={section.id}
        as="div"
        variant="sidebar"
        className="pb-2"
        title={heading}
        titleClassName="tabular-nums"
        open={open}
        onOpenChange={(next) => {
          if (!searching) setSectionOpen(section.id, next)
        }}
      >
        {renderSectionBody(section)}
        {section.id === 'archived' && archivedHasMore && (
          <div className="px-2 pb-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-full justify-center text-muted-foreground"
              onClick={() => void archivedQuery.fetchNextPage()}
              disabled={archivedQuery.isFetchingNextPage}
            >
              {archivedQuery.isFetchingNextPage ? (
                <>
                  <SpinnerIcon className="size-3.5 animate-spin" />
                  Loading…
                </>
              ) : (
                'Load more'
              )}
            </Button>
          </div>
        )}
      </SidebarDisclosure>
    )
  }

  return (
    <SidebarInfoCardStoreProvider store={infoCardStore}>
      <div
        ref={regionRef}
        data-navigation-region=""
        tabIndex={-1}
        className={cn(
          'flex min-h-0 flex-1 flex-col outline-none',
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset'
        )}
      >
        {scope === 'drawer' && (
          <div className="flex h-14 shrink-0 items-center gap-2 px-4">
            <ClaraMark className="size-7" />
            <Text as="span" variant="heading">
              <ClaraWordmark />
            </Text>
            <ConnectionHealth />
            {onNavigate && (
              <Button
                variant="ghost"
                size="icon"
                onClick={onNavigate}
                title="Close navigation"
                className="ml-auto size-11"
              >
                <XIcon className="size-5" />
                <span className="sr-only">Close navigation</span>
              </Button>
            )}
          </div>
        )}

        <ActiveSpacesSection
          spaces={activeSpaces}
          activeSpaceID={selectedSpace?.id ?? null}
          onActivate={selectSpace}
          onOpenSelector={() => setSpaceSelectorOpen(true)}
          onMove={moveActiveSpace}
          open={openSections.spaces}
          onOpenChange={(open) => setSectionOpen('spaces', open)}
        />

        <div className="mx-2.5 shrink-0 border-t md:mx-2" aria-hidden="true" />

        <div className="group/threads-row flex items-center gap-1.5 px-3 pb-2 pt-2 md:pt-3">
          <Text
            as="span"
            variant="caption"
            weight="medium"
            tone="muted"
            overline
            className="shrink-0 pl-2 group-has-data-[search-open=true]/threads-row:hidden md:pl-1"
          >
            Threads
          </Text>
          <SidebarThreadSearch
            ref={searchControlRef}
            value={search}
            pending={searchPending}
            onChange={setSearch}
          />
          <ThreadFilterButton
            active={threadFilter !== null}
            onClick={() => setThreadFilterOpen(true)}
            disabled={!selectedSpace}
          />
          <ThreadFilterDialog
            open={threadFilterOpen}
            onOpenChange={setThreadFilterOpen}
            spaceID={selectedSpace?.id ?? null}
            filter={threadFilter}
            groupByProject={groupByProject}
            projects={selectedSpace?.projects ?? []}
            locations={spaceLocationList}
            devices={selectedSpace?.devices ?? []}
            onApply={setThreadFilter}
            onGroupByProjectChange={setGroupByProject}
          />
          <Button
            size="icon"
            onClick={() => startNew()}
            disabled={!canStart || createPending}
            title={
              canStart || !selectedSpace?.projects.length
                ? 'New thread'
                : 'Every project in this space is offline'
            }
            className="size-11 shrink-0 md:size-8"
          >
            {createPending ? (
              <SpinnerIcon className="size-4 animate-spin" />
            ) : (
              <PlusIcon className="size-4" />
            )}
            <span className="sr-only">New thread</span>
          </Button>
        </div>

        <ThreadFilterSummary
          filter={threadFilter}
          onEdit={() => setThreadFilterOpen(true)}
          onClear={() => setThreadFilter(null)}
        />

        {selection.selectedIDs.size > 0 && (
          <span role="status" aria-live="polite" className="sr-only">
            {selection.selectedIDs.size === 1
              ? `1 thread selected`
              : `${selection.selectedIDs.size} threads selected`}
          </span>
        )}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div
            data-sidebar-scroll="primary"
            onScroll={closeThreadSurface}
            className={cn(
              'flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-none px-2.5 md:px-2',
              '[scrollbar-gutter:stable] [scrollbar-width:thin]'
            )}
          >
            <div className="shrink-0">
              {listPending && (
                <div className="space-y-2 p-2">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <Skeleton key={index} className="h-14 w-full md:h-11" />
                  ))}
                </div>
              )}

              {listChecking && (
                <Text
                  as="div"
                  role="status"
                  variant="caption"
                  tone="muted"
                  className="flex items-center gap-2 px-3 py-2"
                >
                  <SpinnerIcon className="size-3.5 shrink-0 animate-spin" />
                  Checking threads…
                </Text>
              )}

              {!listPending && threadsError && !threadsAvailable && (
                <Text as="div" variant="caption" tone="muted" className="p-3">
                  Could not load threads.{' '}
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 underline"
                    onClick={() => {
                      void threadsQuery.refetch()
                      void archivedQuery.refetch()
                    }}
                  >
                    Retry
                  </Button>
                  {threadsErrorDetail && (
                    <Text
                      as="span"
                      variant="micro"
                      className="mt-1 block break-words text-muted-foreground/70"
                    >
                      {threadsErrorDetail}
                    </Text>
                  )}
                </Text>
              )}

              {!listPending && !listChecking && !threadsError && renderableThreads.length === 0 && (
                <Text as="div" variant="caption" tone="muted" className="p-3">
                  {searchPending ? (
                    `Searching…`
                  ) : searching ? (
                    `No threads match your search.`
                  ) : threadFilter !== null ? (
                    <>
                      No threads match these filters.{' '}
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="h-auto p-0 underline"
                        onClick={() => setThreadFilter(null)}
                      >
                        Show all threads
                      </Button>
                    </>
                  ) : (
                    `No threads yet. Start a new one.`
                  )}
                </Text>
              )}

              {!listPending && threadsError && threadsAvailable && (
                <Text as="div" variant="micro" tone="muted" className="px-3 pb-2">
                  Could not refresh threads.{' '}
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 underline"
                    onClick={() => {
                      void threadsQuery.refetch()
                      void archivedQuery.refetch()
                    }}
                  >
                    Retry
                  </Button>
                  {threadsErrorDetail && (
                    <Text
                      as="span"
                      variant="inherit"
                      className="mt-0.5 block break-words text-muted-foreground/70"
                    >
                      {threadsErrorDetail}
                    </Text>
                  )}
                </Text>
              )}

              {!listPending &&
                !listChecking &&
                (!threadsError || threadsAvailable) &&
                sectionGroups.primary.map(renderSection)}
            </div>
          </div>

          {!listPending && !listChecking && (!threadsError || threadsAvailable) && (
            <div
              data-sidebar-pinned=""
              onScroll={closeThreadSurface}
              className={cn(
                'max-h-[45%] shrink-0 overflow-y-auto overscroll-none border-t px-2.5 pt-1 md:px-2',
                '[scrollbar-gutter:stable] [scrollbar-width:thin]'
              )}
            >
              {sectionGroups.pinned.map(renderSection)}
            </div>
          )}
        </div>

        <nav
          aria-label="Clara"
          className="flex h-[var(--bottom-bar-height)] shrink-0 items-center gap-1 border-t px-2.5 md:px-2"
        >
          {navItems.map((item) => {
            const Icon = item.icon
            const active = isSidebarNavItemActive(item, pathname)
            const needsAttention = item.key === 'panel' && panelNeedsAttention
            const count = item.key === 'running' ? runningCommandCount : 0
            const label =
              count > 0
                ? `${item.label}, ${count} active ${count === 1 ? 'command' : 'commands'}`
                : item.label
            return (
              <Fragment key={item.key}>
                {item.key === 'panel' && (
                  <MasterControlButton onBeforeOpen={scope === 'drawer' ? onNavigate : undefined} />
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Link
                      to={item.to}
                      state={returnState}
                      onClick={onNavigate}
                      data-navigation-item=""
                      aria-label={needsAttention ? `${label}, needs attention` : label}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex h-11 min-w-11 flex-1 items-center justify-center rounded-control transition-colors md:h-8 md:min-w-0',
                        'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        active
                          ? 'state-selected text-foreground'
                          : 'text-muted-foreground hover:state-hover hover:text-foreground'
                      )}
                    >
                      <span className="relative inline-flex">
                        <Icon
                          className={cn(
                            'size-5 md:size-4',
                            count > 0 && 'clara-work-pulse text-emerald-500'
                          )}
                        />
                        {needsAttention ? (
                          <span
                            aria-hidden="true"
                            className="absolute -right-1 -top-1 size-2 rounded-full bg-amber-500 ring-2 ring-sidebar"
                          />
                        ) : null}
                      </span>
                      <span className="sr-only">{item.label}</span>
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {needsAttention ? `${label} · needs attention` : label}
                  </TooltipContent>
                </Tooltip>
              </Fragment>
            )
          })}
        </nav>

        <SidebarInfoCardHost store={infoCardStore} docked={dockedSidebar} />

        <SpaceSelectorDialog
          open={spaceSelectorOpen}
          onOpenChange={setSpaceSelectorOpen}
          spaces={selectorSpaces}
          selectedIDs={displayedSpaceIDs}
          activeSpaceID={selectedSpace?.id ?? null}
          loading={spacesQuery.isLoading}
          onToggle={toggleActiveSpace}
          onNewSpace={() => {
            setSpaceSelectorOpen(false)
            setAddSpaceOpen(true)
          }}
        />

        <AddSpaceDialog open={addSpaceOpen} onOpenChange={setAddSpaceOpen} />

        <ThreadActionDialog
          action={action}
          open={dialogOpen}
          threads={snapshot}
          pending={action === 'snooze' && batch.isPending}
          onOpenChange={(open) => {
            if (!open) closeDialog()
          }}
          onCancel={closeDialog}
          onConfirm={confirmAction}
          onCloseAutoFocus={handleCloseAutoFocus}
        />
      </div>
    </SidebarInfoCardStoreProvider>
  )
}

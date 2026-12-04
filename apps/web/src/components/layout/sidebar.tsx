import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ChevronRight, Inbox, LayoutGrid, Loader2, Search, X } from 'lucide-react'
import type { ClaraProjectWorkspace, ClaraSession } from '@clara/api-contract'
import { toast } from 'sonner'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Input } from '@clara/ui/components/input'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { ClaraMark } from '@/components/brand/clara-mark'
import { ClaraWordmark } from '@/components/brand/clara-wordmark'
import { ConnectionHealth } from '@/components/layout/connection-health'
import { NewThreadMenu } from '@/components/layout/new-thread-menu'
import { AddProjectDialog } from '@/components/projects/add-project-dialog'
import { ActiveProjectsSection } from '@/components/projects/active-projects-section'
import { NewThreadModelDialog } from '@/components/chat/new-thread-model-dialog'
import { ProjectSelectorDialog } from '@/components/projects/project-selector-dialog'
import { isSidebarNavItemActive, visibleSidebarNavItems } from '@/components/layout/sidebar-nav'
import {
  isSidebarSectionAlwaysExpanded,
  sidebarSectionCountLabel,
  splitSidebarSections,
  visibleSidebarSections,
} from '@/components/layout/sidebar-sections'
import { SidebarSessionRow } from '@/components/layout/sidebar-session-row'
import { SessionActionDialog } from '@/components/sessions/session-action-dialog'
import { useAgentsForHarnessDetails } from '@/features/catalog/use-catalog'
import { useWorkspacePendingPermissions } from '@/features/chat/use-permissions'
import { usePruneEmptyDrafts } from '@/features/chat/use-prune-empty-drafts'
import { resolveAttentionKind } from '@/features/notifications/attention'
import { addActiveProject } from '@/features/projects/active-projects'
import { resolveActiveProject, resolveRouteProject } from '@/features/projects/active-project'
import { filterVisibleProjects, sortProjectsByRecency } from '@/features/projects/project-list'
import { useActiveProjects } from '@/features/projects/use-active-projects'
import { useProjectSessionPresence } from '@/features/projects/use-project-presence'
import { useShowEmptyProjects } from '@/features/projects/use-show-empty-projects'
import {
  isWorkspaceStartable,
  preferredDirectoryWorkspace,
  projectSessionWorkspaces,
  resolveProjectWorkspaceTarget,
  sessionDirectoryLabel,
  sessionWorkspace as findSessionWorkspace,
  uniqueWorkspaceDirectories,
  workspaceHarnessLabels,
  type WorkspaceDirectory,
} from '@/features/projects/project-workspaces'
import {
  findProject,
  useArchivedProjects,
  useHarnesses,
  useProjects,
} from '@/features/projects/use-projects'
import { resolveDeleteFocusTarget } from '@/features/sessions/delete-focus'
import { isArchivedSession } from '@/features/sessions/session-archive'
import {
  describeSessionActionOutcome,
  sessionActionVerb,
  useSessionAction,
  type SessionAction,
  type SessionActionOutcomeCopy,
} from '@/features/sessions/session-action'
import {
  groupSessionsByMailbox,
  mergeSessionLists,
  mergeSessionPages,
} from '@/features/sessions/session-sections'
import type { SessionBatchAction } from '@/features/sessions/session-menu'
import { resolveSessionStatus } from '@/features/sessions/session-status'
import {
  mergeSelectionAfterDelete,
  pruneSelection,
  selectRange,
  type SelectionState,
} from '@/features/sessions/session-selection'
import { isSnoozedSession } from '@/features/sessions/session-snooze'
import { isSubagentSession, runningSubagentParentIDs } from '@/features/sessions/session-subagents'
import { isSessionUnread } from '@/features/sessions/session-unread'
import { useDeleteSessions } from '@/features/sessions/use-delete-sessions'
import { useSessionMailboxSignals } from '@/features/sessions/use-session-mailbox'
import {
  useActiveSessions,
  useArchivedSessions,
  useSessions,
} from '@/features/sessions/use-sessions'
import { useStartSession } from '@/features/sessions/use-start-session'
import { useSessionWording } from '@/features/sessions/use-wording'
import { useSidebarWidthState } from '@/components/layout/sidebar-width'
import { useMediaQuery } from '@/hooks/use-media-query'
import { errorMessage } from '@/lib/errors'
import { isTextEntryTarget } from '@/lib/keyboard'
import { isDesktop } from '@/lib/runtime'
import { projectHomeOrChatPath, projectHomePath } from '@/lib/routes'
import {
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  readLastProject,
  readLastWorkspace,
  readSidebarSections,
  saveLastProject,
  saveSidebarSections,
  type SidebarSection,
} from '@/lib/storage'
import { cn } from '@clara/ui/lib/utils'

type SidebarSectionView = {
  id: SidebarSection
  label: string
  sessions: ClaraSession[]
  /** Older rows are available from the next cursor page. */
  hasMore?: boolean
}

type FocusIntent =
  | { kind: 'dismiss' }
  | { kind: 'deleted'; ids: ReadonlySet<string> }
  | { kind: 'acted'; ids: ReadonlySet<string> }
  | { kind: 'failure'; failed: ReadonlySet<string> }

function showSessionActionOutcome(outcome: SessionActionOutcomeCopy): void {
  if (outcome.tone === 'success') {
    toast.success(outcome.title)
  } else if (outcome.description) {
    toast.error(outcome.title, { description: outcome.description })
  } else {
    toast.error(outcome.title)
  }
}

export function Sidebar() {
  const sidebar = useSidebarWidthState()
  if (!sidebar) throw new Error('Sidebar must be used inside SidebarWidthProvider')
  const { width, dragging, handleProps } = sidebar

  return (
    <aside
      className="relative hidden shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground md:flex"
      style={{ width }}
    >
      <SidebarContent scope="sidebar" />
      <div
        {...handleProps}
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
  const { pathname } = useLocation()
  const navItems = visibleSidebarNavItems(isDesktop)
  const params = useParams<{ projectId: string; sessionId?: string }>()
  const { lowerSingular, lowerPlural } = useSessionWording()
  const projectsQuery = useProjects()
  const archivedProjectsQuery = useArchivedProjects()
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data])
  const resolutionProjects = useMemo(
    () => [...projects, ...(archivedProjectsQuery.data ?? [])],
    [archivedProjectsQuery.data, projects]
  )
  const { showEmpty } = useShowEmptyProjects()
  const [search, setSearch] = useState('')
  const [openSections, setOpenSections] = useState(readSidebarSections)
  const [selection, setSelection] = useState<SelectionState>({
    anchorID: null,
    selectedIDs: new Set(),
  })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [action, setAction] = useState<SessionAction>('delete')
  const [addProjectOpen, setAddProjectOpen] = useState(false)
  const [projectSelectorOpen, setProjectSelectorOpen] = useState(false)
  const [newThread, setNewThread] = useState<{
    directory: string
    workspaces: ClaraProjectWorkspace[]
  } | null>(null)
  const [newThreadOpen, setNewThreadOpen] = useState(false)
  const [snapshot, setSnapshot] = useState<ClaraSession[]>([])
  const searchInputRef = useRef<HTMLInputElement>(null)
  const rowRefs = useRef(new Map<string, HTMLAnchorElement>())
  const focusBeforeDialogRef = useRef<HTMLElement | null>(null)
  const beforeOrderRef = useRef<string[]>([])
  const pendingOutcomeRef = useRef<SessionActionOutcomeCopy | null>(null)
  const focusIntentRef = useRef<FocusIntent>({ kind: 'dismiss' })
  const batch = useSessionAction()
  const deleteBatch = useDeleteSessions()
  const searching = search.trim().length > 0

  const projectOptions = projects
  const projectIDs = useMemo(
    () =>
      projectOptions
        .filter((project) => project.workspaces.length > 0)
        .map((project) => project.id),
    [projectOptions]
  )
  const { hasSessions, incomplete: presenceIncomplete } = useProjectSessionPresence(
    projectIDs,
    !showEmpty
  )
  const visibleProjectOptions = useMemo(
    () => filterVisibleProjects(projectOptions, hasSessions, showEmpty, presenceIncomplete),
    [hasSessions, presenceIncomplete, projectOptions, showEmpty]
  )

  const selectedProject = useMemo(
    () => resolveActiveProject(resolutionProjects, params.projectId, readLastProject()),
    [params.projectId, resolutionProjects]
  )
  /** The project the route names, or null on the root start view. */
  const routeProjectID = useMemo(
    () => resolveRouteProject(resolutionProjects, params.projectId)?.id ?? null,
    [params.projectId, resolutionProjects]
  )
  const sessionWorkspaces = useMemo(
    () => projectSessionWorkspaces(selectedProject),
    [selectedProject]
  )
  const harnessLabels = useMemo(
    () => workspaceHarnessLabels(sessionWorkspaces),
    [sessionWorkspaces]
  )
  const lastWorkspaceID = selectedProject ? readLastWorkspace(selectedProject.id) : null
  const harnessesQuery = useHarnesses()
  const harnesses = useMemo(() => harnessesQuery.data ?? [], [harnessesQuery.data])
  const supportsHover = useMediaQuery('(hover: hover) and (pointer: fine)')
  const directoryRows = useMemo(
    () => uniqueWorkspaceDirectories(sessionWorkspaces, lastWorkspaceID),
    [lastWorkspaceID, sessionWorkspaces]
  )
  const showDirectoryLabels = directoryRows.length > 1
  const workspaceTarget = useMemo(
    () => resolveProjectWorkspaceTarget(selectedProject, lastWorkspaceID),
    [lastWorkspaceID, selectedProject]
  )
  const sessionWorkspace = workspaceTarget.workspace

  const { projectIDs: activeProjectIDs, toggle: toggleActiveProject } = useActiveProjects(
    projectOptions,
    selectedProject?.id ?? null,
    projectsQuery.isSuccess
  )
  const displayedProjectIDs = useMemo(
    () =>
      selectedProject ? addActiveProject(activeProjectIDs, selectedProject.id) : activeProjectIDs,
    [activeProjectIDs, selectedProject]
  )
  const activeProjects = useMemo(() => {
    const byID = new Map(projectOptions.map((project) => [project.id, project] as const))
    // The open project stays visible even when it is archived or newly empty.
    if (selectedProject) byID.set(selectedProject.id, selectedProject)
    return displayedProjectIDs.flatMap((projectID) => {
      const project = byID.get(projectID)
      return project ? [project] : []
    })
  }, [displayedProjectIDs, projectOptions, selectedProject])
  const selectorProjects = useMemo(() => {
    const byID = new Map(visibleProjectOptions.map((project) => [project.id, project] as const))
    if (selectedProject) byID.set(selectedProject.id, selectedProject)
    for (const projectID of activeProjectIDs) {
      const project = findProject(projectOptions, projectID)
      if (project) byID.set(project.id, project)
    }
    return sortProjectsByRecency([...byID.values()])
  }, [activeProjectIDs, projectOptions, selectedProject, visibleProjectOptions])

  const projectHasWorkspaces = Boolean(selectedProject?.workspaces.length)
  const sessionsQuery = useSessions(selectedProject?.id ?? null, search, projectHasWorkspaces)
  /** New-thread defaults must not follow the search filter. */
  const recentSessionsQuery = useSessions(selectedProject?.id ?? null, '', projectHasWorkspaces)
  const archivedQuery = useArchivedSessions(
    selectedProject?.id ?? null,
    search,
    projectHasWorkspaces
  )

  // Only a project named by the route or chosen in the sidebar is remembered.
  // A derived fallback must never overwrite the person's last project.
  useEffect(() => {
    if (routeProjectID) saveLastProject(routeProjectID)
  }, [routeProjectID])

  const sessions = useMemo(() => sessionsQuery.data?.data ?? [], [sessionsQuery.data])
  const recentSessions = useMemo(
    () => recentSessionsQuery.data?.data ?? [],
    [recentSessionsQuery.data]
  )
  const archivedSessions = useMemo(
    () => mergeSessionPages(archivedQuery.data?.pages.map((page) => page.data) ?? []),
    [archivedQuery.data]
  )
  const allSessions = useMemo(
    () => mergeSessionLists(sessions, archivedSessions),
    [sessions, archivedSessions]
  )
  const childHarnessIDs = useMemo(
    () =>
      allSessions.flatMap((session) =>
        session.parentID && session.harnessID ? [session.harnessID] : []
      ),
    [allSessions]
  )
  const agentsByHarness = useAgentsForHarnessDetails(childHarnessIDs)
  const topLevelSessions = useMemo(
    () =>
      allSessions.filter((session) => {
        const agents = session.harnessID ? agentsByHarness.get(session.harnessID)?.data : undefined
        return !isSubagentSession(session, agents)
      }),
    [agentsByHarness, allSessions]
  )

  const activeQuery = useActiveSessions()
  const runningSubagentParents = useMemo(
    () =>
      runningSubagentParentIDs(
        allSessions,
        (session) => (session.harnessID ? agentsByHarness.get(session.harnessID)?.data : undefined),
        activeQuery.data
      ),
    [activeQuery.data, agentsByHarness, allSessions]
  )
  const mailboxSessions = useMemo(
    () =>
      topLevelSessions.filter(
        (session) => !isArchivedSession(session) && !isSnoozedSession(session)
      ),
    [topLevelSessions]
  )
  const { signals: mailboxSignals, pending: mailboxesPending } =
    useSessionMailboxSignals(mailboxSessions)

  usePruneEmptyDrafts({
    sessions: mailboxSessions,
    signals: mailboxSignals,
    running: activeQuery.data,
    enabled: !mailboxesPending && !params.sessionId,
  })

  const { requests: permissions } = useWorkspacePendingPermissions(selectedProject?.workspaces)
  const awaitingInput = useMemo(
    () => new Set(permissions.map((request) => request.sessionID)),
    [permissions]
  )

  const grouped = useMemo(
    // Group the full list: archived and snoozed sessions are filtered out of the
    // mailbox pool above, but they still need their own sections.
    () => groupSessionsByMailbox(topLevelSessions, mailboxSignals, activeQuery.data, awaitingInput),
    [topLevelSessions, mailboxSignals, activeQuery.data, awaitingInput]
  )

  const sections = useMemo<SidebarSectionView[]>(
    () => [
      { id: 'inbox', label: 'Inbox', sessions: grouped.inbox },
      { id: 'drafts', label: 'Drafts', sessions: grouped.drafts },
      { id: 'outbox', label: 'Outbox', sessions: grouped.outbox },
      { id: 'snoozed', label: 'Snoozed', sessions: grouped.snoozed },
      {
        id: 'archived',
        label: 'Archived',
        sessions: grouped.archived,
        hasMore: archivedQuery.hasNextPage,
      },
    ],
    [archivedQuery.hasNextPage, grouped]
  )

  const visibleSections = useMemo(() => visibleSidebarSections(sections), [sections])
  const sectionGroups = useMemo(() => splitSidebarSections(visibleSections), [visibleSections])

  const renderedIDs = useMemo(() => {
    const ids: string[] = []
    for (const section of sections) {
      if (searching || isSidebarSectionAlwaysExpanded(section.id) || openSections[section.id]) {
        for (const session of section.sessions) ids.push(session.id)
      }
    }
    return ids
  }, [openSections, searching, sections])

  const projectOrderedIDs = useMemo(
    () => sections.flatMap((section) => section.sessions.map((session) => session.id)),
    [sections]
  )

  const sessionByID = useMemo(
    () => new Map(topLevelSessions.map((session) => [session.id, session])),
    [topLevelSessions]
  )

  const selectedSessions = useMemo(
    () =>
      projectOrderedIDs.flatMap((id) => {
        const session = sessionByID.get(id)
        return session && selection.selectedIDs.has(id) ? [session] : []
      }),
    [projectOrderedIDs, selection.selectedIDs, sessionByID]
  )

  const renderedIDsRef = useRef(renderedIDs)
  renderedIDsRef.current = renderedIDs

  const selectionRef = useRef(selection)
  selectionRef.current = selection

  const latest = topLevelSessions[0]
  const { startSession: newSession, pending: createPending } = useStartSession({
    projectID: selectedProject?.id,
    workspace: sessionWorkspace,
    agent: latest?.agent,
  })

  const startableWorkspaces = (directory: WorkspaceDirectory) =>
    directory.workspaces.filter((workspace) => isWorkspaceStartable(workspace))

  const chooseDirectory = (directory: WorkspaceDirectory) => {
    const candidates = startableWorkspaces(directory)
    if (candidates.length === 0) return
    if (candidates.length === 1) {
      newSession(candidates[0])
      return
    }
    const preferred = preferredDirectoryWorkspace(directory, recentSessions)
    if (preferred) {
      newSession(preferred)
      return
    }
    setNewThread({ directory: directory.directory, workspaces: [...directory.workspaces] })
    setNewThreadOpen(true)
  }

  const startChosenThread = (
    workspace: ClaraProjectWorkspace,
    selection: { providerID: string; modelID: string }
  ) => {
    newSession(workspace, {
      model: { id: selection.modelID, providerID: selection.providerID },
    })
  }

  const sessionsLoading = sessionsQuery.isLoading || archivedQuery.isLoading
  const sessionsError = sessionsQuery.isError || archivedQuery.isError
  const sessionsAvailable = sessionsQuery.data !== undefined || archivedQuery.data !== undefined
  const sessionsErrorDetail = sessionsError
    ? errorMessage(sessionsQuery.error ?? archivedQuery.error)
    : null
  const listPending = sessionsLoading || (mailboxSessions.length > 0 && mailboxesPending)

  const projectOrderedIDsRef = useRef(projectOrderedIDs)
  projectOrderedIDsRef.current = projectOrderedIDs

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
      nextAction: SessionAction,
      sessions: readonly ClaraSession[],
      focusTarget?: HTMLElement | null
    ) => {
      focusIntentRef.current = { kind: 'dismiss' }
      beforeOrderRef.current = projectOrderedIDsRef.current
      pendingOutcomeRef.current = null
      const active = document.activeElement
      focusBeforeDialogRef.current = focusTarget ?? (active instanceof HTMLElement ? active : null)
      setAction(nextAction)
      setSnapshot([...sessions])
      setDialogOpen(true)
    },
    []
  )

  const openDeleteConfirm = useCallback(() => {
    if (selectedSessions.length === 0) {
      toast.message(`Select ${lowerPlural} to delete.`)
      return
    }

    beginAction('delete', selectedSessions)
  }, [beginAction, lowerPlural, selectedSessions])

  const requestDelete = useCallback(
    (session: ClaraSession) =>
      beginAction('delete', [session], rowRefs.current.get(session.id) ?? null),
    [beginAction]
  )

  const requestAction = useCallback(
    (nextAction: SessionBatchAction, sessions: readonly ClaraSession[]) => {
      beginAction(nextAction, sessions)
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
      searchInputRef.current?.focus()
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
      searchInputRef.current?.focus()
      return
    }

    const previous = focusBeforeDialogRef.current
    if (
      previous?.isConnected &&
      previous instanceof HTMLElement &&
      previous.dataset.sidebarSessionId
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

    searchInputRef.current?.focus()
  }, [])

  const confirmAction = useCallback(() => {
    const targets = snapshot
    const nextAction = action
    if (targets.length === 0) return
    if (nextAction !== 'delete' && batch.isPending) return

    if (nextAction === 'delete') {
      setDialogOpen(false)
      deleteBatch.mutate(targets, {
        onSuccess: (result) => {
          const outcome = describeSessionActionOutcome(
            'delete',
            { completed: result.deleted, failed: result.failed },
            { lowerSingular, lowerPlural }
          )
          if (outcome) showSessionActionOutcome(outcome)

          const completedIDs = new Set(result.deleted)
          const failedIDs = new Set(result.failed.map((item) => item.session.id))
          const firstFailed =
            projectOrderedIDs.find((id) => failedIDs.has(id)) ??
            result.failed[0]?.session.id ??
            null

          setSelection((current) =>
            mergeSelectionAfterDelete(current, completedIDs, failedIDs, firstFailed)
          )

          const projectID = params.projectId ?? selectedProject?.id ?? targets[0]?.projectID
          if (params.sessionId && completedIDs.has(params.sessionId)) {
            navigate(projectHomeOrChatPath(projectID))
          }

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
          const noun = targets.length === 1 ? lowerSingular : lowerPlural
          toast.error(`Could not delete ${targets.length} ${noun}`)
        },
      })
      return
    }

    batch.mutate(
      { action: nextAction, sessions: targets },
      {
        onSuccess: (result) => {
          const outcome = describeSessionActionOutcome(nextAction, result, {
            lowerSingular,
            lowerPlural,
          })
          const failedIDs = new Set(result.failed.map((item) => item.session.id))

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
              result.failed[0]?.session.id ??
              null

            focusIntentRef.current = { kind: 'failure', failed: failedIDs }
            setSelection({ anchorID: firstFailed, selectedIDs: failedIDs })
          }

          setDialogOpen(false)
        },
        onError: () => {
          focusIntentRef.current = { kind: 'dismiss' }
          const noun = targets.length === 1 ? lowerSingular : lowerPlural
          pendingOutcomeRef.current = {
            tone: 'error',
            title: `Could not ${sessionActionVerb(nextAction)} ${targets.length} ${noun}`,
          }
          setDialogOpen(false)
        },
      }
    )
  }, [
    action,
    batch,
    deleteBatch,
    lowerPlural,
    lowerSingular,
    navigate,
    params.projectId,
    params.sessionId,
    projectOrderedIDs,
    restoreFocus,
    selectedProject?.id,
    snapshot,
  ])

  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      event.preventDefault()
      const intent = focusIntentRef.current
      const outcome = pendingOutcomeRef.current
      pendingOutcomeRef.current = null

      requestAnimationFrame(() => {
        if (outcome) showSessionActionOutcome(outcome)
        restoreFocus(intent)
      })
    },
    [restoreFocus]
  )

  useEffect(() => {
    setSelection({ anchorID: null, selectedIDs: new Set() })
    setDialogOpen(false)
  }, [params.projectId])

  useEffect(() => {
    setSelection({ anchorID: null, selectedIDs: new Set() })
  }, [search])

  const sessionsSucceeded = sessionsQuery.isSuccess
  const archivedSucceeded = archivedQuery.isSuccess

  useEffect(() => {
    if (!sessionsSucceeded || !archivedSucceeded) return
    const availableIDs = new Set(topLevelSessions.map((session) => session.id))
    const current = selectionRef.current
    const next = pruneSelection(current, availableIDs)
    if (next === current) return
    setSelection(next)
  }, [topLevelSessions, archivedSucceeded, sessionsSucceeded])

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

  const selectProject = (projectID: string) => {
    saveLastProject(projectID)
    navigate(projectHomePath(projectID))
    onNavigate?.()
  }

  const setSectionOpen = (section: SidebarSection, open: boolean) => {
    setOpenSections((current) => {
      const next = { ...current, [section]: open }
      saveSidebarSections(next)
      return next
    })
  }

  const renderSessionRows = (section: SidebarSectionView) => {
    if (section.sessions.length === 0) {
      return (
        <div className="px-2 py-1 text-sm text-muted-foreground md:text-[11px]">
          {section.id === 'inbox' ? 'Nothing to review' : `No ${lowerPlural}`}
        </div>
      )
    }

    return section.sessions.map((session) => {
      const signals = mailboxSignals.get(session.id)
      const attention = resolveAttentionKind(signals, session.agent, awaitingInput.has(session.id))
      const status = resolveSessionStatus({
        active: Boolean(activeQuery.data?.[session.id]),
        attention: section.id === 'inbox' || attention === 'question' ? attention : null,
      })
      const watchUnread = section.id === 'inbox' || section.id === 'outbox'
      const unread = watchUnread && isSessionUnread(session)
      const workspace = findSessionWorkspace(session, sessionWorkspaces)
      const harnessLabel = workspace
        ? harnessLabels.get(workspace.id)
        : harnesses.find((harness) => harness.harnessID === session.harnessID)?.label
      const directoryLabel =
        showDirectoryLabels && section.id !== 'drafts'
          ? sessionDirectoryLabel(session, sessionWorkspaces)
          : undefined
      return (
        <SidebarSessionRow
          key={session.id}
          session={session}
          projectID={selectedProject?.id ?? session.projectID}
          selected={session.id === params.sessionId}
          bulkSelected={selection.selectedIDs.has(session.id)}
          status={status}
          subagentsRunning={section.id === 'inbox' && runningSubagentParents.has(session.id)}
          unread={unread}
          canMarkUnread={watchUnread && !unread && session.id !== params.sessionId}
          onSelect={() => select(session.id)}
          onExtend={() => extendTo(session.id)}
          onContextTarget={() => targetRow(session.id)}
          contextSessions={
            selection.selectedIDs.has(session.id) && selectedSessions.length > 1
              ? selectedSessions
              : [session]
          }
          onNavigate={onNavigate}
          onRequestAction={requestAction}
          onRequestDelete={requestDelete}
          harnessLabel={harnessLabel}
          canonicalDirectory={workspace?.canonical ?? workspace?.directory}
          directoryLabel={directoryLabel}
          supportsHover={supportsHover}
          linkRef={(element) => {
            if (element) rowRefs.current.set(session.id, element)
            else rowRefs.current.delete(session.id)
          }}
        />
      )
    })
  }

  const renderSection = (section: SidebarSectionView) => {
    const count = sidebarSectionCountLabel(section, { hideEmpty: section.id === 'inbox' })

    if (isSidebarSectionAlwaysExpanded(section.id)) {
      return (
        <div key={section.id} className="pb-2">
          <div className="flex items-center gap-1.5 px-2.5 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground md:px-2 md:py-1.5 md:text-[10px]">
            <Inbox className="size-3.5 shrink-0 md:size-3" aria-hidden="true" />
            <span>{section.label}</span>
            {count !== null && (
              <span className="ml-auto min-w-4 pr-1 text-right tabular-nums">{count}</span>
            )}
          </div>
          {renderSessionRows(section)}
        </div>
      )
    }

    const open = searching || openSections[section.id]
    return (
      <div key={section.id} className="pb-2">
        <Collapsible
          open={open}
          onOpenChange={(next) => {
            if (!searching) setSectionOpen(section.id, next)
          }}
        >
          <CollapsibleTrigger className="flex w-full items-center gap-1.5 rounded-md px-2.5 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-foreground md:px-2 md:py-1.5 md:text-[10px]">
            <ChevronRight
              className={cn(
                'size-3.5 shrink-0 transition-transform md:size-3',
                open && 'rotate-90'
              )}
            />
            <span>{section.label}</span>
            {count !== null && (
              <span className="ml-auto min-w-4 pr-1 text-right tabular-nums">{count}</span>
            )}
          </CollapsibleTrigger>
          <CollapsibleContent>
            {renderSessionRows(section)}
            {section.id === 'archived' && archivedQuery.hasNextPage && (
              <div className="px-2 pb-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-full justify-center text-xs text-muted-foreground"
                  onClick={() => void archivedQuery.fetchNextPage()}
                  disabled={archivedQuery.isFetchingNextPage}
                >
                  {archivedQuery.isFetchingNextPage ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Loading…
                    </>
                  ) : (
                    'Load more'
                  )}
                </Button>
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>
      </div>
    )
  }

  return (
    <>
      {scope === 'drawer' && (
        <div className="flex h-14 shrink-0 items-center gap-2 px-4">
          <ClaraMark className="size-7" />
          <ClaraWordmark className="text-[1.125rem]" />
          <ConnectionHealth />
          {onNavigate && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onNavigate}
              title="Close navigation"
              className="ml-auto size-11"
            >
              <X className="size-5" />
              <span className="sr-only">Close navigation</span>
            </Button>
          )}
        </div>
      )}

      <NewThreadModelDialog
        open={newThreadOpen && newThread != null}
        onOpenChange={(open) => {
          setNewThreadOpen(open)
          if (!open) setNewThread(null)
        }}
        directory={newThread?.directory ?? ''}
        workspaces={newThread?.workspaces ?? []}
        harnesses={harnesses}
        onStart={startChosenThread}
      />

      <div className="flex items-center gap-1.5 px-3 pb-2 pt-2 md:pt-3">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground md:left-2.5 md:size-3.5" />
          <Input
            ref={searchInputRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Search ${lowerPlural}`}
            className="h-10 pl-9 pr-14 text-base md:h-8 md:pl-8 md:pr-8 md:text-xs"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground md:size-5 max-md:size-11"
            >
              <X className="size-4 md:size-3.5 max-md:size-5" />
            </button>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setProjectSelectorOpen(true)}
          title="Projects"
          className="size-11 shrink-0 md:size-8"
        >
          <LayoutGrid className="size-5 md:size-4" />
          <span className="sr-only">Projects</span>
        </Button>
        <NewThreadMenu
          directories={directoryRows}
          noun={lowerSingular}
          disabled={!selectedProject}
          pending={createPending}
          onChoose={chooseDirectory}
        />
      </div>

      <ActiveProjectsSection
        projects={activeProjects}
        activeProjectID={selectedProject?.id ?? null}
        onActivate={selectProject}
        open={openSections.projects}
        onOpenChange={(open) => setSectionOpen('projects', open)}
      />

      {activeProjects.length > 0 && (
        <div className="mx-2.5 shrink-0 border-t md:mx-2" aria-hidden="true" />
      )}

      {selection.selectedIDs.size > 0 && (
        <span role="status" aria-live="polite" className="sr-only">
          {selection.selectedIDs.size === 1
            ? `1 ${lowerSingular} selected`
            : `${selection.selectedIDs.size} ${lowerPlural} selected`}
        </span>
      )}

      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 md:px-2',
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

          {!listPending && sessionsError && !sessionsAvailable && (
            <div className="p-3 text-sm text-muted-foreground md:text-xs">
              Could not load {lowerPlural}.{' '}
              <button
                className="underline"
                onClick={() => {
                  void sessionsQuery.refetch()
                  void archivedQuery.refetch()
                }}
              >
                Retry
              </button>
              {sessionsErrorDetail && (
                <span className="mt-1 block break-words text-[10px] text-muted-foreground/70">
                  {sessionsErrorDetail}
                </span>
              )}
            </div>
          )}

          {!listPending && sessionsError && sessionsAvailable && (
            <div className="px-3 pb-2 text-[10px] text-muted-foreground md:text-[11px]">
              Could not refresh {lowerPlural}.{' '}
              <button
                className="underline"
                onClick={() => {
                  void sessionsQuery.refetch()
                  void archivedQuery.refetch()
                }}
              >
                Retry
              </button>
              {sessionsErrorDetail && (
                <span className="mt-0.5 block break-words text-muted-foreground/70">
                  {sessionsErrorDetail}
                </span>
              )}
            </div>
          )}

          {!listPending && !sessionsError && topLevelSessions.length === 0 && (
            <div className="p-3 text-sm text-muted-foreground md:text-xs">
              {search
                ? `No ${lowerPlural} match your search.`
                : `No ${lowerPlural} yet. Start a new one.`}
            </div>
          )}

          {!listPending &&
            (!sessionsError || sessionsAvailable) &&
            sectionGroups.primary.map(renderSection)}
        </div>

        {!listPending && (!sessionsError || sessionsAvailable) && (
          <div className="mt-auto shrink-0 border-t pt-1">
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
          return (
            <Tooltip key={item.key}>
              <TooltipTrigger asChild>
                <Link
                  to={item.to}
                  onClick={onNavigate}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-11 min-w-11 flex-1 items-center justify-center rounded-md transition-colors md:h-8 md:min-w-0',
                    'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-accent text-foreground'
                      : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'
                  )}
                >
                  <Icon className="size-5 md:size-4" />
                  <span className="sr-only">{item.label}</span>
                </Link>
              </TooltipTrigger>
              <TooltipContent side="top">{item.label}</TooltipContent>
            </Tooltip>
          )
        })}
      </nav>

      <ProjectSelectorDialog
        open={projectSelectorOpen}
        onOpenChange={setProjectSelectorOpen}
        projects={selectorProjects}
        selectedIDs={displayedProjectIDs}
        activeProjectID={selectedProject?.id ?? null}
        loading={projectsQuery.isLoading}
        onToggle={toggleActiveProject}
        onNewProject={() => {
          setProjectSelectorOpen(false)
          setAddProjectOpen(true)
        }}
      />

      <AddProjectDialog open={addProjectOpen} onOpenChange={setAddProjectOpen} />

      <SessionActionDialog
        action={action}
        open={dialogOpen}
        sessions={snapshot}
        pending={action === 'delete' ? false : batch.isPending}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
        onCancel={closeDialog}
        onConfirm={confirmAction}
        onCloseAutoFocus={handleCloseAutoFocus}
      />
    </>
  )
}

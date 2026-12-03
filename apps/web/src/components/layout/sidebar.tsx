import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FolderGit2,
  FolderPlus,
  Inbox,
  Loader2,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react'
import type { ClaraProjectWorkspace, ClaraSession } from '@clara/api-contract'
import { toast } from 'sonner'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { Input } from '@clara/ui/components/input'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { AddProjectDialog } from '@/components/projects/add-project-dialog'
import { NewThreadModelDialog } from '@/components/chat/new-thread-model-dialog'
import { ProjectAvatar } from '@/components/projects/project-avatar'
import { isSidebarNavItemActive, visibleSidebarNavItems } from '@/components/layout/sidebar-nav'
import {
  isSidebarSectionAlwaysExpanded,
  splitSidebarSections,
  visibleSidebarSections,
} from '@/components/layout/sidebar-sections'
import { SidebarSessionRow } from '@/components/layout/sidebar-session-row'
import { SessionActionDialog } from '@/components/sessions/session-action-dialog'
import { useWorkspacePendingPermissions } from '@/features/chat/use-permissions'
import { usePruneEmptyDrafts } from '@/features/chat/use-prune-empty-drafts'
import { resolveAttentionKind } from '@/features/notifications/attention'
import {
  filterVisibleProjects,
  projectLabel,
  projectSwitcherWorkspaceLabel,
  recentProjects,
} from '@/features/projects/project-list'
import { useProjectSessionPresence } from '@/features/projects/use-project-presence'
import { useShowEmptyProjects } from '@/features/projects/use-show-empty-projects'
import {
  isWorkspaceStartable,
  preferredDirectoryWorkspace,
  projectSessionWorkspaces,
  resolveProjectWorkspaceTarget,
  uniqueWorkspaceDirectories,
  workspaceHarnessLabels,
  type WorkspaceDirectory,
} from '@/features/projects/project-workspaces'
import { findProject, useHarnesses, useProjects } from '@/features/projects/use-projects'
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
  pruneSelection,
  selectRange,
  type SelectionState,
} from '@/features/sessions/session-selection'
import { isSnoozedSession } from '@/features/sessions/session-snooze'
import { isSessionUnread } from '@/features/sessions/session-unread'
import { useSessionMailboxSignals } from '@/features/sessions/use-session-mailbox'
import {
  useActiveSessions,
  useArchivedSessions,
  useSessions,
} from '@/features/sessions/use-sessions'
import { useStartSession } from '@/features/sessions/use-start-session'
import { useSessionWording } from '@/features/sessions/use-wording'
import { useSidebarWidthState } from '@/components/layout/sidebar-width'
import { errorMessage } from '@/lib/errors'
import { isTextEntryTarget } from '@/lib/keyboard'
import { isDesktop } from '@/lib/runtime'
import { CHAT_PATH, projectHomePath, settingsProjectPath } from '@/lib/routes'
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
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data])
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
  const pendingNavigationRef = useRef<string | null>(null)
  const focusIntentRef = useRef<
    | { kind: 'dismiss' }
    | { kind: 'deleted'; ids: ReadonlySet<string> }
    | { kind: 'acted'; ids: ReadonlySet<string> }
    | { kind: 'failure'; failed: ReadonlySet<string> }
  >({ kind: 'dismiss' })
  const batch = useSessionAction()
  const searching = search.trim().length > 0

  const projectOptions = projects
  const projectIDs = useMemo(
    () =>
      projectOptions
        .filter((project) => project.workspaces.length > 0)
        .map((project) => project.id),
    [projectOptions]
  )
  const {
    hasSessions,
    incomplete: presenceIncomplete,
    pending: presencePending,
  } = useProjectSessionPresence(projectIDs, !showEmpty)
  const visibleProjectOptions = useMemo(
    () => filterVisibleProjects(projectOptions, hasSessions, showEmpty, presenceIncomplete),
    [hasSessions, presenceIncomplete, projectOptions, showEmpty]
  )

  const selectedProject = useMemo(() => {
    const fromUrl = findProject(projects, params.projectId)
    if (fromUrl) return fromUrl
    return findProject(projects, readLastProject()) ?? projectOptions[0] ?? null
  }, [params.projectId, projectOptions, projects])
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
  const directoryRows = useMemo(
    () => uniqueWorkspaceDirectories(sessionWorkspaces, lastWorkspaceID),
    [lastWorkspaceID, sessionWorkspaces]
  )
  const workspaceTarget = useMemo(
    () => resolveProjectWorkspaceTarget(selectedProject, lastWorkspaceID),
    [lastWorkspaceID, selectedProject]
  )
  const sessionWorkspace = workspaceTarget.workspace

  const recentProjectOptions = useMemo(() => {
    const options =
      !showEmpty &&
      selectedProject &&
      !visibleProjectOptions.some((project) => project.id === selectedProject.id)
        ? [...visibleProjectOptions, selectedProject]
        : visibleProjectOptions
    return recentProjects(options, selectedProject?.id)
  }, [selectedProject, showEmpty, visibleProjectOptions])

  const projectsPending = projectsQuery.isLoading || (!showEmpty && presencePending)

  const projectHasWorkspaces = Boolean(selectedProject?.workspaces.length)
  const sessionsQuery = useSessions(selectedProject?.id ?? null, search, projectHasWorkspaces)
  /** New-thread defaults must not follow the search filter. */
  const recentSessionsQuery = useSessions(selectedProject?.id ?? null, '', projectHasWorkspaces)
  const archivedQuery = useArchivedSessions(
    selectedProject?.id ?? null,
    search,
    projectHasWorkspaces
  )

  useEffect(() => {
    if (selectedProject) saveLastProject(selectedProject.id)
  }, [selectedProject])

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

  const activeQuery = useActiveSessions()
  const mailboxSessions = useMemo(
    () =>
      allSessions.filter((session) => !isArchivedSession(session) && !isSnoozedSession(session)),
    [allSessions]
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
    () => groupSessionsByMailbox(allSessions, mailboxSignals, activeQuery.data, awaitingInput),
    [allSessions, mailboxSignals, activeQuery.data, awaitingInput]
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
    () => new Map(allSessions.map((session) => [session.id, session])),
    [allSessions]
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

  const latest = sessions[0]
  const { startSession: newSession, pending: createPending } = useStartSession({
    projectID: selectedProject?.id,
    workspace: sessionWorkspace,
    agent: latest?.agent,
  })

  const startableWorkspaces = (directory: WorkspaceDirectory) =>
    directory.workspaces.filter((workspace) => isWorkspaceStartable(workspace))
  const noStartableDirectory = directoryRows.every(
    (directory) => startableWorkspaces(directory).length === 0
  )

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
      pendingNavigationRef.current = null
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

  const confirmAction = useCallback(() => {
    const targets = snapshot
    const nextAction = action
    if (targets.length === 0 || batch.isPending) return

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
            focusIntentRef.current =
              nextAction === 'delete'
                ? { kind: 'deleted', ids: new Set(result.completed) }
                : { kind: 'acted', ids: new Set(result.completed) }
            setSelection({ anchorID: null, selectedIDs: new Set() })
          } else {
            const firstFailed =
              projectOrderedIDs.find((id) => failedIDs.has(id)) ??
              result.failed[0]?.session.id ??
              null

            focusIntentRef.current = { kind: 'failure', failed: failedIDs }
            setSelection({ anchorID: firstFailed, selectedIDs: failedIDs })
          }

          if (
            nextAction === 'delete' &&
            params.sessionId &&
            result.completed.includes(params.sessionId)
          ) {
            pendingNavigationRef.current = CHAT_PATH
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
          pendingNavigationRef.current = null
          setDialogOpen(false)
        },
      }
    )
  }, [action, batch, lowerPlural, lowerSingular, params.sessionId, projectOrderedIDs, snapshot])

  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      event.preventDefault()
      const intent = focusIntentRef.current
      const outcome = pendingOutcomeRef.current
      const navigation = pendingNavigationRef.current
      pendingOutcomeRef.current = null
      pendingNavigationRef.current = null

      requestAnimationFrame(() => {
        if (outcome?.tone === 'success') {
          toast.success(outcome.title)
        } else if (outcome?.description) {
          toast.error(outcome.title, { description: outcome.description })
        } else if (outcome) {
          toast.error(outcome.title)
        }

        if (navigation) navigate(navigation)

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
      })
    },
    [navigate]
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
    const availableIDs = new Set(allSessions.map((session) => session.id))
    const current = selectionRef.current
    const next = pruneSelection(current, availableIDs)
    if (next === current) return
    setSelection(next)
  }, [allSessions, archivedSucceeded, sessionsSucceeded])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (selection.selectedIDs.size === 0) return
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.repeat) return
      if (event.isComposing || event.keyCode === 229) return
      if (isTextEntryTarget(event.target)) return
      if (dialogOpen || batch.isPending) return

      const wide = window.matchMedia('(min-width: 768px)').matches
      if (scope === 'sidebar' && !wide) return

      const sheetOpen = Boolean(document.querySelector('[data-slot="sheet-content"]'))
      if (scope === 'drawer' ? !sheetOpen : sheetOpen) return

      if (
        document.querySelector(
          '[data-slot="dialog-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"], [data-slot="popover-content"]'
        )
      ) {
        return
      }

      event.preventDefault()
      openDeleteConfirm()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [batch.isPending, dialogOpen, openDeleteConfirm, scope, selection.selectedIDs.size])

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

  const collapsibleSections = visibleSections.filter(
    (section) => !isSidebarSectionAlwaysExpanded(section.id)
  )
  const allSectionsOpen = collapsibleSections.every((section) => openSections[section.id])
  const toggleAllSections = () => {
    const open = !allSectionsOpen
    const next = { ...openSections }
    for (const section of collapsibleSections) next[section.id] = open
    saveSidebarSections(next)
    setOpenSections(next)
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
        snoozed: section.id === 'snoozed',
        active: Boolean(activeQuery.data?.[session.id]),
        attention: section.id === 'inbox' || attention === 'question' ? attention : null,
      })
      return (
        <SidebarSessionRow
          key={session.id}
          session={session}
          projectID={selectedProject?.id ?? session.projectID}
          selected={session.id === params.sessionId}
          bulkSelected={selection.selectedIDs.has(session.id)}
          status={status}
          unread={section.id === 'inbox' && isSessionUnread(session)}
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
          linkRef={(element) => {
            if (element) rowRefs.current.set(session.id, element)
            else rowRefs.current.delete(session.id)
          }}
        />
      )
    })
  }

  const renderSection = (section: SidebarSectionView) => {
    if (isSidebarSectionAlwaysExpanded(section.id)) {
      return (
        <div key={section.id} className="pb-2">
          <div className="flex items-center gap-1.5 px-2.5 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground md:px-2 md:py-1.5 md:text-[10px]">
            <Inbox className="size-3.5 shrink-0 md:size-3" aria-hidden="true" />
            <span>{section.label}</span>
            <span className="ml-auto min-w-4 pr-1 text-right tabular-nums">
              {section.hasMore ? `${section.sessions.length}+` : section.sessions.length}
            </span>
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
            <span className="ml-auto min-w-4 pr-1 text-right tabular-nums">
              {section.hasMore ? `${section.sessions.length}+` : section.sessions.length}
            </span>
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
          <img src="/clara-mark.png" alt="" className="size-7 shrink-0" />
          <img src="/clara-type.png" alt="Clara" className="h-4 w-auto" />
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

      <div className="px-3 pb-2 pt-2 md:pt-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className="h-auto w-full justify-between gap-2 px-3 py-2.5 text-left md:px-2.5 md:py-2"
            >
              <span className="flex min-w-0 items-center gap-2">
                {selectedProject ? (
                  <ProjectAvatar project={selectedProject} size="xs" />
                ) : (
                  <FolderGit2 className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium md:text-xs">
                    {selectedProject ? projectLabel(selectedProject) : 'Select project'}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground md:text-[10px]">
                    {selectedProject
                      ? projectSwitcherWorkspaceLabel(selectedProject)
                      : 'No project selected'}
                  </span>
                </span>
              </span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground md:size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-72">
            <DropdownMenuLabel>Recent projects</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {projectsPending && (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">Loading…</div>
            )}
            {!projectsPending &&
              recentProjectOptions.map((project) => (
                <DropdownMenuItem
                  key={project.id}
                  onSelect={() => selectProject(project.id)}
                  className="gap-2"
                >
                  <ProjectAvatar project={project} size="xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs">{projectLabel(project)}</span>
                    <span className="block truncate text-[10px] text-muted-foreground">
                      {projectSwitcherWorkspaceLabel(project)}
                    </span>
                  </span>
                </DropdownMenuItem>
              ))}
            {!projectsPending && recentProjectOptions.length === 0 && (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">
                {showEmpty ? 'No projects found' : 'No projects with sessions'}
              </div>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setAddProjectOpen(true)} className="gap-2">
              <FolderPlus className="size-3.5 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-xs">New project</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <AddProjectDialog open={addProjectOpen} onOpenChange={setAddProjectOpen} />
      </div>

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

      <div className="flex items-center gap-1.5 px-3 pb-2">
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
          onClick={toggleAllSections}
          disabled={searching}
          aria-pressed={allSectionsOpen}
          title={allSectionsOpen ? 'Collapse all groups' : 'Expand all groups'}
          className="size-11 shrink-0 md:size-8"
        >
          {allSectionsOpen ? (
            <ChevronsDownUp className="size-5 md:size-4" />
          ) : (
            <ChevronsUpDown className="size-5 md:size-4" />
          )}
          <span className="sr-only">
            {allSectionsOpen ? 'Collapse all groups' : 'Expand all groups'}
          </span>
        </Button>
        {directoryRows.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                disabled={!selectedProject || noStartableDirectory || createPending}
                title={`New ${lowerSingular}`}
                className="size-11 shrink-0 md:size-8"
              >
                {createPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                <span className="sr-only">New {lowerSingular}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel>New {lowerSingular} in</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {directoryRows.map((directory) => {
                const candidates = startableWorkspaces(directory)
                const startable = candidates.length > 0
                const labels = candidates.map(
                  (workspace) => harnessLabels.get(workspace.id) ?? workspace.harnessLabel
                )
                const primary = directory.preferred.label ?? directory.directory
                const detail =
                  candidates.length > 1
                    ? `${candidates.length} harnesses · ${directory.directory}`
                    : candidates.length === 1
                      ? `${labels[0] ?? 'Harness'} · ${directory.directory}`
                      : directory.directory
                return (
                  <DropdownMenuItem
                    key={directory.key}
                    disabled={!startable}
                    onSelect={() => chooseDirectory(directory)}
                    className="gap-2"
                  >
                    <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs">{primary}</span>
                      <span className="block truncate font-mono text-[10px] text-muted-foreground">
                        {detail}
                      </span>
                    </span>
                    {!startable && (
                      <span className="text-[10px] text-muted-foreground">Offline</span>
                    )}
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            size="icon"
            onClick={() => directoryRows[0] && chooseDirectory(directoryRows[0])}
            disabled={!selectedProject || noStartableDirectory || createPending}
            title={`New ${lowerSingular}`}
            className="size-11 shrink-0 md:size-8"
          >
            {createPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Plus className="size-4" />
            )}
            <span className="sr-only">New {lowerSingular}</span>
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 md:size-8"
          onClick={() => {
            if (!selectedProject) return
            navigate(settingsProjectPath(selectedProject.id))
          }}
          disabled={!selectedProject}
          aria-label={
            selectedProject ? `Settings for ${projectLabel(selectedProject)}` : 'Project settings'
          }
          title={
            selectedProject ? `Settings for ${projectLabel(selectedProject)}` : 'Project settings'
          }
        >
          <Settings className="size-5 md:size-4" />
        </Button>
      </div>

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

          {!listPending && !sessionsError && allSessions.length === 0 && (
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

      <SessionActionDialog
        action={action}
        open={dialogOpen}
        sessions={snapshot}
        pending={batch.isPending}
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

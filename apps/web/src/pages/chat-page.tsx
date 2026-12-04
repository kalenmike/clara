import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import { ArrowLeft, Loader2 } from 'lucide-react'
import type {
  ClaraModelRef,
  ClaraProjectWorkspace,
  ClaraSession,
  ClaraSessionInboxUser,
  ClaraSessionMessageAssistant,
  ClaraSessionMessage,
  ClaraSessionMessageUser,
} from '@clara/api-contract'
import { harnessKindLabel } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@clara/ui/components/sheet'
import { ChatHeader } from '@/components/chat/chat-header'
import { DraftStartPanel } from '@/components/chat/draft-start-panel'
import { DraftSessionView } from '@/components/chat/draft-session-view'
import { EmptySessionView } from '@/components/chat/empty-session-view'
import { MessageList } from '@/components/chat/message-list'
import { FileViewer } from '@/components/files/file-viewer'
import type { FilesView } from '@/components/layout/files-panel'
import { SessionDock } from '@/components/layout/session-dock'
import { PermissionPanel } from '@/components/chat/permission-panel'
import { ComposerPanel } from '@/components/chat/composer-panel'
import type { HarnessModelSelection } from '@/components/chat/harness-model-dialog'
import { SessionStatusBar } from '@/components/chat/session-status-bar'
import { SidePanel } from '@/components/layout/side-panel'
import { useDefaultAgent } from '@/features/agents/use-default-agent'
import { primaryAgents } from '@/features/agents/default-agent'
import { useAgents, useModels } from '@/features/catalog/use-catalog'
import { ComposerProvider, useComposer } from '@/features/chat/composer-provider'
import { inboxDraftToMessage, mergeSessionMessages } from '@/features/chat/session-messages'
import { buildTimeline } from '@/features/chat/timeline'
import { summarizeLatestTurn } from '@/features/chat/usage-summary'
import { useDiscardEmptyDraft } from '@/features/chat/use-discard-empty-draft'
import { estimateStepCost } from '@/features/cost/estimate'
import { useCostDisplay } from '@/features/cost/use-cost-display'
import {
  useChatSnapshot,
  useCompactSession,
  useSessionInbox,
  useSessionMessages,
} from '@/features/chat/use-chat'
import {
  stageAgent,
  stageVariant,
  stagedVariantMatchesModel,
} from '@/features/chat/composer-staging'
import { isSyntheticMessage } from '@/features/chat/message-attribution'
import {
  laterMessageCount,
  promptFilesFromAttachments,
  promptFilesFromUserMessage,
  withoutRevertedMessages,
} from '@/features/chat/session-revert'
import { useRetractMessage, useUnretractMessage } from '@/features/chat/use-retract-message'
import { useActiveSessionStatus } from '@/features/chat/use-session-status'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { modelDisplayName } from '@/features/models/harness-models'
import { isModelVisible } from '@/features/models/visibility'
import { HarnessScopeProvider } from '@/features/harness/harness-scope'
import { harnessSupports } from '@/features/harness/capabilities'
import { useInboxMonitor } from '@/features/sessions/inbox-monitor'
import { resolveProjectWorkspaceTarget } from '@/features/projects/project-workspaces'
import { useHarnesses, useProject } from '@/features/projects/use-projects'
import { discardEmptyDraft } from '@/features/sessions/empty-draft'
import { planMessageFork } from '@/features/sessions/fork'
import { isArchivedSession } from '@/features/sessions/session-archive'
import { isSnoozedSession } from '@/features/sessions/session-snooze'
import { useForkSession } from '@/features/sessions/use-fork-session'
import { useForwardMessage } from '@/features/sessions/use-forward-message'
import { useMarkSessionViewed } from '@/features/sessions/use-mark-session-viewed'
import { useSession } from '@/features/sessions/use-sessions'
import { useStartSession, type ChatComposeState } from '@/features/sessions/use-start-session'
import { useSessionWording } from '@/features/sessions/use-wording'
import { useVerbosity } from '@/features/chat/use-verbosity'
import { useCollapsedMessages } from '@/hooks/use-collapsed-messages'
import { useKeybinds } from '@/hooks/use-keybinds'
import { useMediaQuery } from '@/hooks/use-media-query'
import {
  CHAT_PATH,
  projectHomeOrChatPath,
  SETTINGS_PROJECTS_PATH,
  settingsProjectPath,
} from '@/lib/routes'
import {
  readDraft,
  readLastWorkspace,
  readSidePanelTab,
  saveDraft,
  saveSidePanelTab,
  type SidePanelTab,
} from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'
import { describeConnectionError } from '@clara/sdk'

export function ChatPage() {
  return (
    <ComposerProvider>
      <ChatPageContent />
    </ComposerProvider>
  )
}

function ChatPageContent() {
  const { projectId, sessionId } = useParams<{ projectId: string; sessionId: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const { client, status } = useClaraConnection()
  const { singular, lowerSingular, lowerPlural } = useSessionWording()
  const inboxMonitor = useInboxMonitor()
  const { setTheme, resolvedTheme } = useTheme()
  const projectQuery = useProject(projectId)
  const project = projectQuery.project
  /** The container that owns worktrees and the selected workspace. */
  const owningProject = project
  const sessionQuery = useSession(sessionId ?? null)
  const session = sessionQuery.data
  const lastWorkspaceID = project ? readLastWorkspace(project.id) : null
  const workspaceTarget = useMemo(
    () =>
      resolveProjectWorkspaceTarget(project, lastWorkspaceID, {
        harnessID: session?.harnessID,
      }),
    [lastWorkspaceID, project, session?.harnessID]
  )
  const workspace = workspaceTarget.workspace
  const harnessID = session?.harnessID ?? workspace?.harnessID
  const harnessesQuery = useHarnesses()
  const harness = harnessesQuery.data?.find((item) => item.harnessID === harnessID)
  const harnessInfo = useMemo(() => {
    const paired = harnessesQuery.data?.find((item) => item.harnessID === session?.harnessID)
    const label = workspace?.harnessLabel?.trim() || paired?.label?.trim()
    const kind = workspace?.harnessKind || paired?.kind
    const host = workspace?.harnessHost ?? paired?.host
    if (!label && !kind && !host) return undefined
    return { label: label || 'default', kind: harnessKindLabel(kind) || 'unknown', host }
  }, [
    harnessesQuery.data,
    session?.harnessID,
    workspace?.harnessHost,
    workspace?.harnessKind,
    workspace?.harnessLabel,
  ])
  const harnessKind = harness?.kind || workspace?.harnessKind
  const canRetract = harnessSupports(harness, 'sessions.retract')
  useMarkSessionViewed(session)
  const snapshot = useChatSnapshot(sessionId ?? '')
  useActiveSessionStatus(sessionId ?? '')
  const messagesQuery = useSessionMessages(sessionId ?? '')
  const inboxQuery = useSessionInbox(sessionId ?? '')
  const busy = snapshot.status.type !== 'idle'
  const { verbosity, setLevel: setVerbosityLevel } = useVerbosity()
  const [scrollToEndRequest, setScrollToEndRequest] = useState(0)
  const [historyHovered, setHistoryHovered] = useState(false)
  /**
   * Header controls are portaled into the composer from the transcript, so
   * React's synthetic enter events would report a timeline hover when the
   * pointer is really over the composer header. Attach native listeners so the
   * actual DOM decides which box the pointer is in.
   */
  const historyRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    const enter = () => setHistoryHovered(true)
    const leave = () => setHistoryHovered(false)
    node.addEventListener('pointerenter', enter)
    node.addEventListener('pointerleave', leave)
    return () => {
      node.removeEventListener('pointerenter', enter)
      node.removeEventListener('pointerleave', leave)
    }
  }, [])
  const {
    open: openComposer,
    draftState,
    lastSent,
    draftFor,
    setDraft,
    closeTab,
    beginEdit,
    endEdit,
    stagedFor,
    setStagedAgent,
    setStagedVariant,
  } = useComposer()
  const storedHasLocalDraft = useMemo(
    () => (sessionId ? readDraft(sessionId).trim().length > 0 : false),
    [sessionId]
  )
  const hasLocalDraft = sessionId
    ? (draftState(sessionId) ?? storedHasLocalDraft)
    : storedHasLocalDraft
  const pendingDrafts = useMemo(
    () =>
      (inboxQuery.data ?? []).filter((item): item is ClaraSessionInboxUser => item.type === 'user'),
    [inboxQuery.data]
  )
  const pendingMessageIDs = useMemo(() => {
    const ids = new Set<string>()
    for (const message of snapshot.sent) ids.add(message.id)
    for (const draft of pendingDrafts) ids.add(draft.id)
    return ids
  }, [pendingDrafts, snapshot.sent])
  const drafts = useMemo(
    () => [...snapshot.sent, ...pendingDrafts.map(inboxDraftToMessage)],
    [pendingDrafts, snapshot.sent]
  )
  const allMessages = useMemo<ClaraSessionMessage[]>(
    () =>
      withoutRevertedMessages(
        mergeSessionMessages(snapshot.messages, messagesQuery.data?.messages ?? [], drafts),
        session?.revert
      ),
    [drafts, messagesQuery.data?.messages, session?.revert, snapshot.messages]
  )
  const modelsQuery = useModels(harnessID)
  const modelName = useCallback(
    (model: ClaraModelRef) => modelDisplayName(modelsQuery.data, model),
    [modelsQuery.data]
  )
  const { source: costSource } = useCostDisplay()
  const estimateMessageCost = useCallback(
    (step: ClaraSessionMessageAssistant) => estimateStepCost(step, modelsQuery.data),
    [modelsQuery.data]
  )
  const timeline = useMemo(
    () =>
      buildTimeline(allMessages, {
        verbosity,
        streaming: busy,
        estimateCost: costSource === 'estimated' ? estimateMessageCost : undefined,
      }),
    [allMessages, busy, costSource, estimateMessageCost, verbosity]
  )
  const timelineMessages = useMemo(
    () => timeline.flatMap((item) => (item.type === 'message' ? [item.message] : [])),
    [timeline]
  )
  const activeSummary = useMemo(() => {
    if (!busy) return undefined
    const delivered = allMessages.filter((message) => !pendingMessageIDs.has(message.id))
    return summarizeLatestTurn(delivered, {
      estimateCost: costSource === 'estimated' ? estimateMessageCost : undefined,
    })
  }, [allMessages, busy, costSource, estimateMessageCost, pendingMessageIDs])
  const messagesPending =
    (messagesQuery.isPending || inboxQuery.isPending) && allMessages.length === 0
  const messagesReady = snapshot.messages.length > 0 || messagesQuery.isSuccess
  const draftCount = pendingDrafts.length
  const emptySession = useMemo(
    () => !allMessages.some((message) => message.type === 'user' || message.type === 'assistant'),
    [allMessages]
  )
  const isDraftSession =
    messagesReady &&
    emptySession &&
    !busy &&
    session != null &&
    !isArchivedSession(session) &&
    !isSnoozedSession(session)
  useDiscardEmptyDraft(sessionId)
  const { collapsedIDs, allCollapsed, canToggleAll, toggleMessage, toggleAll } =
    useCollapsedMessages(sessionId ?? '', timelineMessages)
  useEffect(() => {
    setHistoryHovered(false)
  }, [sessionId])
  const [infoOpen, setInfoOpen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches
  )
  const [panelTab, setPanelTab] = useState<SidePanelTab>(readSidePanelTab)
  const [filesView, setFilesView] = useState<FilesView>('tree')
  const openFilePath = searchParams.get('file') ?? undefined
  const isDesktop = useMediaQuery('(min-width: 1280px)')

  const agentsQuery = useAgents(harnessID)
  const agents = useMemo(() => primaryAgents(agentsQuery.data), [agentsQuery.data])
  const { settings: defaultAgentSettings } = useDefaultAgent(harnessID)
  const fixedDefaultAgent =
    defaultAgentSettings.mode === 'fixed' &&
    defaultAgentSettings.agent != null &&
    agents.some((agent) => agent.id === defaultAgentSettings.agent)
      ? defaultAgentSettings.agent
      : null
  const draftAgentReset = useRef<string | null>(null)
  const { visibility } = useModelVisibility(harnessID)
  const compact = useCompactSession(sessionId ?? '')
  const retract = useRetractMessage(sessionId ?? '')
  const unretract = useUnretractMessage(sessionId ?? '')
  const [pendingEdit, setPendingEdit] = useState<ClaraSessionMessageUser | null>(null)
  const { mutate: forkSession, isPending: forkPending } = useForkSession({
    session,
    projectID: projectId,
  })
  const { mutate: forwardMessage, isPending: forwardPending } = useForwardMessage({
    session,
    projectID: projectId,
  })
  const serverMessageIDs = useMemo(
    () => new Set(snapshot.messages.map((message) => message.id)),
    [snapshot.messages]
  )
  const canActOnMessage = useCallback(
    (message: ClaraSessionMessage) => serverMessageIDs.has(message.id),
    [serverMessageIDs]
  )
  const handleForkSession = useCallback(() => forkSession({}), [forkSession])
  const handleForkMessage = useCallback(
    (message: ClaraSessionMessage) => {
      const boundary = planMessageFork(snapshot.messages, message.id)
      if (boundary) forkSession(boundary)
    },
    [forkSession, snapshot.messages]
  )
  const handleForwardMessage = useCallback(
    (message: ClaraSessionMessage, text?: string) => forwardMessage({ message, text }),
    [forwardMessage]
  )

  const beginEditFor = useCallback(
    (message: ClaraSessionMessageUser) => {
      if (!sessionId) return
      beginEdit({
        target: { sessionID: sessionId, projectID: projectId },
        messageID: message.id,
        text: message.text,
        files: promptFilesFromUserMessage(message),
        laterCount: laterMessageCount(snapshot.messages, message.id),
      })
    },
    [beginEdit, projectId, sessionId, snapshot.messages]
  )

  const canEditMessage = useCallback(
    (message: ClaraSessionMessage) =>
      canRetract &&
      message.type === 'user' &&
      !isSyntheticMessage(message) &&
      serverMessageIDs.has(message.id),
    [canRetract, serverMessageIDs]
  )

  const requestEdit = useCallback(
    (message: ClaraSessionMessage) => {
      if (message.type !== 'user' || !canEditMessage(message)) return
      if (hasLocalDraft) {
        setPendingEdit(message)
        return
      }
      beginEditFor(message)
    },
    [beginEditFor, canEditMessage, hasLocalDraft]
  )

  const restoreRetracted = useCallback(async () => {
    if (!sessionId) return
    try {
      await unretract.mutateAsync()
      endEdit(sessionId)
      toast.success('Conversation restored')
    } catch (cause) {
      toast.error('Could not restore the conversation', {
        description: describeConnectionError(cause),
      })
    }
  }, [endEdit, sessionId, unretract])

  const undoMessage = useCallback(
    async (item: ClaraSessionInboxUser) => {
      if (!sessionId) return
      const toastID = `retract-${item.id}`
      toast.dismiss(`sent-${item.id}`)
      toast.loading('Retracting…', { id: toastID })
      try {
        const result = await retract.mutateAsync({ messageID: item.id, files: false })
        const files = promptFilesFromAttachments(item.payload.files)
        beginEdit({
          target: { sessionID: sessionId, projectID: projectId },
          messageID: item.id,
          text: item.payload.text,
          files,
          laterCount: 0,
        })
        toast.success(
          result.kind === 'cancelled' ? 'Queued message cancelled' : 'Message retracted',
          {
            id: toastID,
            duration: 8000,
            action:
              result.kind === 'reverted'
                ? { label: 'Undo', onClick: () => void restoreRetracted() }
                : undefined,
          }
        )
      } catch (cause) {
        toast.error('Could not retract the message', {
          id: toastID,
          description: describeConnectionError(cause),
        })
      }
    },
    [beginEdit, projectId, restoreRetracted, retract, sessionId]
  )

  /**
   * A fixed default agent also applies to empty drafts created before the
   * setting changed. Only the first evaluation of an open draft is corrected so
   * a manual switch inside that draft is not immediately undone.
   */
  useEffect(() => {
    if (!fixedDefaultAgent || !isDraftSession || inboxQuery.isPending || draftCount > 0) return
    if (!session || draftAgentReset.current === session.id) return

    draftAgentReset.current = session.id
    if (session.agent !== fixedDefaultAgent) setStagedAgent(session.id, fixedDefaultAgent)
  }, [draftCount, fixedDefaultAgent, inboxQuery.isPending, isDraftSession, session, setStagedAgent])

  const directory = session?.location.directory ?? workspace?.canonical ?? workspace?.directory
  const { startSession } = useStartSession({
    projectID: projectId,
    workspace,
    agent: session?.agent,
  })
  const composeState = location.state as ChatComposeState | null
  const clearComposeState = useCallback(() => {
    navigate(location.pathname, { replace: true })
  }, [location.pathname, navigate])
  const handledCompose = useRef<string | null>(null)

  useEffect(() => {
    if (!composeState?.compose || !sessionId) return
    if (handledCompose.current === location.key) return
    handledCompose.current = location.key
    openComposer({
      target: { sessionID: sessionId, projectID: projectId },
      text: composeState.draftText,
      files: composeState.draftFiles,
    })
    clearComposeState()
  }, [clearComposeState, composeState, location.key, openComposer, projectId, sessionId])

  const switchDraftWorkspace = useCallback(
    async (
      source: ClaraSession,
      targetWorkspace: ClaraProjectWorkspace,
      selection: HarnessModelSelection
    ) => {
      const draft = draftFor(source.id) ?? { text: readDraft(source.id), files: [] }
      const created = await startSession(targetWorkspace, {
        projectID: source.projectID && source.projectID !== 'global' ? source.projectID : projectId,
        model: { id: selection.modelID, providerID: selection.providerID },
        draftText: draft.text,
        draftFiles: draft.files,
      })
      if (!created) {
        toast.error('Could not switch harness', {
          description: 'The draft is unchanged. Try again.',
        })
        return
      }

      saveDraft(source.id, '')
      setDraft(source.id, { text: '', files: [] })
      // The route owns the current tab until navigation settles, so close it on
      // the next task after the replacement session becomes current.
      window.setTimeout(() => closeTab(source.id), 0)
      if (!client) return
      const discarded = await discardEmptyDraft(client, source.id, () => true)
      if (discarded === 'deleted') {
        void queryClient.invalidateQueries({ queryKey: ['sessions'] })
      }
    },
    [client, closeTab, draftFor, projectId, queryClient, setDraft, startSession]
  )

  const advanceInbox = useCallback(() => {
    if (inboxMonitor.active) inboxMonitor.advance(sessionId)
  }, [inboxMonitor, sessionId])

  const handleComposerDone = useCallback(() => {
    if (inboxMonitor.active) {
      inboxMonitor.advance(sessionId)
      return
    }
    navigate(projectHomeOrChatPath(projectId))
  }, [inboxMonitor, navigate, projectId, sessionId])

  /** After a stop, offer the prompt that started the run for correction. */
  const handleStopped = useCallback(() => {
    if (!canRetract) return
    const last = [...snapshot.messages]
      .reverse()
      .find((message) => message.type === 'user' && !isSyntheticMessage(message))
    if (!last) return
    toast('Run stopped', {
      id: 'run-stopped',
      duration: 8000,
      action: { label: 'Edit last message', onClick: () => requestEdit(last) },
    })
  }, [canRetract, requestEdit, snapshot.messages])
  const handledSent = useRef(0)

  useEffect(() => {
    if (!lastSent || lastSent.sessionID !== sessionId || lastSent.nonce === handledSent.current) {
      return
    }
    handledSent.current = lastSent.nonce
    advanceInbox()
    setScrollToEndRequest((value) => value + 1)

    const item = lastSent.item
    if (!item || !canRetract) return
    toast('Message sent', {
      id: `sent-${item.id}`,
      duration: 8000,
      action: { label: 'Undo', onClick: () => void undoMessage(item) },
    })
  }, [advanceInbox, canRetract, lastSent, sessionId, undoMessage])

  useEffect(() => {
    saveSidePanelTab(panelTab)
  }, [panelTab])

  const togglePanel = useCallback(() => {
    setInfoOpen((open) => !open)
  }, [])

  const openFilesPanel = useCallback((view: FilesView) => {
    setPanelTab('files')
    setFilesView(view)
    setInfoOpen(true)
  }, [])

  const openFile = useCallback(
    (path: string) => {
      const next = new URLSearchParams(searchParams)
      next.set('file', path)
      setSearchParams(next)
      if (!isDesktop) setInfoOpen(false)
    },
    [isDesktop, searchParams, setSearchParams]
  )

  const closeFile = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('file')
    setSearchParams(next)
  }, [searchParams, setSearchParams])

  const previousFileSession = useRef(sessionId)
  useEffect(() => {
    if (previousFileSession.current === sessionId) return
    previousFileSession.current = sessionId
    if (!searchParams.has('file')) return
    const next = new URLSearchParams(searchParams)
    next.delete('file')
    setSearchParams(next, { replace: true })
  }, [searchParams, sessionId, setSearchParams])

  const toggleTerminal = useCallback(() => {
    if (infoOpen && panelTab === 'terminal') {
      setInfoOpen(false)
      return
    }
    setPanelTab('terminal')
    setInfoOpen(true)
  }, [infoOpen, panelTab])

  const currentModel = (modelsQuery.data ?? [])
    .filter((model) => isModelVisible(model, visibility))
    .find(
      (model) =>
        model.modelID === session?.model?.id && model.providerID === session?.model?.providerID
    )

  useEffect(() => {
    const cycle = () => {
      if (!sessionId || !currentModel || currentModel.variants.length < 2) return
      const staged = stagedFor(sessionId).variant
      const current = stagedVariantMatchesModel(staged, session?.model)
        ? staged?.variant
        : (session?.model?.variant ?? 'default')
      const index = currentModel.variants.findIndex((variant) => variant.id === current)
      const next = currentModel.variants[(index + 1) % currentModel.variants.length]
      setStagedVariant(
        sessionId,
        stageVariant(session?.model, session?.model?.variant ?? 'default', next.id)
      )
    }
    window.addEventListener('clara:cycle-variant', cycle)
    return () => window.removeEventListener('clara:cycle-variant', cycle)
  }, [currentModel, session?.model, sessionId, setStagedVariant, stagedFor])

  const copyLastReply = useCallback(() => {
    const last = [...snapshot.messages].reverse().find((message) => message.type === 'assistant')
    if (!last || last.type !== 'assistant') return
    const text = last.content
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n')
      .trim()
    if (!text) return
    void navigator.clipboard.writeText(text)
    toast.success('Copied last reply')
  }, [snapshot.messages])

  const cycleAgent = useCallback(
    (direction: 1 | -1) => {
      if (!sessionId || agents.length === 0) return
      const current = stagedFor(sessionId).agent ?? session?.agent
      const index = agents.findIndex((agent) => agent.id === current)
      const next = agents[(index + direction + agents.length) % agents.length]
      if (next) setStagedAgent(sessionId, stageAgent(session?.agent, next.id))
    },
    [agents, session?.agent, sessionId, setStagedAgent, stagedFor]
  )

  useKeybinds({
    onNewSession: startSession,
    onSessions: () => {
      if (project) navigate(settingsProjectPath(project.id))
    },
    onToggleInfo: togglePanel,
    onOpenFiles: () => openFilesPanel('tree'),
    onOpenGit: () => openFilesPanel('git'),
    onToggleTerminal: toggleTerminal,
    onCompact: () => {
      if (sessionId && !busy) compact.mutate()
    },
    onCopyReply: copyLastReply,
    onToggleMessages: toggleAll,
    onOpenModels: () => window.dispatchEvent(new Event('clara:open-models')),
    onOpenAgents: () => window.dispatchEvent(new Event('clara:open-agents')),
    onCycleAgent: cycleAgent,
    onCycleVariant: () => window.dispatchEvent(new Event('clara:cycle-variant')),
    onToggleTheme: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
  })

  if (status !== 'connected') {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" /> Connecting…
      </div>
    )
  }

  if (!sessionId) {
    return <Navigate to={projectId ? settingsProjectPath(projectId) : CHAT_PATH} replace />
  }

  return (
    <HarnessScopeProvider harnessID={harnessID} kind={harnessKind}>
      <SessionDock
        aside={
          session && infoOpen && isDesktop ? (
            <SidePanel
              session={session}
              snapshot={snapshot}
              messages={allMessages}
              directory={directory}
              projectID={owningProject?.id ?? projectId}
              canonical={workspace?.canonical ?? workspace?.directory}
              harness={harnessInfo}
              draft={isDraftSession}
              tab={panelTab}
              onTabChange={setPanelTab}
              filesView={filesView}
              onFilesViewChange={setFilesView}
              selectedFile={openFilePath}
              onOpenFile={openFile}
            />
          ) : undefined
        }
      >
        <div className="relative flex min-h-0 flex-1 flex-col">
          {sessionQuery.isLoading ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" /> Loading {lowerSingular}…
            </div>
          ) : sessionQuery.isError || !session ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm font-medium">{singular} not found</p>
              <p className="max-w-sm text-xs text-muted-foreground">
                It may have been deleted or the server is unreachable.
              </p>
              <Button asChild variant="outline" size="sm">
                <Link to={projectId ? settingsProjectPath(projectId) : SETTINGS_PROJECTS_PATH}>
                  <ArrowLeft className="size-4" /> Back to {lowerPlural}
                </Link>
              </Button>
            </div>
          ) : (
            <>
              <ChatHeader
                session={session}
                infoOpen={infoOpen}
                onToggleInfo={togglePanel}
                onFork={handleForkSession}
                forkPending={forkPending}
                onDeleted={() => navigate(projectHomeOrChatPath(projectId ?? session?.projectID))}
                allCollapsed={allCollapsed}
                canToggleAll={canToggleAll}
                onToggleAll={toggleAll}
                verbosity={verbosity}
                onSetVerbosity={setVerbosityLevel}
              />
              <SessionStatusBar
                session={session}
                harnessID={harnessID}
                active={busy}
                summary={activeSummary}
                onStopped={handleStopped}
                onAgentSwitched={() => sessionId && setStagedAgent(sessionId, undefined)}
              />
              {openFilePath && directory ? (
                <>
                  <PermissionPanel
                    sessionID={sessionId}
                    directory={directory}
                    harnessID={harnessID}
                    messages={allMessages}
                    verbosity={verbosity}
                  />
                  <FileViewer directory={directory} path={openFilePath} onClose={closeFile} />
                </>
              ) : (
                <>
                  {draftCount > 0 && !busy && !isArchivedSession(session) && (
                    <DraftStartPanel key={sessionId} sessionID={sessionId} count={draftCount} />
                  )}
                  <PermissionPanel
                    sessionID={sessionId}
                    directory={directory}
                    harnessID={harnessID}
                    messages={allMessages}
                    verbosity={verbosity}
                  />

                  {messagesPending ? (
                    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                      <Loader2 className="mr-2 size-4 animate-spin" /> Loading conversation…
                    </div>
                  ) : messagesQuery.isError && allMessages.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                      <p className="text-sm font-medium">Could not load the conversation</p>
                      <p className="max-w-sm text-xs text-muted-foreground">
                        The server did not return this {lowerSingular}&apos;s messages.
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void messagesQuery.refetch()}
                      >
                        Retry
                      </Button>
                    </div>
                  ) : timeline.length === 0 ? (
                    isDraftSession ? (
                      <DraftSessionView hasDraft={hasLocalDraft} />
                    ) : (
                      <EmptySessionView
                        title="No messages"
                        description={`This ${lowerSingular} has no messages yet.`}
                      />
                    )
                  ) : (
                    <div ref={historyRef} className="flex min-h-0 flex-1 flex-col">
                      <MessageList
                        sessionID={sessionId}
                        items={timeline}
                        scrollToEndRequest={scrollToEndRequest}
                        streaming={busy}
                        verbosity={verbosity}
                        revision={snapshot.revision}
                        historyRevision={snapshot.historyRevision}
                        collapsedIDs={collapsedIDs}
                        pendingMessageIDs={pendingMessageIDs}
                        hasOlder={snapshot.hasOlder}
                        loadingOlder={messagesQuery.loadingOlder}
                        onLoadOlder={() => void messagesQuery.loadOlder()}
                        onToggleMessage={toggleMessage}
                        onForkMessage={handleForkMessage}
                        onForwardMessage={handleForwardMessage}
                        onEditMessage={requestEdit}
                        canActOnMessage={canActOnMessage}
                        canEditMessage={canEditMessage}
                        canFork
                        actionsDisabled={forkPending || forwardPending}
                        modelName={modelName}
                      />
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {!(openFilePath && directory) && (
            <ComposerPanel
              harnessID={harnessID}
              historyHovered={historyHovered}
              onDone={handleComposerDone}
              onSwitchDraftWorkspace={switchDraftWorkspace}
            />
          )}
        </div>
      </SessionDock>

      {session && !isDesktop && (
        <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
          <SheetContent
            side="right"
            className="p-0 data-[side=right]:w-full sm:max-w-none"
            showCloseButton={false}
          >
            <SheetTitle className="sr-only">{singular} panel</SheetTitle>
            <SheetDescription className="sr-only">
              Usage, plan, cost, files, git changes, and the pair terminal
            </SheetDescription>
            <SidePanel
              session={session}
              snapshot={snapshot}
              messages={allMessages}
              directory={directory}
              projectID={owningProject?.id ?? projectId}
              canonical={workspace?.canonical ?? workspace?.directory}
              harness={harnessInfo}
              draft={isDraftSession}
              tab={panelTab}
              onTabChange={setPanelTab}
              filesView={filesView}
              onFilesViewChange={setFilesView}
              selectedFile={openFilePath}
              onOpenFile={openFile}
              onClose={() => setInfoOpen(false)}
              resizable={false}
              className="w-full"
            />
          </SheetContent>
        </Sheet>
      )}

      <Dialog
        open={pendingEdit !== null}
        onOpenChange={(open) => {
          if (!open) setPendingEdit(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Replace your unsent draft?</DialogTitle>
            <DialogDescription>
              Editing this message puts its text and attachments in the composer and replaces what
              you were writing.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingEdit(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                const message = pendingEdit
                setPendingEdit(null)
                if (message) beginEditFor(message)
              }}
            >
              Replace draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </HarnessScopeProvider>
  )
}

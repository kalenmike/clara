import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@clara/ui/components/sonner'
import type {
  ClaraHistoryThread,
  ClaraModelRef,
  ClaraProjectLocation,
  ClaraThread,
  ClaraThreadInboxUser,
  ClaraThreadMessageAssistant,
  ClaraThreadMessage,
  ClaraThreadMessageUser,
} from '@clara/api-contract'
import { chatStore, ClaraApiError } from '@clara/sdk'
import { harnessKindLabel, isPersonMessage, readCommand } from '@clara/shared-types'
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
import { Text } from '@clara/ui/components/typography'
import { ChatHeader } from '@/components/chat/chat-header'
import { DraftStartPanel } from '@/components/chat/draft-start-panel'
import { DraftThreadView } from '@/components/chat/draft-thread-view'
import { EmptyThreadView } from '@/components/chat/empty-thread-view'
import { FindHighlightProvider } from '@/components/chat/find-highlight'
import { ForwardProjectDialog } from '@/components/chat/forward-project-dialog'
import {
  HistoryConversationFallback,
  HistoryStateNotice,
} from '@/components/chat/history-state-notice'
import { SelectionBarSlotContext } from '@/components/chat/markdown-selection'
import { MessageList } from '@/components/chat/message-list'
import { ThreadFindBar } from '@/components/chat/thread-find-bar'
import { ArtifactViewer } from '@/components/files/artifact-viewer'
import { FileDiffViewer } from '@/components/files/file-diff-viewer'
import { FileViewer } from '@/components/files/file-viewer'
import { messageFilePath } from '@/features/files/file-lines'
import { RetainedRecordsPanel } from '@/components/history/retained-records-panel'
import { ThreadDock } from '@/components/layout/thread-dock'
import { PermissionPanel } from '@/components/chat/permission-panel'
import { ComposerPanel } from '@/components/chat/composer-panel'
import type { DraftSettings } from '@/components/chat/model-picker'
import { RunningSubagentsPanel } from '@/components/chat/running-subagents-panel'
import { SidePanel } from '@/components/layout/side-panel'
import { useReportDockedSidePanel } from '@/components/layout/side-panel-width'
import { resolveDefaultModeRequest } from '@/features/agents/default-mode'
import { useModels } from '@/features/catalog/use-catalog'
import { ComposerProvider, useComposer } from '@/features/chat/composer-provider'
import { inboxDraftToMessage, mergeThreadMessages } from '@/features/chat/thread-messages'
import { filterStarred, STARRED_VERBOSITY } from '@/features/chat/starred-timeline'
import { buildTimeline, type TimelineItem } from '@/features/chat/timeline'
import { useThreadStars } from '@/features/chat/use-thread-stars'
import { FIND_YIELD_SELECTOR, isFindShortcut } from '@/features/find/find-shortcut'
import { useThreadFind } from '@/features/chat/use-thread-find'
import { isTextEntryTarget } from '@/lib/keyboard'
import { estimateStepCost } from '@/features/cost/estimate'
import { useCostDisplay } from '@/features/cost/use-cost-display'
import {
  useChatSnapshot,
  useCompactThread,
  useThreadInbox,
  useThreadMessages,
} from '@/features/chat/use-chat'
import { modelVariant, stageModel } from '@/features/chat/composer-staging'
import { historyNoticeFor, useThreadHistoryRefresh } from '@/features/chat/history-state'
import { threadModeOf } from '@/features/chat/thread-mode'
import {
  laterMessageCount,
  promptFilesFromUserMessage,
  withoutRevertedMessages,
} from '@/features/chat/thread-revert'
import { pendingPromptStates } from '@/features/chat/pending-prompts'
import { useRetractMessage, useUnretractMessage } from '@/features/chat/use-retract-message'
import { useActiveThreadStatus } from '@/features/chat/use-thread-status'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { modelDisplayName } from '@/features/models/harness-models'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { isModelVisible } from '@/features/models/visibility'
import { threadGitDirectory } from '@/features/git/thread-git-directory'
import { HarnessScopeProvider } from '@/features/harness/harness-scope'
import { harnessSupports } from '@/features/harness/capabilities'
import { threadFromHistory } from '@/features/history/history-threads'
import { useHistoryThreadLookup } from '@/features/history/use-history-threads'
import { resolveSpaceLocationTarget } from '@/features/projects/project-locations'
import { forgetActiveThread } from '@/features/spaces/active-thread'
import { useHarnesses, useSpace } from '@/features/spaces/use-spaces'
import { discardEmptyDraft } from '@/features/threads/empty-draft'
import { planMessageFork } from '@/features/threads/fork'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { sidePanelOpenForLayout } from '@/features/threads/side-panel-open'
import { useDeleteThreadNavigation } from '@/features/threads/delete-navigation'
import { useForkThread } from '@/features/threads/use-fork-thread'
import { useForwardMessage } from '@/features/threads/use-forward-message'
import { useMarkThreadViewed } from '@/features/threads/use-mark-thread-viewed'
import { useActiveThreads, useThread } from '@/features/threads/use-threads'
import { setStartFallback } from '@/features/projects/start-fallback-store'
import { useNewThread } from '@/features/threads/use-new-thread'
import { useStartThread, type ChatComposeState } from '@/features/threads/use-start-thread'
import type { ToolCallTarget } from '@/features/chat/tool-calls'
import { useVerbosity } from '@/features/chat/use-verbosity'
import { speechPlanForMessage, speechTextForMessage } from '@/features/voice-output/message-speech'
import { useAutoSpeak } from '@/features/voice-output/use-auto-speak'
import { useVoiceOutput } from '@/features/voice-output/use-voice-output'
import { useCollapsedMessages } from '@/hooks/use-collapsed-messages'
import { sameSet, useSharedStructure, useStable } from '@/hooks/use-stable'
import { useKeybinds } from '@/hooks/use-keybinds'
import type { SidePanelSection } from '@/hooks/use-section-open-request'
import { useMediaQuery } from '@/hooks/use-media-query'
import { CHAT_PATH, SETTINGS_SPACES_PATH, settingsSpacePath } from '@/lib/routes'
import {
  readDraft,
  readLastLocation,
  readLastProject,
  readSidePanelTab,
  saveDraft,
  saveSidePanelTab,
  type SidePanelTab,
} from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'
import { describeConnectionError } from '@clara/sdk'
import { ThreadSkeleton } from '@/components/chat/thread-skeleton'
import { ArrowLeftIcon } from '@phosphor-icons/react'

type ChatRouteState = ChatComposeState & { historyThread?: ClaraHistoryThread }

function messagesOf(items: readonly TimelineItem[]): ClaraThreadMessage[] {
  return items.flatMap((item) => (item.type === 'message' ? [item.message] : []))
}

const THREAD_FIND_YIELD_SELECTOR = `${FIND_YIELD_SELECTOR}, .cm-editor`

export function ChatPage() {
  return (
    <ComposerProvider>
      <ChatPageContent />
    </ComposerProvider>
  )
}

function ChatPageContent() {
  const { spaceId, threadId } = useParams<{ spaceId: string; threadId: string }>()
  const navigate = useNavigate()
  const navigateAfterDelete = useDeleteThreadNavigation()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const { client, status } = useClaraConnection()
  const spaceQuery = useSpace(spaceId)
  const space = spaceQuery.space
  /** The container that owns locations and the selected Location. */
  const owningSpace = space
  const threadQuery = useThread(threadId ?? null)
  const thread = threadQuery.data
  const routeState = location.state as ChatRouteState | null
  const routeHistoryThread = routeState?.historyThread
  const routeHistoryEntry =
    threadId && routeHistoryThread?.threadID === threadId ? routeHistoryThread : undefined
  const historyLookup = useHistoryThreadLookup(
    threadId ?? null,
    threadQuery.isError && !routeHistoryEntry
  )
  const historyFallbackEntry = routeHistoryEntry ?? historyLookup.thread
  const historyFallbackThread = useMemo(() => {
    if (!threadQuery.isError || !historyFallbackEntry) return undefined
    const directory = historyFallbackEntry.projectID
      ? space?.projects.find((project) => project.id === historyFallbackEntry.projectID)
          ?.locations[0]?.directory
      : undefined
    return threadFromHistory(historyFallbackEntry, directory)
  }, [historyFallbackEntry, space, threadQuery.isError])
  const activeThread = thread ?? historyFallbackThread
  const threadNotFound =
    threadQuery.error instanceof ClaraApiError &&
    (threadQuery.error.status === 404 || threadQuery.error.code === 'thread_unknown') &&
    !routeHistoryEntry &&
    !historyLookup.loading &&
    !historyFallbackThread

  useEffect(() => {
    if (!spaceId || !threadId) return
    if (activeThread) {
      if (activeThread.spaceID && activeThread.spaceID !== spaceId) {
        forgetActiveThread(spaceId, threadId)
      }
      return
    }
    if (threadNotFound) forgetActiveThread(spaceId, threadId)
  }, [activeThread, spaceId, threadId, threadNotFound])

  const lastProjectID = space ? readLastProject(space.id) : null
  const lastLocationID = lastProjectID ? readLastLocation(lastProjectID) : null
  const locationTarget = useMemo(
    () =>
      resolveSpaceLocationTarget(space, lastProjectID, lastLocationID, {
        harnessID: thread?.harnessID,
      }),
    [lastLocationID, lastProjectID, space, thread?.harnessID]
  )
  const targetLocation = locationTarget.location
  const harnessID = thread?.harnessID ?? targetLocation?.harnessID
  const harnessesQuery = useHarnesses()
  const harness = harnessesQuery.data?.find((item) => item.harnessID === harnessID)
  const harnessInfo = useMemo(() => {
    const paired = harnessesQuery.data?.find((item) => item.harnessID === thread?.harnessID)
    const kind = (targetLocation?.harnessKind || paired?.kind || '').trim() || undefined
    const host = targetLocation?.harnessHost ?? paired?.host
    const version = paired?.harnessVersion
    const transport = paired?.transport
    if (!kind && !host && !version && !transport) return undefined
    return { kind, version, host, transport }
  }, [
    harnessesQuery.data,
    thread?.harnessID,
    targetLocation?.harnessHost,
    targetLocation?.harnessKind,
  ])
  const harnessName = harnessKindLabel(harness?.kind) || undefined
  const canRetract = harnessSupports(harness, 'threads.retract') && !thread?.readOnly
  useMarkThreadViewed(thread, location.key)
  const snapshot = useChatSnapshot(threadId ?? '')
  useActiveThreadStatus(threadId ?? '')
  const activeThreadsQuery = useActiveThreads()
  const messagesQuery = useThreadMessages(threadId ?? '')
  const inboxQuery = useThreadInbox(threadId ?? '')
  const historyRefresh = useThreadHistoryRefresh(client, threadId, () => messagesQuery.refetch())
  const historyRefreshing = historyRefresh.refreshing || messagesQuery.isFetching
  const busy = snapshot.status.type !== 'idle'
  const working = busy || Boolean(threadId && activeThreadsQuery.data?.[threadId])
  const { verbosity, setLevel: setVerbosityLevel } = useVerbosity()
  const [selectionBarSlot, setSelectionBarSlot] = useState<HTMLElement | null>(null)
  const [scrollToEndRequest, setScrollToEndRequest] = useState(0)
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
    clearStaged,
    setStagedMode,
    setStagedModel,
  } = useComposer()
  const storedHasLocalDraft = useMemo(
    () => (threadId ? readDraft(threadId).trim().length > 0 : false),
    [threadId]
  )
  const hasLocalDraft = threadId
    ? (draftState(threadId) ?? storedHasLocalDraft)
    : storedHasLocalDraft
  const pendingDrafts = useMemo(
    () =>
      (inboxQuery.data ?? []).filter((item): item is ClaraThreadInboxUser => item.type === 'user'),
    [inboxQuery.data]
  )
  const pendingStates = useMemo(
    () => pendingPromptStates(pendingDrafts, busy),
    [busy, pendingDrafts]
  )
  const pendingMessageIDs = useMemo(() => new Set(pendingStates.keys()), [pendingStates])
  const drafts = useMemo(
    () => [...snapshot.sent, ...pendingDrafts.map(inboxDraftToMessage)],
    [pendingDrafts, snapshot.sent]
  )
  const allMessages = useMemo<ClaraThreadMessage[]>(
    () =>
      withoutRevertedMessages(
        mergeThreadMessages(snapshot.messages, messagesQuery.data?.messages ?? [], drafts),
        thread?.revert
      ),
    [drafts, messagesQuery.data?.messages, thread?.revert, snapshot.messages]
  )
  const modelsQuery = useModels(harnessID)
  const modelName = useCallback(
    (model: ClaraModelRef) => modelDisplayName(modelsQuery.data, model),
    [modelsQuery.data]
  )
  const { estimateMissing: costEstimateMissing } = useCostDisplay()
  const estimateMessageCost = useCallback(
    (step: ClaraThreadMessageAssistant) => estimateStepCost(step, modelsQuery.data),
    [modelsQuery.data]
  )
  const awaitingInput = thread?.signals?.awaitingInput ?? false
  const builtTimeline = useMemo(
    () =>
      buildTimeline(allMessages, {
        verbosity,
        streaming: busy,
        awaitingInput,
        pendingMessageIDs,
        estimateCost: costEstimateMissing ? estimateMessageCost : undefined,
        harnessName,
      }),
    [
      allMessages,
      awaitingInput,
      busy,
      costEstimateMissing,
      estimateMessageCost,
      harnessName,
      pendingMessageIDs,
      verbosity,
    ]
  )
  // Each build makes new rows. Carrying the unchanged ones over lets a streamed
  // token reach only the row it belongs to.
  const timeline = useSharedStructure(builtTimeline)
  const timelineMessages = useMemo(() => messagesOf(timeline), [timeline])
  const voiceOutput = useVoiceOutput()
  const {
    speak: speakOutput,
    stop: stopOutput,
    stopAll: stopAllOutput,
    available: voiceOutputAvailable,
    speakingMessageID,
  } = voiceOutput
  const expandMessageRef = useRef<(id: string) => void>(() => {})
  /**
   * Handlers read the transcript when they run. Depending on it instead would
   * give every handler a new identity on each streamed token.
   */
  const allMessagesRef = useRef(allMessages)
  allMessagesRef.current = allMessages
  const liveMessages = useCallback(
    () => (threadId ? chatStore.getSnapshot(threadId).messages : []),
    [threadId]
  )
  const speakAssistantReply = useCallback(
    (fallbackText: string, messageID: string) => {
      const message =
        liveMessages().find((candidate) => candidate.id === messageID) ??
        allMessagesRef.current.find((candidate) => candidate.id === messageID)
      const text = (message ? speechPlanForMessage(message)?.text : undefined) ?? fallbackText
      if (!text?.trim()) return
      expandMessageRef.current(messageID)
      speakOutput(text, {
        messageId: messageID,
        kind: 'message',
        onError: (error) => toast.error('Could not speak reply', { description: error.message }),
      })
    },
    [liveMessages, speakOutput]
  )
  const { markSeen: markMessageSeen } = useAutoSpeak({
    threadID: threadId ?? null,
    messages: allMessages,
    baselineKey: `${threadId ?? ''}:${messagesQuery.isSuccess ? 'ready' : 'pending'}:${snapshot.historyRevision}`,
    enabled: voiceOutput.settings.enabled,
    available: voiceOutputAvailable,
    alwaysSpeak: voiceOutput.settings.alwaysSpeak,
    activeMessageID: speakingMessageID,
    onSpeak: speakAssistantReply,
    stop: stopAllOutput,
  })
  const handleToggleSpeech = useCallback(
    (message: ClaraThreadMessage) => {
      const text = speechTextForMessage(message)
      if (!text) return
      if (speakingMessageID === message.id) {
        stopOutput()
        return
      }
      markMessageSeen(message.id)
      speakAssistantReply(text, message.id)
    },
    [markMessageSeen, speakAssistantReply, speakingMessageID, stopOutput]
  )
  const historyNotice = historyNoticeFor(messagesQuery.data?.history)
  const historyEmpty =
    historyNotice !== undefined &&
    allMessages.length === 0 &&
    timeline.length === 0 &&
    !snapshot.hasOlder
  /** The newest prompt is the only one that offers Undo beside its sender. */
  const latestUserMessageID = useMemo(() => {
    for (let index = allMessages.length - 1; index >= 0; index -= 1) {
      const message = allMessages[index]
      if (message && isPersonMessage(message)) return message.id
    }
    return undefined
  }, [allMessages])
  const undoMessageID = canRetract ? latestUserMessageID : undefined
  const messagesPending =
    (messagesQuery.isPending || inboxQuery.isPending) && allMessages.length === 0
  const messagesReady = snapshot.messages.length > 0 || messagesQuery.isSuccess
  const draftCount = pendingDrafts.length
  const emptyThread = useMemo(
    () => !allMessages.some((message) => message.type === 'user' || message.type === 'assistant'),
    [allMessages]
  )
  const isDraftThread =
    messagesReady &&
    emptyThread &&
    !working &&
    thread != null &&
    !isArchivedThread(thread) &&
    !isSnoozedThread(thread)
  const [toolCallTarget, setToolCallTarget] = useState<ToolCallTarget | null>(null)
  const clearToolCallTarget = useCallback(() => setToolCallTarget(null), [])
  const [visibleRowKey, setVisibleRowKey] = useState<string | null>(null)
  const handleVisibleRowKeyChange = useCallback((key: string | null) => {
    setVisibleRowKey((current) => (current === key ? current : key))
  }, [])
  const { starredIDs, toggleStar } = useThreadStars(threadId)
  const find = useThreadFind({
    threadID: threadId ?? '',
    client,
    liveMessages: allMessages,
    verbosity,
    streaming: busy,
    modelName,
    visibleRowKey,
    starredIDs,
  })
  const { openFind, closeFind, showAll, starredOnly } = find
  /** Null unless the starred view is on. */
  const builtStarredTimeline = useMemo(
    () =>
      starredOnly
        ? filterStarred(
            buildTimeline(allMessages, {
              verbosity: STARRED_VERBOSITY,
              streaming: busy,
              estimateCost: costEstimateMissing ? estimateMessageCost : undefined,
              harnessName,
            }),
            starredIDs
          )
        : null,
    [
      allMessages,
      busy,
      costEstimateMissing,
      estimateMessageCost,
      harnessName,
      starredIDs,
      starredOnly,
    ]
  )
  const starredTimeline = useSharedStructure(builtStarredTimeline)
  const shownMessages = useMemo(
    () => (starredTimeline ? messagesOf(starredTimeline) : timelineMessages),
    [starredTimeline, timelineMessages]
  )
  const { collapsedIDs, allCollapsed, canToggleAll, toggleMessage, toggleAll, expandMessage } =
    useCollapsedMessages(threadId ?? '', timelineMessages, shownMessages)
  expandMessageRef.current = expandMessage
  const findOpenerRef = useRef<HTMLElement | null>(null)
  const canFind = timeline.length > 0 || snapshot.hasOlder
  const handleOpenFind = useCallback(
    (opener?: HTMLElement | null) => {
      if (!canFind) return
      if (!find.open) {
        const active = opener ?? document.activeElement
        findOpenerRef.current =
          active instanceof HTMLElement && active !== document.body ? active : null
      }
      openFind()
    },
    [canFind, find.open, openFind]
  )
  const handleCloseFind = useCallback(() => {
    const opener = findOpenerRef.current
    findOpenerRef.current = null
    closeFind()
    if (opener?.isConnected) requestAnimationFrame(() => opener.focus())
  }, [closeFind])
  useEffect(() => {
    setVisibleRowKey(null)
    setToolCallTarget(null)
  }, [threadId])
  const [infoOpen, setInfoOpen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches
  )
  const [panelTab, setPanelTab] = useState<SidePanelTab>(readSidePanelTab)
  const [openRequest, setOpenRequest] = useState<SidePanelSection>()
  const openFilePath = searchParams.get('file') ?? undefined
  const openFileDiff = searchParams.get('diff') === '1'
  const openArtifactID = searchParams.get('artifact') ?? undefined
  /** A project file or an artifact covers the transcript. */
  const fileOpen = openFilePath !== undefined || openArtifactID !== undefined
  const isDesktop = useMediaQuery('(min-width: 1280px)')
  useLayoutEffect(() => {
    setInfoOpen((open) => sidePanelOpenForLayout(open, isDesktop))
  }, [isDesktop])
  useReportDockedSidePanel(thread != null && infoOpen && isDesktop)

  useEffect(() => {
    if (fileOpen) closeFind()
  }, [closeFind, fileOpen])

  useEffect(() => {
    if (!threadId || fileOpen) return
    const handleShortcut = (event: KeyboardEvent) => {
      const findShortcut = isFindShortcut(event)
      if (!findShortcut && !(event.key === 'Escape' && find.open)) return
      if (!findShortcut && isTextEntryTarget(event.target)) return
      const target = event.target
      if (target instanceof Element && target.closest(THREAD_FIND_YIELD_SELECTOR)) return
      event.preventDefault()
      if (findShortcut) handleOpenFind()
      else handleCloseFind()
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [find.open, handleCloseFind, handleOpenFind, fileOpen, threadId])

  const draftModeReset = useRef<string | null>(null)
  const { visibility } = useModelVisibility(harnessID)
  const compact = useCompactThread(threadId ?? '')
  const retract = useRetractMessage(threadId ?? '')
  const unretract = useUnretractMessage(threadId ?? '')
  const [pendingEdit, setPendingEdit] = useState<ClaraThreadMessageUser | null>(null)
  const [recordsOpen, setRecordsOpen] = useState(false)
  const { mutate: forkThread, isPending: forkPending } = useForkThread({
    thread,
    spaceID: spaceId,
  })
  const {
    requestForward,
    confirmForward,
    cancelForward,
    pendingChoice: forwardChoice,
    isPending: forwardPending,
  } = useForwardMessage({
    thread,
    spaceID: spaceId,
    space: space ?? null,
  })
  const serverMessageIDs = useStable(
    useMemo(() => new Set(snapshot.messages.map((message) => message.id)), [snapshot.messages]),
    sameSet
  )
  const canActOnMessage = useCallback(
    (message: ClaraThreadMessage) => serverMessageIDs.has(message.id),
    [serverMessageIDs]
  )
  const handleForkThread = useCallback(() => forkThread({}), [forkThread])
  const handleForkMessage = useCallback(
    (message: ClaraThreadMessage) => {
      const boundary = planMessageFork(liveMessages(), message.id)
      if (boundary) forkThread(boundary)
    },
    [forkThread, liveMessages]
  )
  const handleForwardMessage = useCallback(
    (message: ClaraThreadMessage, text?: string) => requestForward({ message, text }),
    [requestForward]
  )
  const handleAddSelection = useCallback(
    (text: string) => {
      if (!threadId) return
      openComposer({
        target: { threadID: threadId, spaceID: spaceId },
        text,
        append: true,
      })
    },
    [openComposer, spaceId, threadId]
  )

  const beginEditFor = useCallback(
    (message: ClaraThreadMessageUser) => {
      if (!threadId) return
      beginEdit({
        target: { threadID: threadId, spaceID: spaceId },
        messageID: message.id,
        text: message.text,
        files: promptFilesFromUserMessage(message),
        laterCount: laterMessageCount(liveMessages(), message.id),
      })
    },
    [beginEdit, liveMessages, spaceId, threadId]
  )

  const canEditMessage = useCallback(
    (message: ClaraThreadMessage) =>
      canRetract &&
      isPersonMessage(message) &&
      // The composer cannot replace a message with a command.
      !readCommand(message) &&
      serverMessageIDs.has(message.id),
    [canRetract, serverMessageIDs]
  )

  const requestEdit = useCallback(
    (message: ClaraThreadMessage) => {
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
    if (!threadId) return
    try {
      await unretract.mutateAsync()
      endEdit(threadId)
      toast.success('Conversation restored')
    } catch (cause) {
      toast.error('Could not restore the conversation', {
        description: describeConnectionError(cause),
      })
    }
  }, [endEdit, threadId, unretract])

  const undoMessage = useCallback(
    async (message: ClaraThreadMessage) => {
      if (!threadId || message.type !== 'user' || !isPersonMessage(message)) return
      const toastID = `retract-${message.id}`
      toast.loading('Retracting…', { id: toastID })
      try {
        const result = await retract.mutateAsync({ messageID: message.id, files: false })
        beginEdit({
          target: { threadID: threadId, spaceID: spaceId },
          messageID: message.id,
          text: message.text,
          files: promptFilesFromUserMessage(message),
          laterCount: laterMessageCount(liveMessages(), message.id),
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
    [beginEdit, liveMessages, restoreRetracted, retract, threadId, spaceId]
  )

  /**
   * The default mode also applies to empty drafts created before the setting
   * changed. Only the first evaluation of an open draft is corrected so a manual
   * switch inside that draft is not immediately undone.
   */
  useEffect(() => {
    if (!thread || !isDraftThread || inboxQuery.isPending || draftCount > 0) return
    if (draftModeReset.current === thread.id) return
    draftModeReset.current = thread.id
    const request = resolveDefaultModeRequest(thread.harnessID)
    const current = threadModeOf(thread)
    const differs = request.modeID
      ? current.optionID !== request.modeID
      : request.mode
        ? current.kind !== request.mode
        : false
    if (differs) {
      setStagedMode(
        thread.id,
        request.modeID ? { optionID: request.modeID } : { mode: request.mode }
      )
    }
  }, [draftCount, inboxQuery.isPending, isDraftThread, thread, setStagedMode])

  const directory =
    thread?.location.directory ?? targetLocation?.canonical ?? targetLocation?.directory
  // The tree and the viewer must read the same copy as Git when a worktree is linked.
  const filesDirectory = thread ? threadGitDirectory(thread) : directory
  const { startNew } = useNewThread(space)
  const { startThread } = useStartThread({
    spaceID: spaceId,
    space: space ?? undefined,
    location: targetLocation,
  })
  const composeState = location.state as ChatRouteState | null
  const clearComposeState = useCallback(() => {
    navigate(location.pathname, { replace: true })
  }, [location.pathname, navigate])
  const handledCompose = useRef<string | null>(null)

  useEffect(() => {
    if (!composeState?.compose || !threadId) return
    if (handledCompose.current === location.key) return
    handledCompose.current = location.key
    // New can reopen the empty draft already on screen; start it from defaults.
    if (composeState.resetStaged) clearStaged(threadId)
    openComposer({
      target: { threadID: threadId, spaceID: spaceId },
      text: composeState.draftText,
      files: composeState.draftFiles,
    })
    clearComposeState()
  }, [clearComposeState, clearStaged, composeState, location.key, openComposer, spaceId, threadId])

  const switchDraftLocation = useCallback(
    async (
      source: ClaraThread,
      targetLocation: ClaraProjectLocation,
      selection?: DraftSettings
    ) => {
      const draft = draftFor(source.id) ?? { text: readDraft(source.id), files: [] }
      const sameHarness = source.harnessID === targetLocation.harnessID
      const pending = stagedFor(source.id)
      const staged = pending.mode
      const mode = {
        ...threadModeOf(source),
        ...(staged?.mode
          ? { kind: staged.mode }
          : staged?.optionID
            ? { kind: 'custom' as const, optionID: staged.optionID }
            : {}),
      }
      const created = await startThread(targetLocation, {
        // Without a choice, the model survives only where its harness does.
        model: selection
          ? selection.model
          : sameHarness
            ? (pending.model ?? source.model)
            : undefined,
        ...(selection?.mode
          ? {
              ...(selection.mode.mode ? { mode: selection.mode.mode } : {}),
              ...(selection.mode.optionID ? { modeID: selection.mode.optionID } : {}),
            }
          : mode.kind === 'custom'
            ? sameHarness && mode.optionID
              ? { modeID: mode.optionID }
              : {}
            : mode.planAvailable
              ? { mode: mode.kind }
              : {}),
        draftText: draft.text,
        draftFiles: draft.files,
      })
      if (!created) {
        toast.error('Could not move the draft', {
          description: 'The draft is unchanged. Try again.',
        })
        return
      }

      setStartFallback(source.id, null)
      saveDraft(source.id, '')
      setDraft(source.id, { text: '', files: [] })
      // The route owns the current tab until navigation settles, so close it on
      // the next task after the replacement thread becomes current.
      window.setTimeout(() => closeTab(source.id), 0)
      if (!client) return
      const discarded = await discardEmptyDraft(client, source.id, () => true)
      if (discarded === 'deleted') {
        void queryClient.invalidateQueries({ queryKey: ['threads'] })
      }
    },
    [client, closeTab, draftFor, queryClient, setDraft, stagedFor, startThread]
  )

  /** After a stop, offer the prompt that started the run for correction. */
  const handleStopped = useCallback(() => {
    if (!canRetract) return
    const last = liveMessages().findLast((message) => isPersonMessage(message))
    if (!last) return
    toast('Run stopped', {
      id: 'run-stopped',
      duration: 8000,
      action: { label: 'Edit last message', onClick: () => requestEdit(last) },
    })
  }, [canRetract, liveMessages, requestEdit])
  const handledSent = useRef(0)

  useEffect(() => {
    if (!lastSent || lastSent.threadID !== threadId || lastSent.nonce === handledSent.current) {
      return
    }
    handledSent.current = lastSent.nonce
    // The starred view would hide the prompt that was just sent.
    showAll()
    setScrollToEndRequest((value) => value + 1)
  }, [lastSent, showAll, threadId])

  useEffect(() => {
    saveSidePanelTab(panelTab)
  }, [panelTab])

  const clearOpenRequest = useCallback(() => setOpenRequest(undefined), [])

  const togglePanel = useCallback(() => {
    const panel = document.querySelector('[data-side-panel]')
    if (panel?.contains(document.activeElement)) {
      document.querySelector<HTMLElement>('[data-side-panel-toggle]')?.focus()
    }
    setInfoOpen((open) => !open)
  }, [])

  const openFilesPanel = useCallback(() => {
    setPanelTab('files')
    setOpenRequest('files')
    setInfoOpen(true)
  }, [])

  const openThreadInfo = useCallback(() => {
    setPanelTab('info')
    setOpenRequest('threadInfo')
    setInfoOpen(true)
  }, [])

  const openGitPanel = useCallback(() => {
    setPanelTab('files')
    setOpenRequest('git')
    setInfoOpen(true)
  }, [])

  const openFile = useCallback(
    (path: string, { diff = false }: { diff?: boolean } = {}) => {
      const next = new URLSearchParams(searchParams)
      next.delete('artifact')
      next.set('file', path)
      if (diff) next.set('diff', '1')
      else next.delete('diff')
      setSearchParams(next)
      if (!isDesktop) setInfoOpen(false)
    },
    [isDesktop, searchParams, setSearchParams]
  )

  const openArtifact = useCallback(
    (artifactID: string) => {
      const next = new URLSearchParams(searchParams)
      next.delete('file')
      next.delete('diff')
      next.set('artifact', artifactID)
      setSearchParams(next)
      if (!isDesktop) setInfoOpen(false)
    },
    [isDesktop, searchParams, setSearchParams]
  )

  const closeFile = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('file')
    next.delete('diff')
    next.delete('artifact')
    setSearchParams(next)
  }, [searchParams, setSearchParams])

  /** The composer is hidden behind an open file, and the sheet covers it. */
  const addToMessage = useCallback(
    (text: string) => {
      if (fileOpen) closeFile()
      if (!isDesktop) setInfoOpen(false)
      openComposer({ text, append: true })
    },
    [closeFile, fileOpen, isDesktop, openComposer]
  )

  /** The sheet covers the thread that opens next, so close it on narrow screens. */
  const forkFromPanel = useCallback(() => {
    if (!isDesktop) setInfoOpen(false)
    handleForkThread()
  }, [handleForkThread, isDesktop])

  const handlePanelDeleted = useCallback(
    (deleted: ClaraThread) => {
      if (!isDesktop) setInfoOpen(false)
      navigateAfterDelete([deleted])
    },
    [isDesktop, navigateAfterDelete]
  )

  const openRecords =
    messagesQuery.data?.history?.source === 'log'
      ? () => {
          // Records open in their own sheet, so never stack it on the panel's.
          if (!isDesktop) setInfoOpen(false)
          setRecordsOpen(true)
        }
      : undefined

  /** Show a call from the side panel in the transcript, which needs Activity on. */
  const revealToolCall = useCallback(
    (target: ToolCallTarget) => {
      if (!verbosity.activity) setVerbosityLevel('activity', true)
      if (fileOpen) closeFile()
      if (!isDesktop) setInfoOpen(false)
      showAll()
      setToolCallTarget(target)
    },
    [closeFile, fileOpen, isDesktop, setVerbosityLevel, showAll, verbosity.activity]
  )

  const previousFileThread = useRef(threadId)
  useEffect(() => {
    if (previousFileThread.current === threadId) return
    previousFileThread.current = threadId
    if (!searchParams.has('file') && !searchParams.has('artifact')) return
    const next = new URLSearchParams(searchParams)
    next.delete('file')
    next.delete('artifact')
    setSearchParams(next, { replace: true })
  }, [searchParams, threadId, setSearchParams])

  const toggleTerminal = useCallback(() => {
    setPanelTab('activity')
    setOpenRequest('toolCalls')
    setInfoOpen(true)
  }, [])

  const nextModel = (threadId ? stagedFor(threadId).model : undefined) ?? thread?.model
  const currentModel = resolveCatalogModel(
    (modelsQuery.data ?? []).filter((model) => isModelVisible(model, visibility)),
    nextModel
  )

  useEffect(() => {
    const cycle = () => {
      if (!threadId || !nextModel || !currentModel || currentModel.variants.length < 2) return
      const index = currentModel.variants.findIndex(
        (variant) => variant.id === modelVariant(nextModel)
      )
      const next = currentModel.variants[(index + 1) % currentModel.variants.length]
      setStagedModel(threadId, stageModel(thread?.model, { ...nextModel, variant: next.id }))
    }
    window.addEventListener('clara:cycle-variant', cycle)
    return () => window.removeEventListener('clara:cycle-variant', cycle)
  }, [currentModel, nextModel, thread?.model, threadId, setStagedModel])

  const copyLastReply = useCallback(() => {
    const last = liveMessages().findLast((message) => message.type === 'assistant')
    if (!last || last.type !== 'assistant') return
    const text = last.content
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n')
      .trim()
    if (!text) return
    void navigator.clipboard.writeText(text)
    toast.success('Copied last reply')
  }, [liveMessages])

  useKeybinds({
    onNewThread: startNew,
    onThreadInfo: openThreadInfo,
    onOpenFiles: openFilesPanel,
    onOpenGit: openGitPanel,
    onToggleTerminal: toggleTerminal,
    onTogglePanel: togglePanel,
    onCompact: () => {
      if (threadId && !busy) compact.mutate()
    },
    onCopyReply: copyLastReply,
    onToggleMessages: toggleAll,
    onOpenModels: () => window.dispatchEvent(new Event('clara:open-models')),
    onOpenAgents: () => window.dispatchEvent(new Event('clara:open-agents')),
    onCycleVariant: () => window.dispatchEvent(new Event('clara:cycle-variant')),
  })

  if (status !== 'connected') {
    return <ThreadSkeleton label="Connecting…" revealLabel />
  }

  if (!threadId) {
    return <Navigate to={spaceId ? settingsSpacePath(spaceId) : CHAT_PATH} replace />
  }

  return (
    <HarnessScopeProvider harnessID={harnessID}>
      <ThreadDock
        aside={
          activeThread && activeThread.id === threadId && infoOpen && isDesktop ? (
            <SidePanel
              thread={activeThread}
              snapshot={snapshot}
              messages={allMessages}
              directory={filesDirectory}
              spaceID={owningSpace?.id ?? spaceId}
              harness={harnessInfo}
              draft={isDraftThread}
              working={working}
              tab={panelTab}
              onTabChange={setPanelTab}
              openRequest={openRequest}
              onOpenRequestHandled={clearOpenRequest}
              onSelectToolCall={revealToolCall}
              selectedFile={openFilePath}
              onOpenFile={openFile}
              selectedArtifact={openArtifactID}
              onOpenArtifact={openArtifact}
              onAddToMessage={addToMessage}
              onFork={forkFromPanel}
              forkPending={forkPending}
              onDeleted={handlePanelDeleted}
              onOpenRecords={openRecords}
            />
          ) : undefined
        }
      >
        <div className="relative flex min-h-0 flex-1 flex-col">
          {threadQuery.isLoading ||
          (threadQuery.isError && !activeThread && !routeHistoryEntry && historyLookup.loading) ? (
            <ThreadSkeleton label="Loading thread…" />
          ) : !activeThread ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <Text as="p" weight="medium">
                Thread not found
              </Text>
              <Text as="p" variant="caption" tone="muted" className="max-w-sm">
                It may have been deleted or the server is unreachable.
              </Text>
              <Button asChild variant="outline" size="sm">
                <Link to={spaceId ? settingsSpacePath(spaceId) : SETTINGS_SPACES_PATH}>
                  <ArrowLeftIcon className="size-4" /> Back to threads
                </Link>
              </Button>
            </div>
          ) : (
            <>
              <ChatHeader
                thread={activeThread}
                spaceID={spaceId}
                active={busy}
                onStopped={handleStopped}
                infoOpen={infoOpen}
                onToggleInfo={togglePanel}
                onFind={handleOpenFind}
                canFind={canFind && !fileOpen}
                allCollapsed={allCollapsed}
                canToggleAll={canToggleAll}
                onToggleAll={toggleAll}
                verbosity={verbosity}
                onSetVerbosity={setVerbosityLevel}
              />
              {historyNotice && !historyEmpty ? (
                <HistoryStateNotice
                  history={messagesQuery.data?.history}
                  refreshing={historyRefreshing}
                  onRefresh={historyRefresh.refresh}
                />
              ) : null}
              <RunningSubagentsPanel
                key={activeThread.id}
                thread={activeThread}
                spaceID={owningSpace?.id ?? spaceId}
              />
              {fileOpen && directory ? (
                <>
                  <PermissionPanel
                    threadID={threadId}
                    directory={directory}
                    harnessID={harnessID}
                    messages={allMessages}
                    verbosity={verbosity}
                  />
                  {openArtifactID !== undefined ? (
                    <ArtifactViewer
                      key={openArtifactID}
                      threadID={threadId}
                      artifactID={openArtifactID}
                      onSend={addToMessage}
                      onClose={closeFile}
                    />
                  ) : openFilePath && openFileDiff ? (
                    <FileDiffViewer
                      key={`${filesDirectory}:${openFilePath}`}
                      directory={filesDirectory}
                      path={openFilePath}
                      onViewFile={() => openFile(openFilePath)}
                      onClose={closeFile}
                    />
                  ) : openFilePath ? (
                    <FileViewer
                      key={`${filesDirectory}:${openFilePath}`}
                      directory={filesDirectory}
                      path={openFilePath}
                      messagePath={messageFilePath(openFilePath, filesDirectory, directory)}
                      onSend={addToMessage}
                      onClose={closeFile}
                    />
                  ) : null}
                </>
              ) : (
                <>
                  {draftCount > 0 && !busy && !isArchivedThread(activeThread) && (
                    <DraftStartPanel key={threadId} threadID={threadId} count={draftCount} />
                  )}
                  <PermissionPanel
                    threadID={threadId}
                    directory={directory}
                    harnessID={harnessID}
                    messages={allMessages}
                    verbosity={verbosity}
                  />

                  <div ref={setSelectionBarSlot} data-rain="none" className="shrink-0" />

                  {messagesPending ? (
                    <ThreadSkeleton label="Loading conversation…" />
                  ) : messagesQuery.isError && allMessages.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                      <Text as="p" weight="medium">
                        Could not load the conversation
                      </Text>
                      <Text as="p" variant="caption" tone="muted" className="max-w-sm">
                        The server did not return this thread&apos;s messages.
                      </Text>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void messagesQuery.refetch()}
                      >
                        Retry
                      </Button>
                    </div>
                  ) : historyEmpty ? (
                    <HistoryConversationFallback
                      history={messagesQuery.data?.history}
                      refreshing={historyRefreshing}
                      onRefresh={historyRefresh.refresh}
                    />
                  ) : timeline.length === 0 && !snapshot.hasOlder ? (
                    isDraftThread ? (
                      <DraftThreadView hasDraft={hasLocalDraft} />
                    ) : (
                      <EmptyThreadView
                        title={allMessages.length > 0 ? 'Nothing to show' : 'No messages'}
                        description={
                          allMessages.length > 0
                            ? 'This thread has messages, but the current verbosity hides them.'
                            : 'This thread has no messages yet.'
                        }
                      />
                    )
                  ) : (
                    <div className="relative flex min-h-0 flex-1 flex-col">
                      {find.open && (
                        <ThreadFindBar
                          query={find.query}
                          onQueryChange={find.setQuery}
                          matchCount={find.matches.length}
                          currentIndex={find.currentIndex}
                          status={find.status}
                          focusRequest={find.focusRequest}
                          onPrevious={find.previous}
                          onNext={find.next}
                          onClose={handleCloseFind}
                          onRetry={find.retry}
                          starredOnly={starredOnly}
                          onToggleStarred={starredIDs.size > 0 ? find.toggleStarredOnly : undefined}
                        />
                      )}
                      <FindHighlightProvider
                        ranges={find.rangesBySegment}
                        currentMatchID={find.activeMatchID}
                        reveal={find.reveal}
                      >
                        <SelectionBarSlotContext value={selectionBarSlot}>
                          <MessageList
                            threadID={threadId}
                            items={starredTimeline ?? timeline}
                            scrollToEndRequest={scrollToEndRequest}
                            // Only the newest message can be the one being written.
                            streaming={
                              busy &&
                              (!starredTimeline ||
                                shownMessages.at(-1)?.id === allMessages.at(-1)?.id)
                            }
                            verbosity={starredTimeline ? STARRED_VERBOSITY : verbosity}
                            filtered={starredOnly}
                            emptyNotice={
                              starredOnly && find.status === 'complete'
                                ? 'The starred messages are no longer in this thread.'
                                : undefined
                            }
                            starredIDs={starredIDs}
                            onToggleStar={toggleStar}
                            revision={snapshot.revision}
                            historyRevision={snapshot.historyRevision}
                            collapsedIDs={collapsedIDs}
                            pendingStates={pendingStates}
                            hasOlder={snapshot.hasOlder && !starredOnly}
                            loadingOlder={messagesQuery.loadingOlder}
                            onLoadOlder={messagesQuery.loadOlder}
                            speechEnabled={voiceOutputAvailable}
                            speakingMessageID={speakingMessageID}
                            onToggleSpeech={handleToggleSpeech}
                            onToggleMessage={toggleMessage}
                            onForkMessage={handleForkMessage}
                            onForwardMessage={handleForwardMessage}
                            onAddSelection={handleAddSelection}
                            onEditMessage={requestEdit}
                            onUndoMessage={undoMessage}
                            undoMessageID={undoMessageID}
                            undoPending={retract.isPending}
                            canActOnMessage={canActOnMessage}
                            canEditMessage={canEditMessage}
                            canFork={!activeThread.readOnly}
                            actionsDisabled={forkPending || forwardPending}
                            modelName={modelName}
                            directory={directory}
                            findTarget={find.reveal}
                            findOpen={find.open}
                            onRevealMessage={expandMessage}
                            toolCallTarget={toolCallTarget}
                            onToolCallRevealed={clearToolCallTarget}
                            onVisibleRowKeyChange={handleVisibleRowKeyChange}
                          />
                        </SelectionBarSlotContext>
                      </FindHighlightProvider>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {!(fileOpen && directory) && (
            <ComposerPanel harnessID={harnessID} onSwitchDraftLocation={switchDraftLocation} />
          )}
        </div>
      </ThreadDock>

      {activeThread && activeThread.id === threadId && !isDesktop && (
        <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
          <SheetContent
            side="right"
            className="p-0 data-[side=right]:w-full sm:max-w-none"
            showCloseButton={false}
          >
            <SheetTitle className="sr-only">Thread panel</SheetTitle>
            <SheetDescription className="sr-only">
              Thread info, plan, cost, files, git changes, and tool calls
            </SheetDescription>
            <SidePanel
              thread={activeThread}
              snapshot={snapshot}
              messages={allMessages}
              directory={filesDirectory}
              spaceID={owningSpace?.id ?? spaceId}
              harness={harnessInfo}
              draft={isDraftThread}
              working={working}
              tab={panelTab}
              onTabChange={setPanelTab}
              openRequest={openRequest}
              onOpenRequestHandled={clearOpenRequest}
              onSelectToolCall={revealToolCall}
              selectedFile={openFilePath}
              onOpenFile={openFile}
              selectedArtifact={openArtifactID}
              onOpenArtifact={openArtifact}
              onAddToMessage={addToMessage}
              onFork={forkFromPanel}
              forkPending={forkPending}
              onDeleted={handlePanelDeleted}
              onOpenRecords={openRecords}
              onClose={() => setInfoOpen(false)}
              resizable={false}
              className="w-full pb-[env(safe-area-inset-bottom)]"
            />
          </SheetContent>
        </Sheet>
      )}

      <RetainedRecordsPanel threadID={threadId} open={recordsOpen} onOpenChange={setRecordsOpen} />

      <ForwardProjectDialog
        open={forwardChoice !== null}
        projects={forwardChoice?.projects ?? []}
        initialProjectID={forwardChoice?.initialProjectID}
        pending={forwardPending}
        onOpenChange={(open) => {
          if (!open) cancelForward()
        }}
        onConfirm={confirmForward}
      />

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

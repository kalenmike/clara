import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ClaraProjectWorkspace,
  ClaraSession,
  ClaraSessionInboxUser,
} from '@clara/api-contract'
import { Composer } from '@/components/chat/composer'
import type { HarnessModelSelection } from '@/components/chat/harness-model-dialog'
import { ComposerTabStrip } from '@/components/chat/composer-tab-strip'
import { useComposer } from '@/features/chat/composer-provider'
import { autoHideComposerMode } from '@/features/chat/composer-layout'
import { composerSessionTitle } from '@/features/chat/composer-session'
import type { ComposerDraft } from '@/features/chat/composer-tabs'
import { useComposerMenuOpen } from '@/features/chat/use-composer-menu-open'
import { useComposerTarget } from '@/features/chat/use-composer-target'
import { useAgents } from '@/features/catalog/use-catalog'
import { primaryAgents } from '@/features/agents/default-agent'
import { stageAgent, type StagedVariant } from '@/features/chat/composer-staging'
import { useComposerAutoHide } from '@/features/settings/use-composer-auto-hide'
import { useSessionWording } from '@/features/sessions/use-wording'
import { useComposerHeight } from '@/hooks/use-composer-height'
import { useElementHeight } from '@/hooks/use-element-height'
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'
import { readDraft } from '@/lib/storage'
import { cn } from '@clara/ui/lib/utils'

/** Matches the shell height transition, so the shape fade ends with it. */
const COMPOSER_SHAPE_MS = 150
/** The height transition plus a frame, so a stray scrollbar cannot flash. */
const COMPOSER_HEIGHT_SETTLE_MS = 170

export function ComposerPanel({
  harnessID,
  historyHovered,
  onDone,
  onSwitchDraftWorkspace,
}: {
  harnessID?: string
  /** The pointer is over the message history above the composer. */
  historyHovered: boolean
  /** Called after the session on screen is archived or deleted. */
  onDone: () => void
  onSwitchDraftWorkspace?: (
    session: ClaraSession,
    workspace: ClaraProjectWorkspace,
    selection: HarnessModelSelection
  ) => void
}) {
  const { selectedSessionID } = useComposer()
  if (!selectedSessionID) return null
  return (
    <ConnectedComposer
      sessionID={selectedSessionID}
      harnessID={harnessID}
      historyHovered={historyHovered}
      onDone={onDone}
      onSwitchDraftWorkspace={onSwitchDraftWorkspace}
    />
  )
}

function ConnectedComposer({
  sessionID,
  harnessID,
  historyHovered,
  onDone,
  onSwitchDraftWorkspace,
}: {
  sessionID: string
  harnessID?: string
  historyHovered: boolean
  onDone: () => void
  onSwitchDraftWorkspace?: (
    session: ClaraSession,
    workspace: ClaraProjectWorkspace,
    selection: HarnessModelSelection
  ) => void
}) {
  const {
    mode,
    expanded,
    tabs,
    draftFor,
    handoff,
    focusSignal,
    modelRequest,
    agentRequest,
    stagedFor,
    setStagedAgent,
    setStagedVariant,
    currentSessionID,
    selectTab,
    closeTab,
    toggleCollapse,
    toggleExpand,
    openModels,
    openAgents,
    consumeHandoff,
    setDraft,
    notifySent,
    editFor,
    endEdit,
    setEditFiles,
  } = useComposer()
  const { height, minHeight, maxHeight, dragging, handleProps } = useComposerHeight()
  const { enabled: autoHide, pinned, setPinned } = useComposerAutoHide()
  const isTouchDevice = useIsTouchDevice()
  const autoHideEnabled = autoHide && !isTouchDevice
  const [revealed, setRevealed] = useState(false)
  const [shapeEntering, setShapeEntering] = useState(false)
  const [heightSettling, setHeightSettling] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const [stripRef, stripHeight] = useElementHeight<HTMLDivElement>()
  const previousShape = useRef(mode)
  const menuOpen = useComposerMenuOpen(sectionRef, autoHideEnabled)

  /**
   * The header's controls are portaled from the transcript and session header,
   * so React's synthetic enter events follow those trees instead of this DOM.
   * A native listener treats every pointer over the composer, including the
   * portaled controls, as composer hover.
   */
  useEffect(() => {
    const section = sectionRef.current
    if (!section || !autoHideEnabled) return
    const reveal = () => setRevealed(true)
    section.addEventListener('pointerenter', reveal)
    return () => section.removeEventListener('pointerenter', reveal)
  }, [autoHideEnabled])
  const { lowerSingular } = useSessionWording()
  const { session, directory, busy, ready, empty, menuMode, planReady, disabled } =
    useComposerTarget(sessionID)
  const targetHarnessID = session?.harnessID ?? harnessID
  const agentsQuery = useAgents(targetHarnessID)
  const agents = useMemo(() => primaryAgents(agentsQuery.data), [agentsQuery.data])
  const staged = stagedFor(sessionID)
  const title = composerSessionTitle(session?.title, lowerSingular)
  const initialDraft: ComposerDraft = draftFor(sessionID) ?? {
    text: readDraft(sessionID),
    files: [],
  }
  const startText = handoff?.sessionID === sessionID ? handoff.text : undefined
  const startFiles = handoff?.sessionID === sessionID ? handoff.files : undefined
  const handoffID = handoff?.sessionID === sessionID ? handoff.id : undefined
  const edit = editFor(sessionID)

  useEffect(() => {
    if (handoff) consumeHandoff()
  }, [consumeHandoff, handoff])

  useEffect(() => {
    window.addEventListener('clara:open-models', openModels)
    window.addEventListener('clara:open-agents', openAgents)
    return () => {
      window.removeEventListener('clara:open-models', openModels)
      window.removeEventListener('clara:open-agents', openAgents)
    }
  }, [openAgents, openModels])

  const handleDraftChange = useCallback(
    (draft: ComposerDraft) => setDraft(sessionID, draft),
    [sessionID, setDraft]
  )

  const handleSwitchDraftWorkspace = useCallback(
    (workspace: ClaraProjectWorkspace, selection: HarnessModelSelection) => {
      if (session) onSwitchDraftWorkspace?.(session, workspace, selection)
    },
    [onSwitchDraftWorkspace, session]
  )

  const handleStageAgent = useCallback(
    (agent: string | undefined) => setStagedAgent(sessionID, agent),
    [sessionID, setStagedAgent]
  )

  const handleStageVariant = useCallback(
    (variant: StagedVariant | undefined) => setStagedVariant(sessionID, variant),
    [sessionID, setStagedVariant]
  )

  const handleSent = useCallback(
    (item?: ClaraSessionInboxUser) => {
      notifySent(sessionID, item)
      if (sessionID !== currentSessionID) closeTab(sessionID)
    },
    [closeTab, currentSessionID, notifySent, sessionID]
  )

  const handleDone = useCallback(
    (doneSessionID: string) => {
      if (doneSessionID === currentSessionID) onDone()
      else closeTab(doneSessionID)
    },
    [closeTab, currentSessionID, onDone]
  )

  const cycleAgent = useCallback(
    (direction: 1 | -1) => {
      if (agents.length === 0) return
      const index = agents.findIndex((agent) => agent.id === (staged.agent ?? session?.agent))
      const next = agents[(index + direction + agents.length) % agents.length]
      if (next) setStagedAgent(sessionID, stageAgent(session?.agent, next.id))
    },
    [agents, session?.agent, sessionID, setStagedAgent, staged.agent]
  )

  /**
   * Auto-hide is a latch: pointing at the composer opens it and only pointing
   * at the message history closes it again. Leaving for the sidebar or header
   * keeps whichever shape it had.
   */
  useEffect(() => {
    if (!autoHideEnabled || historyHovered) setRevealed(false)
  }, [autoHideEnabled, historyHovered])

  const displayMode = autoHideComposerMode(
    { mode, expanded },
    { enabled: autoHideEnabled, pinned, revealed, menuOpen }
  )
  const togglePinned = useCallback(() => setPinned(!pinned), [pinned, setPinned])

  /**
   * The shell animates its height between the strip and the dock. The editor is
   * taller than the shrinking shell while that runs, so hide its scrollbar until
   * the height settles instead of showing a bar for content that fits.
   */
  useEffect(() => {
    setHeightSettling(true)
    const timer = window.setTimeout(() => setHeightSettling(false), COMPOSER_HEIGHT_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [displayMode])

  /**
   * The dock and the fullscreen panel are different boxes, so the shape change
   * gets a quick fade instead of a height transition. Collapsing stays with the
   * height transition and is left alone here.
   */
  useEffect(() => {
    const previous = previousShape.current
    if (previous === displayMode) return
    previousShape.current = displayMode
    if (previous === 'minimized' || displayMode === 'minimized') return
    setShapeEntering(true)
    const timer = window.setTimeout(() => setShapeEntering(false), COMPOSER_SHAPE_MS)
    return () => window.clearTimeout(timer)
  }, [displayMode])

  const shellHeight =
    displayMode === 'maximized' ? null : displayMode === 'pinned' ? height : stripHeight

  return (
    <section
      ref={sectionRef}
      role="region"
      aria-label={`Composer for ${title}`}
      style={shellHeight ? { height: shellHeight } : undefined}
      className={cn(
        'relative flex flex-col overflow-hidden bg-popover text-popover-foreground',
        displayMode === 'maximized'
          ? 'fixed inset-0 z-50 rounded-none pt-[var(--safe-top)]'
          : 'w-full shrink-0 rounded-none shadow-[0_-12px_24px_-16px_rgba(0,0,0,0.35)]',
        shapeEntering && 'clara-composer-enter',
        heightSettling && 'clara-composer-scrollbar-hidden',
        displayMode !== 'maximized' &&
          !dragging &&
          'transition-[height] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none'
      )}
    >
      {displayMode === 'pinned' && (
        <div
          {...handleProps}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize composer"
          aria-valuenow={height}
          aria-valuemin={minHeight}
          aria-valuemax={maxHeight}
          tabIndex={0}
          className="group absolute inset-x-0 top-0 z-20 h-2 cursor-row-resize touch-none outline-none focus-visible:bg-primary/10 max-md:h-3"
        >
          <div
            className={cn(
              'absolute inset-x-0 top-0 h-px transition-colors',
              dragging
                ? 'bg-primary'
                : 'bg-transparent group-hover:bg-primary/50 group-focus-visible:bg-primary'
            )}
          />
        </div>
      )}

      <div ref={stripRef} className="shrink-0">
        <ComposerTabStrip
          tabs={tabs}
          mode={displayMode}
          autoHide={autoHideEnabled}
          pinned={pinned}
          currentSessionID={currentSessionID}
          selectedSessionID={sessionID}
          selectedPlanReady={planReady}
          onSelect={selectTab}
          onClose={closeTab}
          onToggleExpand={toggleExpand}
          onToggleCollapse={toggleCollapse}
          onTogglePin={togglePinned}
        />
      </div>

      <div
        inert={displayMode === 'minimized'}
        aria-hidden={displayMode === 'minimized'}
        className={cn(
          'flex min-h-0 flex-1 flex-col transition-opacity ease-out motion-reduce:transition-none',
          displayMode === 'minimized'
            ? 'pointer-events-none opacity-0 duration-100'
            : 'opacity-100 duration-150'
        )}
      >
        <Composer
          key={sessionID}
          session={session}
          sessionID={sessionID}
          directory={directory}
          harnessID={targetHarnessID}
          busy={busy}
          ready={ready}
          disabled={disabled}
          focusSignal={focusSignal}
          modelRequest={modelRequest}
          agentRequest={agentRequest}
          menuMode={menuMode}
          draft={empty}
          planReady={planReady}
          initialDraft={initialDraft}
          startText={startText}
          startFiles={startFiles}
          handoffID={handoffID}
          edit={edit}
          revert={session?.revert}
          onDraftChange={handleDraftChange}
          onEditComplete={() => endEdit(sessionID)}
          onEditFilesChange={(files) => setEditFiles(sessionID, files)}
          onSent={handleSent}
          onDone={handleDone}
          onCycleAgent={cycleAgent}
          stagedAgent={staged.agent}
          stagedVariant={staged.variant}
          onStageAgent={handleStageAgent}
          onStageVariant={handleStageVariant}
          onSwitchDraftWorkspace={handleSwitchDraftWorkspace}
        />
      </div>
    </section>
  )
}

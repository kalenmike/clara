import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClaraProjectLocation, ClaraThread } from '@clara/api-contract'
import { Composer } from '@/components/chat/composer'
import type { HarnessModelSelection } from '@/components/chat/harness-model-dialog'
import { ComposerTabStrip } from '@/components/chat/composer-tab-strip'
import { useComposer } from '@/features/chat/composer-provider'
import { composerThreadTitle } from '@/features/chat/composer-thread'
import type { ComposerDraft } from '@/features/chat/composer-tabs'
import { settleStart } from '@/features/projects/settle-start'
import { useComposerTarget } from '@/features/chat/use-composer-target'
import type { StagedMode, StagedVariant } from '@/features/chat/composer-staging'
import { nextMode, threadModeOf } from '@/features/chat/thread-mode'
import { useComposerHeight } from '@/hooks/use-composer-height'
import { useElementHeight } from '@/hooks/use-element-height'
import { readDraft } from '@/lib/storage'
import { cn } from '@clara/ui/lib/utils'

/** Matches the shell height transition, so the shape fade ends with it. */
const COMPOSER_SHAPE_MS = 150
/** The height transition plus a frame, so a stray scrollbar cannot flash. */
const COMPOSER_HEIGHT_SETTLE_MS = 170

export function ComposerPanel({
  harnessID,
  onDone,
  onSwitchDraftLocation,
}: {
  harnessID?: string
  /** Called after the thread on screen is archived or deleted. */
  onDone: () => void
  onSwitchDraftLocation?: (
    thread: ClaraThread,
    location: ClaraProjectLocation,
    selection?: HarnessModelSelection
  ) => void
}) {
  const { selectedThreadID } = useComposer()
  if (!selectedThreadID) return null
  return (
    <ConnectedComposer
      threadID={selectedThreadID}
      harnessID={harnessID}
      onDone={onDone}
      onSwitchDraftLocation={onSwitchDraftLocation}
    />
  )
}

function ConnectedComposer({
  threadID,
  harnessID,
  onDone,
  onSwitchDraftLocation,
}: {
  threadID: string
  harnessID?: string
  onDone: () => void
  onSwitchDraftLocation?: (
    thread: ClaraThread,
    location: ClaraProjectLocation,
    selection?: HarnessModelSelection
  ) => void
}) {
  const {
    mode,
    tabs,
    draftFor,
    handoff,
    focusSignal,
    modelRequest,
    agentRequest,
    stagedFor,
    setStagedAgent,
    setStagedMode,
    setStagedVariant,
    currentThreadID,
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
  const [shapeEntering, setShapeEntering] = useState(false)
  const [heightSettling, setHeightSettling] = useState(false)
  const [stripRef, stripHeight] = useElementHeight<HTMLDivElement>()
  const previousShape = useRef(mode)
  const { thread, directory, busy, ready, empty, menuMode, planReady, disabled } =
    useComposerTarget(threadID)
  const targetHarnessID = thread?.harnessID ?? harnessID
  const staged = stagedFor(threadID)
  const title = composerThreadTitle(thread?.title)
  const initialDraft: ComposerDraft = draftFor(threadID) ?? {
    text: readDraft(threadID),
    files: [],
  }
  const startText = handoff?.threadID === threadID ? handoff.text : undefined
  const startFiles = handoff?.threadID === threadID ? handoff.files : undefined
  const handoffAppend = handoff?.threadID === threadID ? handoff.append : undefined
  const handoffID = handoff?.threadID === threadID ? handoff.id : undefined
  const edit = editFor(threadID)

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
    (draft: ComposerDraft) => setDraft(threadID, draft),
    [threadID, setDraft]
  )

  const handleSwitchDraftLocation = useCallback(
    (location: ClaraProjectLocation, selection?: HarnessModelSelection) => {
      if (thread) onSwitchDraftLocation?.(thread, location, selection)
    },
    [onSwitchDraftLocation, thread]
  )

  const handleStageAgent = useCallback(
    (agent: string | undefined) => setStagedAgent(threadID, agent),
    [threadID, setStagedAgent]
  )

  const handleStageMode = useCallback(
    (next: StagedMode | undefined) => setStagedMode(threadID, next),
    [threadID, setStagedMode]
  )

  const handleStageVariant = useCallback(
    (variant: StagedVariant | undefined) => setStagedVariant(threadID, variant),
    [threadID, setStagedVariant]
  )

  const handleSent = useCallback(() => {
    if (thread) settleStart(thread)
    notifySent(threadID)
    if (threadID !== currentThreadID) closeTab(threadID)
  }, [closeTab, currentThreadID, notifySent, thread, threadID])

  const handleDone = useCallback(
    (doneThreadID: string) => {
      if (doneThreadID === currentThreadID) onDone()
      else closeTab(doneThreadID)
    },
    [closeTab, currentThreadID, onDone]
  )

  const cycleMode = useCallback(() => {
    const current = threadModeOf(thread)
    if (!current.planAvailable) return
    const staged = stagedFor(threadID).mode
    const active = staged?.mode
      ? { ...current, kind: staged.mode }
      : staged?.optionID
        ? { ...current, kind: 'custom' as const }
        : current
    const next = nextMode(active)
    setStagedMode(threadID, { mode: next, label: next === 'plan' ? 'Plan' : 'Act' })
    setStagedAgent(threadID, undefined)
  }, [thread, threadID, setStagedMode, setStagedAgent, stagedFor])

  /**
   * The shell animates its height between the strip and the dock. The editor is
   * taller than the shrinking shell while that runs, so hide its scrollbar until
   * the height settles instead of showing a bar for content that fits.
   */
  useEffect(() => {
    setHeightSettling(true)
    const timer = window.setTimeout(() => setHeightSettling(false), COMPOSER_HEIGHT_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [mode])

  /**
   * The dock and the fullscreen panel are different boxes, so the shape change
   * gets a quick fade instead of a height transition. Collapsing stays with the
   * height transition and is left alone here.
   */
  useEffect(() => {
    const previous = previousShape.current
    if (previous === mode) return
    previousShape.current = mode
    if (previous === 'minimized' || mode === 'minimized') return
    setShapeEntering(true)
    const timer = window.setTimeout(() => setShapeEntering(false), COMPOSER_SHAPE_MS)
    return () => window.clearTimeout(timer)
  }, [mode])

  const shellHeight = mode === 'maximized' ? null : mode === 'pinned' ? height : stripHeight

  return (
    <section
      role="region"
      data-rain="none"
      aria-label={`Composer for ${title}`}
      style={shellHeight ? { height: shellHeight } : undefined}
      className={cn(
        'relative flex flex-col overflow-hidden bg-popover text-popover-foreground',
        mode === 'maximized'
          ? 'fixed inset-0 z-50 rounded-none pt-[var(--safe-top)]'
          : 'w-full shrink-0 rounded-none shadow-[0_-12px_24px_-16px_rgba(0,0,0,0.35)]',
        shapeEntering && 'clara-composer-enter',
        heightSettling && 'clara-composer-scrollbar-hidden',
        mode !== 'maximized' &&
          !dragging &&
          'transition-[height] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none'
      )}
    >
      {mode === 'pinned' && (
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
          mode={mode}
          currentThreadID={currentThreadID}
          selectedThreadID={threadID}
          onSelect={selectTab}
          onClose={closeTab}
          onToggleExpand={toggleExpand}
          onToggleCollapse={toggleCollapse}
        />
      </div>

      <div
        inert={mode === 'minimized'}
        aria-hidden={mode === 'minimized'}
        className={cn(
          'flex min-h-0 flex-1 flex-col transition-opacity ease-out motion-reduce:transition-none',
          mode === 'minimized'
            ? 'pointer-events-none opacity-0 duration-100'
            : 'opacity-100 duration-150'
        )}
      >
        <Composer
          key={threadID}
          thread={thread}
          threadID={threadID}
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
          appendText={handoffAppend}
          handoffID={handoffID}
          edit={edit}
          revert={thread?.revert}
          onDraftChange={handleDraftChange}
          onEditComplete={() => endEdit(threadID)}
          onEditFilesChange={(files) => setEditFiles(threadID, files)}
          onSent={handleSent}
          onDone={handleDone}
          onCycleMode={cycleMode}
          stagedAgent={staged.agent}
          stagedMode={staged.mode}
          stagedVariant={staged.variant}
          onStageAgent={handleStageAgent}
          onStageMode={handleStageMode}
          onStageVariant={handleStageVariant}
          onSwitchDraftLocation={handleSwitchDraftLocation}
        />
      </div>
    </section>
  )
}

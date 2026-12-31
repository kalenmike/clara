/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useMatches } from 'react-router'
import {
  COMPOSER_LAYOUT_DEFAULT,
  expandComposer,
  restoreComposer,
  toggleComposerCollapse,
  type ComposerLayout,
} from '@/features/chat/composer-layout'
import {
  routeComposerTarget,
  type ComposerMode,
  type ComposerTarget,
} from '@/features/chat/composer-thread'
import {
  ensureComposerTab,
  hasComposerInput,
  leaveComposerTab,
  parseComposerTabs,
  pruneComposerTabs,
  removeComposerTab,
  serializeComposerTabs,
  type ComposerDraft,
  type ComposerTab,
} from '@/features/chat/composer-tabs'
import type { ClaraModelRef } from '@clara/api-contract'
import { sameModel, type ComposerStaging, type StagedMode } from '@/features/chat/composer-staging'
import { clearLiveInput, setLiveInput } from '@/features/chat/unsent-input'
import type { PromptFile } from '@/features/chat/use-chat'
import { useMediaQuery } from '@/hooks/use-media-query'
import { readComposerTabsRaw, readDraft, saveComposerTabsRaw } from '@/lib/storage'

type ComposerHandoff = {
  id: number
  threadID: string
  text?: string
  files?: PromptFile[]
  /** Add the text after the current draft instead of replacing it. */
  append?: boolean
}

type OpenComposerOptions = {
  target?: ComposerTarget
  text?: string
  files?: PromptFile[]
  /** Add the text after the current draft instead of replacing it. */
  append?: boolean
  model?: boolean
  agent?: boolean
}

/** A sent message the composer is replacing on the next send. */
export type ComposerEdit = {
  messageID: string
  /** Restore tracked files changed after the message when it is replaced. */
  files: boolean
  /** Loaded messages the replacement will remove. */
  laterCount: number
}

type BeginEditOptions = {
  target?: ComposerTarget
  messageID: string
  text: string
  files?: PromptFile[]
  laterCount?: number
}

type SentSignal = {
  threadID: string
  nonce: number
}

type ComposerContextValue = {
  mode: ComposerMode
  tabs: ComposerTab[]
  currentThreadID: string | undefined
  selectedThreadID: string | null
  draftFor: (threadID: string) => ComposerDraft | undefined
  stagedFor: (threadID: string) => ComposerStaging
  setStagedAgent: (threadID: string, agent: string | undefined) => void
  setStagedMode: (threadID: string, mode: StagedMode | undefined) => void
  setStagedModel: (threadID: string, model: ClaraModelRef | undefined) => void
  clearStaged: (threadID: string) => void
  handoff: ComposerHandoff | null
  focusSignal: number
  modelRequest: number
  agentRequest: number
  lastSent: SentSignal | null
  editFor: (threadID: string) => ComposerEdit | undefined
  open: (options?: OpenComposerOptions) => void
  beginEdit: (options: BeginEditOptions) => void
  endEdit: (threadID: string) => void
  setEditFiles: (threadID: string, files: boolean) => void
  selectTab: (threadID: string) => void
  closeTab: (threadID: string) => void
  forgetTab: (threadID: string) => void
  toggleExpand: () => void
  toggleCollapse: () => void
  openModels: () => void
  openAgents: () => void
  consumeHandoff: () => void
  setDraft: (threadID: string, draft: ComposerDraft) => void
  draftState: (threadID: string | undefined) => boolean | undefined
  notifySent: (threadID: string) => void
}

const ComposerContext = createContext<ComposerContextValue | null>(null)

function useComposerRoute() {
  const matches = useMatches()

  return useMemo(() => {
    let spaceID: string | undefined
    let threadID: string | undefined
    for (const match of matches) {
      if (match.params.spaceId) spaceID = match.params.spaceId
      if (match.params.threadId) threadID = match.params.threadId
    }
    return routeComposerTarget(spaceID, threadID)
  }, [matches])
}

function initialComposerTabs(route: ComposerTarget | null): ComposerTab[] {
  const stored = pruneComposerTabs(
    parseComposerTabs(readComposerTabsRaw()),
    route?.threadID,
    (threadID) => readDraft(threadID).trim().length > 0
  )
  return route ? ensureComposerTab(stored, route) : stored
}

export function ComposerProvider({ children }: { children: ReactNode }) {
  const route = useComposerRoute()
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const [layout, setLayout] = useState<ComposerLayout>(COMPOSER_LAYOUT_DEFAULT)
  const [tabs, setTabs] = useState<ComposerTab[]>(() => initialComposerTabs(route))
  const [selectedThreadID, setSelectedThreadID] = useState<string | null>(route?.threadID ?? null)
  const [draftFlags, setDraftFlags] = useState<Record<string, boolean>>({})
  const [handoff, setHandoff] = useState<ComposerHandoff | null>(null)
  const [focusSignal, setFocusSignal] = useState(0)
  const [modelRequest, setModelRequest] = useState(0)
  const [agentRequest, setAgentRequest] = useState(0)
  const [lastSent, setLastSent] = useState<SentSignal | null>(null)
  const [edits, setEdits] = useState<Record<string, ComposerEdit>>({})
  const [staging, setStaging] = useState<Record<string, ComposerStaging>>({})
  const handoffSeq = useRef(0)
  const sentSeq = useRef(0)
  const draftsRef = useRef<Record<string, ComposerDraft>>({})
  const previousRoute = useRef<ComposerTarget | null>(route)

  /**
   * Only the mobile layout can collapse the composer. Widening the window past
   * the breakpoint restores it, because the desktop strip has no restore control.
   */
  useEffect(() => {
    if (isDesktop) setLayout((current) => restoreComposer(current))
  }, [isDesktop])

  useEffect(() => clearLiveInput, [])

  const stagedFor = useCallback(
    (threadID: string): ComposerStaging => staging[threadID] ?? {},
    [staging]
  )

  const setStagedAgent = useCallback((threadID: string, agent: string | undefined) => {
    setStaging((current) => {
      const existing = current[threadID]
      if (!agent) {
        if (!existing?.agent) return current
        const next = { ...current }
        const rest = { ...existing }
        delete rest.agent
        if (rest.mode || rest.model) next[threadID] = rest
        else delete next[threadID]
        return next
      }
      if (existing?.agent === agent) return current
      return { ...current, [threadID]: { ...existing, agent } }
    })
  }, [])

  const setStagedMode = useCallback((threadID: string, mode: StagedMode | undefined) => {
    setStaging((current) => {
      const existing = current[threadID]
      if (!mode || (!mode.mode && !mode.optionID)) {
        if (!existing?.mode) return current
        const next = { ...current }
        const rest = { ...existing }
        delete rest.mode
        if (rest.agent || rest.model) next[threadID] = rest
        else delete next[threadID]
        return next
      }
      if (
        existing?.mode?.mode === mode.mode &&
        existing?.mode?.optionID === mode.optionID &&
        existing?.mode?.label === mode.label
      ) {
        return current
      }
      return { ...current, [threadID]: { ...existing, mode } }
    })
  }, [])

  const setStagedModel = useCallback((threadID: string, model: ClaraModelRef | undefined) => {
    setStaging((current) => {
      const existing = current[threadID]
      if (!model) {
        if (!existing?.model) return current
        const next = { ...current }
        const rest = { ...existing }
        delete rest.model
        if (rest.agent || rest.mode) next[threadID] = rest
        else delete next[threadID]
        return next
      }
      if (sameModel(existing?.model, model)) return current
      return { ...current, [threadID]: { ...existing, model } }
    })
  }, [])

  const clearStaged = useCallback((threadID: string) => {
    setStaging((current) => {
      if (!current[threadID]) return current
      const next = { ...current }
      delete next[threadID]
      return next
    })
  }, [])

  /**
   * The route owns the thread on screen. Leaving a thread keeps its tab only
   * while that thread's composer has unsent text or attachments.
   */
  useEffect(() => {
    const previous = previousRoute.current
    previousRoute.current = route

    if (!route) {
      if (previous && !hasComposerInput(draftsRef.current[previous.threadID])) {
        clearStaged(previous.threadID)
      }
      setSelectedThreadID(null)
      return
    }

    if (previous && previous.threadID !== route.threadID) {
      const hasInput = hasComposerInput(draftsRef.current[previous.threadID])
      if (!hasInput) clearStaged(previous.threadID)
      setTabs((current) =>
        leaveComposerTab({ tabs: current, leaving: previous, hasInput, next: route })
      )
    } else {
      setTabs((current) => ensureComposerTab(current, route))
    }
    setSelectedThreadID(route.threadID)
  }, [clearStaged, route])

  useEffect(() => {
    const current = route?.threadID
    const persisted = tabs.filter(
      (tab) => tab.threadID === current || hasComposerInput(draftsRef.current[tab.threadID])
    )
    saveComposerTabsRaw(serializeComposerTabs(persisted))
  }, [draftFlags, route?.threadID, tabs])

  const open = useCallback(
    (options: OpenComposerOptions = {}) => {
      const target = options.target ?? route
      if (!target) return

      setTabs((current) => ensureComposerTab(current, target))
      setSelectedThreadID(target.threadID)
      setLayout((current) => restoreComposer(current))
      if (options.text !== undefined || options.files !== undefined) {
        handoffSeq.current += 1
        setHandoff({
          id: handoffSeq.current,
          threadID: target.threadID,
          text: options.text,
          files: options.files,
          append: options.append,
        })
      } else {
        setHandoff(null)
      }
      setFocusSignal((value) => value + 1)
      if (options.model) setModelRequest((value) => value + 1)
      if (options.agent) setAgentRequest((value) => value + 1)
    },
    [route]
  )

  const beginEdit = useCallback(
    (options: BeginEditOptions) => {
      const target = options.target ?? route
      if (!target) return
      setEdits((current) => ({
        ...current,
        [target.threadID]: {
          messageID: options.messageID,
          files: false,
          laterCount: options.laterCount ?? 0,
        },
      }))
      open({ target, text: options.text, files: options.files })
    },
    [open, route]
  )

  const endEdit = useCallback((threadID: string) => {
    setEdits((current) => {
      if (!current[threadID]) return current
      const next = { ...current }
      delete next[threadID]
      return next
    })
  }, [])

  const setEditFiles = useCallback((threadID: string, files: boolean) => {
    setEdits((current) => {
      const edit = current[threadID]
      if (!edit || edit.files === files) return current
      return { ...current, [threadID]: { ...edit, files } }
    })
  }, [])

  const editFor = useCallback((threadID: string) => edits[threadID], [edits])

  const selectTab = useCallback((threadID: string) => {
    setSelectedThreadID(threadID)
    setLayout((current) => restoreComposer(current))
    setFocusSignal((value) => value + 1)
  }, [])

  const closeTab = useCallback(
    (threadID: string) => {
      if (threadID === route?.threadID) return
      clearStaged(threadID)
      setTabs((current) => removeComposerTab(current, threadID))
      setSelectedThreadID((current) => (current === threadID ? (route?.threadID ?? null) : current))
    },
    [clearStaged, route?.threadID]
  )

  const toggleExpand = useCallback(() => {
    setLayout((current) => expandComposer(current))
    setFocusSignal((value) => value + 1)
  }, [])

  const toggleCollapse = useCallback(() => {
    setLayout((current) => toggleComposerCollapse(current))
  }, [])

  const openModels = useCallback(() => {
    setLayout((current) => restoreComposer(current))
    setModelRequest((value) => value + 1)
    setFocusSignal((value) => value + 1)
  }, [])

  const openAgents = useCallback(() => {
    setLayout((current) => restoreComposer(current))
    setAgentRequest((value) => value + 1)
    setFocusSignal((value) => value + 1)
  }, [])

  const consumeHandoff = useCallback(() => {
    setHandoff(null)
  }, [])

  const setDraft = useCallback((threadID: string, draft: ComposerDraft) => {
    setLiveInput(threadID, hasComposerInput(draft))
    const existing = draftsRef.current[threadID]
    if (existing && existing.text === draft.text && existing.files === draft.files) return
    draftsRef.current = { ...draftsRef.current, [threadID]: draft }
    const input = hasComposerInput(draft)
    setDraftFlags((current) =>
      current[threadID] === input ? current : { ...current, [threadID]: input }
    )
  }, [])

  /**
   * Drop a tab and all of its in-memory input after a local draft becomes a
   * real thread, or after it was deleted from the sidebar. The current route
   * ignores closeTab, so this also clears the current tab before navigation.
   */
  const forgetTab = useCallback(
    (threadID: string) => {
      clearStaged(threadID)
      setTabs((current) => removeComposerTab(current, threadID))
      setSelectedThreadID((current) => (current === threadID ? (route?.threadID ?? null) : current))
      setEdits((current) => {
        if (!current[threadID]) return current
        const next = { ...current }
        delete next[threadID]
        return next
      })
      setLiveInput(threadID, false)
      if (draftsRef.current[threadID]) {
        const next = { ...draftsRef.current }
        delete next[threadID]
        draftsRef.current = next
      }
      setDraftFlags((current) => {
        if (!(threadID in current)) return current
        const next = { ...current }
        delete next[threadID]
        return next
      })
    },
    [clearStaged, route?.threadID]
  )

  /** The latest text and attachments for a tab, without re-rendering on typing. */
  const draftFor = useCallback((threadID: string) => draftsRef.current[threadID], [])

  const draftState = useCallback(
    (threadID: string | undefined) => {
      if (!threadID) return undefined
      return draftFlags[threadID]
    },
    [draftFlags]
  )

  const notifySent = useCallback(
    (threadID: string) => {
      if (route?.threadID !== threadID) return
      sentSeq.current += 1
      setLastSent({ threadID, nonce: sentSeq.current })
    },
    [route?.threadID]
  )

  const value = useMemo(
    () => ({
      mode: layout.mode,
      tabs,
      currentThreadID: route?.threadID,
      selectedThreadID,
      draftFor,
      stagedFor,
      setStagedAgent,
      setStagedMode,
      setStagedModel,
      clearStaged,
      handoff,
      focusSignal,
      modelRequest,
      agentRequest,
      lastSent,
      editFor,
      open,
      beginEdit,
      endEdit,
      setEditFiles,
      selectTab,
      closeTab,
      forgetTab,
      toggleExpand,
      toggleCollapse,
      openModels,
      openAgents,
      consumeHandoff,
      setDraft,
      draftState,
      notifySent,
    }),
    [
      agentRequest,
      beginEdit,
      clearStaged,
      closeTab,
      consumeHandoff,
      draftFor,
      draftState,
      editFor,
      endEdit,
      focusSignal,
      forgetTab,
      handoff,
      lastSent,
      layout.mode,
      toggleCollapse,
      modelRequest,
      notifySent,
      open,
      openAgents,
      openModels,
      route?.threadID,
      selectTab,
      selectedThreadID,
      setDraft,
      setEditFiles,
      setStagedAgent,
      setStagedMode,
      setStagedModel,
      stagedFor,
      tabs,
      toggleExpand,
    ]
  )

  return <ComposerContext.Provider value={value}>{children}</ComposerContext.Provider>
}

export function useComposer() {
  const value = useContext(ComposerContext)
  if (!value) throw new Error('useComposer must be used inside ComposerProvider')
  return value
}

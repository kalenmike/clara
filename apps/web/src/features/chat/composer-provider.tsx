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
import type { ClaraSessionInboxUser } from '@clara/api-contract'
import {
  COMPOSER_LAYOUT_DEFAULT,
  expandComposer,
  restoreComposer,
  toggleComposerCollapse,
  type ComposerLayout,
  type ExpandedComposerMode,
} from '@/features/chat/composer-layout'
import {
  routeComposerTarget,
  type ComposerMode,
  type ComposerTarget,
} from '@/features/chat/composer-session'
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
import type { ComposerStaging, StagedVariant } from '@/features/chat/composer-staging'
import type { PromptFile } from '@/features/chat/use-chat'
import { readComposerTabsRaw, readDraft, saveComposerTabsRaw } from '@/lib/storage'

type ComposerHandoff = {
  id: number
  sessionID: string
  text?: string
  files?: PromptFile[]
}

type OpenComposerOptions = {
  target?: ComposerTarget
  text?: string
  files?: PromptFile[]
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
  sessionID: string
  nonce: number
  /** The accepted prompt, when the send was a plain message that can be undone. */
  item?: ClaraSessionInboxUser
}

type ComposerContextValue = {
  mode: ComposerMode
  expanded: ExpandedComposerMode
  tabs: ComposerTab[]
  currentSessionID: string | undefined
  selectedSessionID: string | null
  draftFor: (sessionID: string) => ComposerDraft | undefined
  stagedFor: (sessionID: string) => ComposerStaging
  setStagedAgent: (sessionID: string, agent: string | undefined) => void
  setStagedVariant: (sessionID: string, variant: StagedVariant | undefined) => void
  clearStaged: (sessionID: string) => void
  handoff: ComposerHandoff | null
  focusSignal: number
  modelRequest: number
  agentRequest: number
  lastSent: SentSignal | null
  editFor: (sessionID: string) => ComposerEdit | undefined
  open: (options?: OpenComposerOptions) => void
  beginEdit: (options: BeginEditOptions) => void
  endEdit: (sessionID: string) => void
  setEditFiles: (sessionID: string, files: boolean) => void
  selectTab: (sessionID: string) => void
  closeTab: (sessionID: string) => void
  toggleExpand: () => void
  toggleCollapse: () => void
  openModels: () => void
  openAgents: () => void
  consumeHandoff: () => void
  setDraft: (sessionID: string, draft: ComposerDraft) => void
  draftState: (sessionID: string | undefined) => boolean | undefined
  notifySent: (sessionID: string, item?: ClaraSessionInboxUser) => void
}

const ComposerContext = createContext<ComposerContextValue | null>(null)

function useComposerRoute() {
  const matches = useMatches()

  return useMemo(() => {
    let projectID: string | undefined
    let sessionID: string | undefined
    for (const match of matches) {
      if (match.params.projectId) projectID = match.params.projectId
      if (match.params.sessionId) sessionID = match.params.sessionId
    }
    return routeComposerTarget(projectID, sessionID)
  }, [matches])
}

function initialComposerTabs(route: ComposerTarget | null): ComposerTab[] {
  const stored = pruneComposerTabs(
    parseComposerTabs(readComposerTabsRaw()),
    route?.sessionID,
    (sessionID) => readDraft(sessionID).trim().length > 0
  )
  return route ? ensureComposerTab(stored, route) : stored
}

export function ComposerProvider({ children }: { children: ReactNode }) {
  const route = useComposerRoute()
  const [layout, setLayout] = useState<ComposerLayout>(COMPOSER_LAYOUT_DEFAULT)
  const [tabs, setTabs] = useState<ComposerTab[]>(() => initialComposerTabs(route))
  const [selectedSessionID, setSelectedSessionID] = useState<string | null>(
    route?.sessionID ?? null
  )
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

  const stagedFor = useCallback(
    (sessionID: string): ComposerStaging => staging[sessionID] ?? {},
    [staging]
  )

  const setStagedAgent = useCallback((sessionID: string, agent: string | undefined) => {
    setStaging((current) => {
      const existing = current[sessionID]
      if (!agent) {
        if (!existing?.agent) return current
        const next = { ...current }
        const rest = { ...existing }
        delete rest.agent
        if (rest.variant) next[sessionID] = rest
        else delete next[sessionID]
        return next
      }
      if (existing?.agent === agent) return current
      return { ...current, [sessionID]: { ...existing, agent } }
    })
  }, [])

  const setStagedVariant = useCallback((sessionID: string, variant: StagedVariant | undefined) => {
    setStaging((current) => {
      const existing = current[sessionID]
      if (!variant) {
        if (!existing?.variant) return current
        const next = { ...current }
        const rest = { ...existing }
        delete rest.variant
        if (rest.agent) next[sessionID] = rest
        else delete next[sessionID]
        return next
      }
      if (
        existing?.variant?.variant === variant.variant &&
        existing.variant.modelID === variant.modelID &&
        existing.variant.providerID === variant.providerID
      ) {
        return current
      }
      return { ...current, [sessionID]: { ...existing, variant } }
    })
  }, [])

  const clearStaged = useCallback((sessionID: string) => {
    setStaging((current) => {
      if (!current[sessionID]) return current
      const next = { ...current }
      delete next[sessionID]
      return next
    })
  }, [])

  /**
   * The route owns the session on screen. Leaving a session keeps its tab only
   * while that session's composer has unsent text or attachments.
   */
  useEffect(() => {
    const previous = previousRoute.current
    previousRoute.current = route

    if (!route) {
      if (previous && !hasComposerInput(draftsRef.current[previous.sessionID])) {
        clearStaged(previous.sessionID)
      }
      setSelectedSessionID(null)
      return
    }

    if (previous && previous.sessionID !== route.sessionID) {
      const hasInput = hasComposerInput(draftsRef.current[previous.sessionID])
      if (!hasInput) clearStaged(previous.sessionID)
      setTabs((current) =>
        leaveComposerTab({ tabs: current, leaving: previous, hasInput, next: route })
      )
    } else {
      setTabs((current) => ensureComposerTab(current, route))
    }
    setSelectedSessionID(route.sessionID)
  }, [clearStaged, route])

  useEffect(() => {
    const current = route?.sessionID
    const persisted = tabs.filter(
      (tab) => tab.sessionID === current || hasComposerInput(draftsRef.current[tab.sessionID])
    )
    saveComposerTabsRaw(serializeComposerTabs(persisted))
  }, [draftFlags, route?.sessionID, tabs])

  const open = useCallback(
    (options: OpenComposerOptions = {}) => {
      const target = options.target ?? route
      if (!target) return

      setTabs((current) => ensureComposerTab(current, target))
      setSelectedSessionID(target.sessionID)
      setLayout((current) => restoreComposer(current))
      if (options.text !== undefined || options.files !== undefined) {
        handoffSeq.current += 1
        setHandoff({
          id: handoffSeq.current,
          sessionID: target.sessionID,
          text: options.text,
          files: options.files,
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
        [target.sessionID]: {
          messageID: options.messageID,
          files: false,
          laterCount: options.laterCount ?? 0,
        },
      }))
      open({ target, text: options.text, files: options.files })
    },
    [open, route]
  )

  const endEdit = useCallback((sessionID: string) => {
    setEdits((current) => {
      if (!current[sessionID]) return current
      const next = { ...current }
      delete next[sessionID]
      return next
    })
  }, [])

  const setEditFiles = useCallback((sessionID: string, files: boolean) => {
    setEdits((current) => {
      const edit = current[sessionID]
      if (!edit || edit.files === files) return current
      return { ...current, [sessionID]: { ...edit, files } }
    })
  }, [])

  const editFor = useCallback((sessionID: string) => edits[sessionID], [edits])

  const selectTab = useCallback((sessionID: string) => {
    setSelectedSessionID(sessionID)
    setLayout((current) => restoreComposer(current))
    setFocusSignal((value) => value + 1)
  }, [])

  const closeTab = useCallback(
    (sessionID: string) => {
      if (sessionID === route?.sessionID) return
      clearStaged(sessionID)
      setTabs((current) => removeComposerTab(current, sessionID))
      setSelectedSessionID((current) =>
        current === sessionID ? (route?.sessionID ?? null) : current
      )
    },
    [clearStaged, route?.sessionID]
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

  const setDraft = useCallback((sessionID: string, draft: ComposerDraft) => {
    const existing = draftsRef.current[sessionID]
    if (existing && existing.text === draft.text && existing.files === draft.files) return
    draftsRef.current = { ...draftsRef.current, [sessionID]: draft }
    const input = hasComposerInput(draft)
    setDraftFlags((current) =>
      current[sessionID] === input ? current : { ...current, [sessionID]: input }
    )
  }, [])

  /** The latest text and attachments for a tab, without re-rendering on typing. */
  const draftFor = useCallback((sessionID: string) => draftsRef.current[sessionID], [])

  const draftState = useCallback(
    (sessionID: string | undefined) => {
      if (!sessionID) return undefined
      return draftFlags[sessionID]
    },
    [draftFlags]
  )

  const notifySent = useCallback(
    (sessionID: string, item?: ClaraSessionInboxUser) => {
      if (route?.sessionID !== sessionID) return
      sentSeq.current += 1
      setLastSent({ sessionID, nonce: sentSeq.current, ...(item ? { item } : {}) })
    },
    [route?.sessionID]
  )

  const value = useMemo(
    () => ({
      mode: layout.mode,
      expanded: layout.expanded,
      tabs,
      currentSessionID: route?.sessionID,
      selectedSessionID,
      draftFor,
      stagedFor,
      setStagedAgent,
      setStagedVariant,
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
      handoff,
      lastSent,
      layout,
      toggleCollapse,
      modelRequest,
      notifySent,
      open,
      openAgents,
      openModels,
      route?.sessionID,
      selectTab,
      selectedSessionID,
      setDraft,
      setEditFiles,
      setStagedAgent,
      setStagedVariant,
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

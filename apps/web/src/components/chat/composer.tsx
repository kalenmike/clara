import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useQuery } from '@tanstack/react-query'

import type {
  ClaraProjectLocation,
  ClaraThreadInboxUser,
  ClaraThread,
  ClaraThreadRevert,
  ClaraModelRef,
} from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import { FileInput } from '@clara/ui/components/file-input'
import { Label } from '@clara/ui/components/label'
import { Textarea } from '@clara/ui/components/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { Separator } from '@clara/ui/components/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { ComposerNoticeBar } from '@/components/chat/composer-notice-bar'
import { ImageAttachmentHover } from '@/components/chat/image-attachment-hover'
import { ComposerPaletteDialog } from '@/components/chat/composer-palette-dialog'
import { ComposerRequestList } from '@/components/chat/composer-request-list'
import { ModePill } from '@/components/chat/mode-pill'
import { DraftProjectPicker } from '@/components/chat/draft-project-picker'
import { ModelPicker, type DraftSettings } from '@/components/chat/model-picker'
import { VoiceInputButton } from '@/components/chat/voice-input-button'
import {
  useAgents,
  useCommands,
  useModels,
  useReferences,
  useSkills,
} from '@/features/catalog/use-catalog'
import { primaryAgents } from '@/features/agents/default-agent'
import { composerActions } from '@/features/chat/composer-actions'
import { ComposerActionItem } from '@/components/chat/composer-action-item'
import type { ComposerMenuMode } from '@/features/chat/composer-menu'
import {
  buildPaletteGroups,
  composerToken,
  insertPaletteItem,
  openedToken,
  removeToken,
  replaceTokenQuery,
} from '@/features/chat/composer-palette'
import { promptFileImageSource } from '@/features/chat/attachment-image'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import {
  addPromptFiles,
  clipboardPasteAction,
  clipboardPasteNeedsNativeImage,
  extractClipboardPaste,
} from '@/features/chat/composer-paste'
import { desktopClipboardImage } from '@/lib/desktop-clipboard'
import {
  appendDraftText,
  initialComposerText,
  type ComposerDraft,
} from '@/features/chat/composer-tabs'
import { sameModel, type StagedMode } from '@/features/chat/composer-staging'
import {
  composerCanSend,
  composerSettingsOnly,
  initialFormAnswers,
  resolveComposerSelection,
  type ComposerRequestAnswers,
  type ComposerRequestSelection,
} from '@/features/chat/composer-requests'
import { isLocationRecoveryError } from '@/features/chat/location-recovery'
import { modePillLabel, threadModeOf } from '@/features/chat/thread-mode'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import { threadModelState } from '@/features/models/thread-model'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import {
  useCancelInbox,
  useRunCommand,
  useSaveDraft,
  useSendPrompt,
  useSwitchAgent,
  useSwitchMode,
  useSwitchModel,
  type PromptFile,
} from '@/features/chat/use-chat'
import {
  useRejectForm,
  useReplyForm,
  useThreadForms,
  type FormAnswerValue,
} from '@/features/chat/use-forms'
import { useStartWork } from '@/features/chat/use-start-work'
import { draftTitleFromText } from '@/features/threads/draft-title'
import {
  isLocalDraftID,
  localDraftModeFromStaged,
  updateLocalDraft,
  type LocalDraftPreparation,
} from '@/features/threads/local-drafts'
import {
  useCommitRetract,
  useRetractMessage,
  useUnretractMessage,
} from '@/features/chat/use-retract-message'
import type { ComposerEdit } from '@/features/chat/composer-provider'
import { appendDictation } from '@/features/voice/append-dictation'
import { canSendHeldDictation } from '@/features/voice/hold-to-send'
import { useDictation, type DictationCompletion } from '@/features/voice/use-dictation'
import { useVoiceShortcut } from '@/features/voice/use-voice-shortcut'
import { canAutoSendWakeDictation } from '@/features/voice/wake-auto-send'
import { readWakeSettings } from '@/features/wake/wake-settings'
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'
import { useScrollOverflow } from '@/hooks/use-scroll-overflow'
import { describeConnectionError } from '@clara/sdk'
import { saveDraft } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'
import { cn } from '@clara/ui/lib/utils'
import {
  CaretDownIcon,
  FileTextIcon,
  PaperclipIcon,
  PencilIcon,
  PaperPlaneTiltIcon,
  XIcon,
  ArrowCounterClockwiseIcon,
  SkipForwardIcon,
} from '@phosphor-icons/react'

export function Composer({
  thread,
  threadID,
  directory,
  harnessID,
  busy,
  ready,
  disabled,
  focusSignal,
  modelRequest,
  agentRequest,
  menuMode,
  draft = false,
  planReady,
  initialDraft,
  startText,
  startFiles,
  appendText,
  handoffID,
  edit,
  revert,
  onDraftChange,
  onEditComplete,
  onEditFilesChange,
  onSent,
  onCycleMode,
  stagedAgent,
  stagedMode,
  stagedModel,
  onStageAgent,
  onStageMode,
  onStageModel,
  onSwitchDraftLocation,
  onPrepareLocalDraft,
}: {
  thread: ClaraThread | undefined
  threadID: string
  directory: string | undefined
  /** The harness that owns the thread's catalog and file lookups. */
  harnessID?: string
  busy: boolean
  /** The thread's messages are known, so thread actions are available. */
  ready: boolean
  /** Blocks sending. Unsent text stays editable so it can always be copied. */
  disabled?: boolean
  focusSignal: number
  modelRequest: number
  agentRequest: number
  menuMode: ComposerMenuMode
  draft?: boolean
  planReady: boolean
  /** The tab's unsent text and attachments. */
  initialDraft: ComposerDraft
  /** Text handed over by a forward action; local storage is the fallback. */
  startText?: string
  /** Attachments handed over by a forward action. */
  startFiles?: PromptFile[]
  /** Add the handoff text after the current draft instead of replacing it. */
  appendText?: boolean
  /** Identifies one handoff so a second handoff replaces the editor content. */
  handoffID?: number
  /** The sent message the next send replaces. */
  edit?: ComposerEdit
  /** A staged rollback for this thread, with or without an edit. */
  revert?: ClaraThreadRevert
  onDraftChange: (draft: ComposerDraft) => void
  onEditComplete: () => void
  onEditFilesChange: (files: boolean) => void
  onSent: () => void
  onCycleMode: () => void
  /** An agent chosen in the composer, applied with the next send. */
  stagedAgent?: string
  /** A mode chosen in the composer, applied with the next send. */
  stagedMode?: StagedMode
  /** A model and variant chosen in the composer, applied with the next send. */
  stagedModel?: ClaraModelRef
  onStageAgent: (agent: string | undefined) => void
  onStageMode: (mode: StagedMode | undefined) => void
  onStageModel: (model: ClaraModelRef | undefined) => void
  /** Recreates an unsent draft in another project, device, or harness. */
  onSwitchDraftLocation?: (location: ClaraProjectLocation, selection?: DraftSettings) => void
  /** Creates the hub thread for a local draft at its first real action. */
  onPrepareLocalDraft?: (threadID: string) => Promise<LocalDraftPreparation>
}) {
  const { client } = useClaraConnection()
  const [text, setText] = useState(() =>
    initialComposerText(initialDraft.text, { text: startText, append: appendText })
  )
  const [files, setFiles] = useState<PromptFile[]>(() => startFiles ?? initialDraft.files)
  const [submittingForms, setSubmittingForms] = useState(false)
  const [selection, setSelection] = useState<ComposerRequestSelection>(null)
  const [formAnswers, setFormAnswers] = useState<ComposerRequestAnswers>({})
  const [touchedForms, setTouchedForms] = useState<Record<string, boolean>>({})
  /** Where the open palette's trigger sits in the text; null while closed. */
  const [paletteStart, setPaletteStart] = useState<number | null>(null)
  /** The part of the model modal that takes focus, or null while closed. */
  const [modelModal, setModelModal] = useState<'models' | 'settings' | null>(null)
  // The counters outlive this composer, so only a change after mount is a request.
  const seenModelRequest = useRef(modelRequest)
  const seenAgentRequest = useRef(agentRequest)
  const [confirmReplace, setConfirmReplace] = useState<'steer' | 'queue' | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollOverflow = useScrollOverflow(scrollRef)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textRef = useRef(text)
  const filesRef = useRef(files)
  filesRef.current = files
  const sendRef = useRef(false)
  /** The handoff already in the editor; a mounting composer starts with its own. */
  const appliedHandoff = useRef(handoffID)

  const commandsQuery = useCommands(harnessID)
  const agentsQuery = useAgents(harnessID)
  const skillsQuery = useSkills(directory, harnessID)
  const referencesQuery = useReferences(directory, harnessID)
  const modelsQuery = useModels(harnessID)
  const { isModelHidden } = useModelVisibility(harnessID)
  const isTouchDevice = useIsTouchDevice()
  const sendPrompt = useSendPrompt(threadID)
  const runCommand = useRunCommand(threadID)
  const saveAsDraft = useSaveDraft(threadID)
  const retract = useRetractMessage(threadID)
  const unretract = useUnretractMessage(threadID)
  const commitRetract = useCommitRetract(threadID)
  const replyForm = useReplyForm(threadID)
  const rejectForm = useRejectForm(threadID)
  const cancelInbox = useCancelInbox(threadID)
  const formsQuery = useThreadForms(threadID)
  const startWork = useStartWork(threadID)
  const switchAgent = useSwitchAgent(threadID)
  const switchMode = useSwitchMode(threadID)
  const switchModel = useSwitchModel(threadID)
  const localDraft = isLocalDraftID(threadID)

  const commands = useMemo(() => commandsQuery.data ?? [], [commandsQuery.data])
  const agents = useMemo(() => primaryAgents(agentsQuery.data), [agentsQuery.data])
  const skills = useMemo(() => skillsQuery.data ?? [], [skillsQuery.data])
  const references = useMemo(() => referencesQuery.data ?? [], [referencesQuery.data])
  const forms = useMemo(() => formsQuery.data ?? [], [formsQuery.data])
  const activeSelection = resolveComposerSelection(forms, selection)
  const activeForm =
    activeSelection !== null && activeSelection !== 'none' && activeSelection.kind === 'form'
      ? forms.find((form) => form.id === activeSelection.formID)
      : undefined
  const activeFormTouched = activeForm ? Boolean(touchedForms[activeForm.id]) : false
  const hasText = text.trim().length > 0
  const settingsOnly = composerSettingsOnly({
    thread,
    staged: { mode: stagedMode, agent: stagedAgent, model: stagedModel },
    text,
    fileCount: files.length,
    editing: edit != null,
    formTouched: activeFormTouched,
  })

  // A forward, selection insert, or edit handoff can land while this thread's
  // composer is already mounted, so the initial state alone is not enough.
  useEffect(() => {
    if (handoffID === undefined) return
    if (appliedHandoff.current === handoffID) {
      // Already part of the initial text.
    } else if (appendText) {
      setText((current) => appendDraftText(current, startText ?? ''))
    } else {
      setText(startText ?? '')
      setFiles(startFiles ?? [])
    }
    appliedHandoff.current = handoffID
    setPaletteStart(null)
    requestAnimationFrame(() => textareaRef.current?.focus())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoffID])

  useEffect(() => {
    setFormAnswers((current) => {
      const next: ComposerRequestAnswers = {}
      let changed = false
      for (const form of forms) {
        const existing = current[form.id]
        next[form.id] = existing ?? initialFormAnswers(form.fields)
        if (!existing) changed = true
      }
      for (const id of Object.keys(current)) {
        if (!next[id]) changed = true
      }
      return changed ? next : current
    })
  }, [forms])

  useEffect(() => {
    setTouchedForms((current) => {
      const next: Record<string, boolean> = {}
      let changed = false
      for (const form of forms) {
        if (current[form.id]) next[form.id] = true
      }
      if (Object.keys(next).length !== Object.keys(current).length) changed = true
      return changed ? next : current
    })
  }, [forms])

  const token = useMemo(() => composerToken(text), [text])
  const palette = token && token.start === paletteStart ? token : null
  const paletteOpen = palette !== null

  const mentionQuery = palette?.kind === 'mention' ? palette.query : ''
  const deferredMention = useDeferredValue(mentionQuery)

  const fileQuery = useQuery({
    queryKey: ['file-find', directory, harnessID ?? 'none', deferredMention],
    queryFn: () =>
      client!.file.find({
        location: { directory },
        ...(harnessID ? { harnessID } : {}),
        query: deferredMention,
        type: 'file',
        limit: 8,
      }),
    enabled: Boolean(client && directory && mentionQuery && deferredMention),
    select: (result) => result.data,
    staleTime: 10_000,
  })

  const paletteGroups = useMemo(
    () =>
      palette
        ? buildPaletteGroups({
            token: palette,
            commands,
            files: palette.query ? (fileQuery.data ?? []) : [],
            agents,
            skills,
            references,
          })
        : [],
    [palette, commands, fileQuery.data, agents, skills, references]
  )
  const paletteLoading =
    palette?.kind === 'command'
      ? commandsQuery.isLoading
      : fileQuery.isLoading ||
        agentsQuery.isLoading ||
        skillsQuery.isLoading ||
        referencesQuery.isLoading

  // Hand the caret back as soon as the palette closes, so typing carries on in
  // the editor without dropping a keystroke.
  const paletteWasOpen = useRef(false)
  useEffect(() => {
    if (paletteWasOpen.current && !paletteOpen) {
      const editor = textareaRef.current
      editor?.focus()
      editor?.setSelectionRange(editor.value.length, editor.value.length)
    }
    paletteWasOpen.current = paletteOpen
  }, [paletteOpen])

  useEffect(() => {
    textRef.current = text
    const timer = window.setTimeout(() => saveDraft(threadID, text), 300)
    return () => window.clearTimeout(timer)
  }, [threadID, text])

  useEffect(
    () => () => {
      saveDraft(threadID, textRef.current)
    },
    [threadID]
  )

  useEffect(() => {
    onDraftChange({ text, files })
  }, [files, onDraftChange, text])

  // Spoken words go straight into the draft, so the editor needs no focus.
  const dictation = useDictation({
    onText: (spoken) => {
      setPaletteStart(null)
      const next = appendDictation(textRef.current, spoken)
      textRef.current = next
      setText(next)
    },
    onError: (error) => toast.error('Voice input stopped', { description: error.message }),
    onAbandon: (spoken) => {
      const next = appendDictation(textRef.current, spoken)
      textRef.current = next
      saveDraft(threadID, next)
      onDraftChange({ text: next, files })
    },
    onFinished: (completion) => {
      if (completion.origin === 'wake' && completion.finish === 'silence') {
        return sendWakeDictation(completion.text)
      }
      if (completion.origin === 'manual') return sendHeldDictation(completion)
    },
  })

  useVoiceShortcut({
    enabled: dictation.available,
    editable: textareaRef,
    input: dictation.input,
  })

  useEffect(() => {
    if (modelRequest === seenModelRequest.current) return
    seenModelRequest.current = modelRequest
    setModelModal('models')
  }, [modelRequest])

  useEffect(() => {
    if (agentRequest === seenAgentRequest.current) return
    seenAgentRequest.current = agentRequest
    setModelModal('settings')
  }, [agentRequest])

  useEffect(() => {
    if (stagedAgent && thread?.agent === stagedAgent) onStageAgent(undefined)
  }, [onStageAgent, thread?.agent, stagedAgent])

  useEffect(() => {
    if (!stagedMode) return
    const mode = threadModeOf(thread)
    const matches = stagedMode.optionID
      ? mode.optionID === stagedMode.optionID
      : stagedMode.mode
        ? mode.kind === stagedMode.mode
        : false
    if (matches) onStageMode(undefined)
  }, [onStageMode, stagedMode, thread])

  useEffect(() => {
    if (stagedModel && sameModel(stagedModel, thread?.model)) onStageModel(undefined)
  }, [onStageModel, stagedModel, thread?.model])

  useEffect(() => {
    if (focusSignal === 0) return
    const frame = requestAnimationFrame(() => textareaRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [focusSignal])

  /**
   * The editor grows with its content so the composer's scroll area is the
   * only vertical scroller. A fixed-height flex child would scroll internally
   * while the scroll area around it also overflowed, showing two scrollbars.
   * Measure from zero rather than auto: with flex-grow, auto measures the
   * grown box and would keep the editor tall after the composer shrinks.
   */
  const resizeEditor = useCallback(() => {
    const editor = textareaRef.current
    if (!editor) return
    const scroller = scrollRef.current
    const previousTop = scroller?.scrollTop ?? 0
    const wasAtBottom = scroller
      ? scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 2
      : false
    editor.style.height = '0px'
    editor.style.height = `${editor.scrollHeight}px`
    if (scroller) {
      // Measuring briefly collapses the editor, so keep the reader in place
      // unless they were already following the newest lines.
      scroller.scrollTop = wasAtBottom ? scroller.scrollHeight : previousTop
    }
  }, [])

  useLayoutEffect(() => {
    resizeEditor()
  }, [resizeEditor, text])

  useEffect(() => {
    window.addEventListener('resize', resizeEditor)
    return () => window.removeEventListener('resize', resizeEditor)
  }, [resizeEditor])

  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller || typeof ResizeObserver === 'undefined') return
    let width = scroller.clientWidth
    const observer = new ResizeObserver(() => {
      if (scroller.clientWidth === width) return
      width = scroller.clientWidth
      resizeEditor()
    })
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [resizeEditor])

  const editText = (next: string) => {
    setPaletteStart(openedToken(text, next)?.start ?? null)
    setText(next)
  }

  const searchPalette = (query: string) => {
    if (!palette) return
    const next = replaceTokenQuery(text, palette, query)
    // Whitespace ends the token, which closes the palette and keeps the text.
    if (composerToken(next)?.start !== palette.start) setPaletteStart(null)
    setText(next)
  }

  const closePalette = (next = text) => {
    setPaletteStart(null)
    setText(next)
  }

  const clear = () => {
    setText('')
    textRef.current = ''
    setFiles([])
    saveDraft(threadID, '')
    onDraftChange({ text: '', files: [] })
    onSent()
  }

  /** The model the next send uses: the staged one, or the thread's own. */
  const nextModel = stagedModel ?? thread?.model
  const catalogModel = resolveCatalogModel(modelsQuery.data, nextModel)
  const nextModelHidden = Boolean(
    nextModel &&
    isModelHidden(
      catalogModel?.providerID ?? nextModel.providerID,
      catalogModel?.modelID ?? nextModel.id
    )
  )
  const localModelDefault = localDraft && thread !== undefined && nextModel === undefined
  const modelState = thread
    ? localModelDefault
      ? 'ready'
      : threadModelState(nextModel, nextModelHidden)
    : undefined
  const modelReady = modelState === 'ready'
  const needsModel = modelState === 'missing' || modelState === 'hidden'

  const releaseSend = () => {
    sendRef.current = false
    setSubmittingForms(false)
  }

  /** Apply the staged model and variant before a send. */
  const applyStagedModel = async (): Promise<boolean> => {
    if (!stagedModel || sameModel(stagedModel, thread?.model)) return true
    if (localDraft) {
      updateLocalDraft(threadID, { model: stagedModel })
      return true
    }
    try {
      await switchModel.mutateAsync(stagedModel)
      // The harness may report the model under another ID, so do not wait for a match.
      onStageModel(undefined)
      return true
    } catch (cause) {
      if (isLocationRecoveryError(cause)) return false
      toast.error('Could not switch the model', {
        description: describeConnectionError(cause),
      })
      return false
    }
  }

  /** Apply the staged mode before a send, if it differs from the thread's. */
  const applyStagedMode = async (): Promise<boolean> => {
    if (!stagedMode || (!stagedMode.mode && !stagedMode.optionID)) return true
    const current = thread?.mode
    if (
      current &&
      (stagedMode.optionID
        ? current.optionID === stagedMode.optionID
        : current.kind === stagedMode.mode)
    ) {
      return true
    }
    if (localDraft) {
      updateLocalDraft(threadID, { mode: localDraftModeFromStaged(stagedMode) })
      return true
    }
    try {
      await switchMode.mutateAsync(stagedMode)
      return true
    } catch (cause) {
      if (isLocationRecoveryError(cause)) return false
      toast.error('Could not switch modes', {
        description: describeConnectionError(cause),
      })
      return false
    }
  }

  /** Apply the staged agent before a send, if it differs from the thread's. */
  const applyStagedAgent = async (): Promise<boolean> => {
    if (!stagedAgent || stagedAgent === thread?.agent) return true
    if (localDraft) {
      updateLocalDraft(threadID, { agent: stagedAgent })
      return true
    }
    try {
      await switchAgent.mutateAsync(stagedAgent)
      return true
    } catch (cause) {
      if (isLocationRecoveryError(cause)) return false
      toast.error('Could not switch agents', {
        description: describeConnectionError(cause),
      })
      return false
    }
  }

  const applyStagedSelection = async (): Promise<boolean> =>
    (await applyStagedModel()) && (await applyStagedMode()) && (await applyStagedAgent())

  const submitActiveForm = async (): Promise<boolean> => {
    if (!activeForm) return true
    try {
      await replyForm.mutateAsync({
        formID: activeForm.id,
        answer: formAnswers[activeForm.id] ?? {},
      })
      return true
    } catch (cause) {
      releaseSend()
      if (isLocationRecoveryError(cause)) return false
      toast.error('Could not submit the form response', {
        description: describeConnectionError(cause),
      })
      return false
    }
  }

  const skipActiveForm = async (): Promise<boolean> => {
    if (!activeForm) return true
    try {
      await rejectForm.mutateAsync({ formID: activeForm.id })
      return true
    } catch (cause) {
      releaseSend()
      if (isLocationRecoveryError(cause)) return false
      toast.error('Could not skip the form', {
        description: describeConnectionError(cause),
      })
      return false
    }
  }

  /** The secondary Skip button discards the question without sending a message. */
  const skipQuestion = () => {
    if (
      disabled ||
      sendRef.current ||
      !activeForm ||
      rejectForm.isPending ||
      replyForm.isPending ||
      startWork.pending
    ) {
      return
    }
    rejectForm.mutate(
      { formID: activeForm.id },
      {
        onError: (cause) => {
          if (isLocationRecoveryError(cause)) return
          toast.error('Could not skip the form', {
            description: describeConnectionError(cause),
          })
        },
      }
    )
  }

  /** The send menu's Start work hands the plan to the working agent. */
  const startPlan = async () => {
    if (
      disabled ||
      dictation.active ||
      sendRef.current ||
      !planReady ||
      activeForm ||
      !modelReady
    ) {
      return
    }
    const value = text.trim()
    sendRef.current = true
    if (!(await applyStagedModel())) {
      releaseSend()
      return
    }
    // Starting work always hands the plan to the working agent.
    onStageAgent(undefined)
    onStageMode(undefined)
    const started = await startWork.start(value ? { text: value, files } : undefined)
    releaseSend()
    if (started) clear()
  }

  const sendNow = async (
    delivery: 'steer' | 'queue',
    draft?: { text: string; files: PromptFile[] },
    allowDuringDictation = false
  ): Promise<boolean> => {
    const draftText = draft ? draft.text : text
    const draftFiles = draft ? draft.files : files
    const value = draftText.trim()
    const mode = edit ? 'steer' : delivery
    if (disabled || (!allowDuringDictation && dictation.active) || sendRef.current) return false
    if (
      !composerCanSend({
        text: draftText,
        formTouched: activeFormTouched,
        hasActiveForm: activeForm != null,
      }) ||
      !modelReady
    ) {
      return false
    }

    sendRef.current = true
    setSubmittingForms(true)

    if (!(await applyStagedSelection())) {
      releaseSend()
      return false
    }

    let localAction: LocalDraftPreparation | undefined
    if (localDraft) {
      try {
        if (!onPrepareLocalDraft) throw new Error('Local drafts need a hub connection')
        localAction = await onPrepareLocalDraft(threadID)
      } catch (cause) {
        releaseSend()
        toast.error(
          mode === 'queue' ? 'Could not queue the message' : 'Could not send the message',
          {
            description: describeConnectionError(cause),
          }
        )
        return false
      }
    }
    const targetThreadID = localAction?.threadID ?? threadID

    if (edit) {
      try {
        await retract.mutateAsync({ messageID: edit.messageID, files: edit.files })
      } catch (cause) {
        releaseSend()
        if (isLocationRecoveryError(cause)) return false
        toast.error('Could not retract the message', {
          description: describeConnectionError(cause),
        })
        return false
      }
    }

    const command = value.startsWith('/')
      ? commands.find((item) => item.name === value.slice(1).split(/\s+/)[0])
      : undefined

    if (command) {
      if (edit) {
        releaseSend()
        toast.error('Commands cannot replace a message')
        return false
      }
      if (activeForm) {
        if (activeFormTouched) {
          if (!(await submitActiveForm())) return false
        } else if (!(await skipActiveForm())) {
          return false
        }
      }

      const [, ...rest] = value.slice(1).split(/\s+/)
      try {
        await runCommand.mutateAsync({
          name: command.name,
          text: rest.join(' '),
          files: draftFiles,
          delivery: mode,
          threadID: targetThreadID,
        })
        releaseSend()
        clear()
        localAction?.commit()
        return true
      } catch (cause) {
        await localAction?.abort()
        releaseSend()
        if (isLocationRecoveryError(cause)) return false
        toast.error('Could not run the command', {
          description: describeConnectionError(cause),
        })
        return false
      }
    }

    if (!activeForm) {
      try {
        await sendPrompt.mutateAsync({
          text: value,
          files: draftFiles,
          delivery: mode,
          threadID: targetThreadID,
        })
        releaseSend()
        clear()
        localAction?.commit()
        if (edit) onEditComplete()
        return true
      } catch (cause) {
        await localAction?.abort()
        releaseSend()
        if (isLocationRecoveryError(cause)) return false
        toast.error(
          mode === 'queue' ? 'Could not queue the message' : 'Could not send the message',
          { description: describeConnectionError(cause) }
        )
        return false
      }
    }

    if (!activeFormTouched) {
      if (!(await skipActiveForm())) return false
      try {
        await sendPrompt.mutateAsync({
          text: value,
          files: draftFiles,
          delivery: mode,
          threadID: targetThreadID,
        })
        releaseSend()
        clear()
        localAction?.commit()
        if (edit) onEditComplete()
        return true
      } catch (cause) {
        await localAction?.abort()
        releaseSend()
        if (isLocationRecoveryError(cause)) return false
        toast.error(
          mode === 'queue' ? 'Could not queue the message' : 'Could not send the message',
          { description: describeConnectionError(cause) }
        )
        return false
      }
    }

    if (!value) {
      if (!(await submitActiveForm())) return false
      releaseSend()
      clear()
      return true
    }

    let sent: ClaraThreadInboxUser
    try {
      sent = await sendPrompt.mutateAsync({
        text: value,
        files: draftFiles,
        delivery: mode,
        resume: false,
        threadID: targetThreadID,
      })
    } catch (cause) {
      await localAction?.abort()
      releaseSend()
      if (isLocationRecoveryError(cause)) return false
      toast.error(mode === 'queue' ? 'Could not queue the message' : 'Could not send the message', {
        description: describeConnectionError(cause),
      })
      return false
    }

    try {
      await replyForm.mutateAsync({
        formID: activeForm.id,
        answer: formAnswers[activeForm.id] ?? {},
      })
    } catch (cause) {
      let cancelled = true
      try {
        await cancelInbox.mutateAsync(sent.id)
      } catch {
        cancelled = false
      }
      await localAction?.abort()
      releaseSend()
      if (isLocationRecoveryError(cause)) return false
      toast.error('Could not submit the form response', {
        description: cancelled
          ? describeConnectionError(cause)
          : 'The message may already be queued. Check the thread before sending it again.',
      })
      return false
    }

    releaseSend()
    clear()
    localAction?.commit()
    return true
  }

  /**
   * An empty Send with staged settings applies them without a prompt. It
   * skips `clear`, because nothing was sent and an untouched question keeps
   * waiting.
   */
  const sendSettings = async () => {
    sendRef.current = true
    setSubmittingForms(true)
    if (await applyStagedSelection()) onStageMode(undefined)
    releaseSend()
  }

  const send = async (delivery: 'steer' | 'queue') => {
    const value = text.trim()
    if (disabled || dictation.active || sendRef.current) return
    if (settingsOnly) {
      if (!pending) await sendSettings()
      return
    }
    if (
      !composerCanSend({
        text,
        formTouched: activeFormTouched,
        hasActiveForm: activeForm != null,
      }) ||
      !modelReady
    ) {
      return
    }
    if (!edit) {
      await sendNow(delivery)
      return
    }
    if (activeForm) {
      toast.error('Finish the waiting question before replacing a message')
      return
    }
    if (value.startsWith('/')) {
      toast.error('Commands cannot replace a message')
      return
    }
    if (edit.laterCount > 0) {
      setConfirmReplace(delivery)
      return
    }
    await sendNow(delivery)
  }

  const submit = () => {
    void send('steer')
  }
  const queueMessage = () => {
    void send('queue')
  }

  const saveDraftMessage = async () => {
    const value = text.trim()
    if (!value || disabled || dictation.active || pending) return
    if (!(await applyStagedSelection())) return

    let localAction: LocalDraftPreparation | undefined
    if (localDraft) {
      try {
        if (!onPrepareLocalDraft) throw new Error('Local drafts need a hub connection')
        localAction = await onPrepareLocalDraft(threadID)
      } catch (cause) {
        toast.error('Could not save the draft', {
          description: describeConnectionError(cause),
        })
        return
      }
    }

    saveAsDraft.mutate(
      {
        text: value,
        files,
        title: thread?.title?.trim() ? undefined : draftTitleFromText(value),
        threadID: localAction?.threadID,
      },
      {
        onSuccess: ({ titleUpdated }) => {
          if (!titleUpdated) {
            toast.warning('Draft saved, but the title could not be updated')
          }
          clear()
          localAction?.commit()
        },
        onError: (cause) => {
          void localAction?.abort()
          if (isLocationRecoveryError(cause)) return
          toast.error('Could not save the draft', {
            description: describeConnectionError(cause),
          })
        },
      }
    )
  }

  const updateFormAnswers = (formID: string, answers: Record<string, FormAnswerValue>) => {
    setFormAnswers((current) => ({ ...current, [formID]: answers }))
    setTouchedForms((current) => (current[formID] ? current : { ...current, [formID]: true }))
  }

  const archived = thread ? isArchivedThread(thread) : false
  const snoozed = thread ? isSnoozedThread(thread) : false
  const allowHarnessChange = draft && !archived && !snoozed && !busy && ready
  const actions = edit
    ? []
    : composerActions({
        ready,
        hasThread: thread != null,
        busy,
        hasText,
        canSaveDraft: menuMode === 'draft',
        planReady,
        formWaiting: forms.length > 0,
      })

  /** Leave edit mode, restoring a staged rollback when it belongs to the edit. */
  const cancelEdit = async () => {
    if (revert && edit && revert.messageID === edit.messageID) {
      try {
        await unretract.mutateAsync()
      } catch (cause) {
        toast.error('Could not restore the conversation', {
          description: describeConnectionError(cause),
        })
        return
      }
    }
    onEditComplete()
  }

  const undoRollback = async () => {
    try {
      await unretract.mutateAsync()
      onEditComplete()
      toast.success('Conversation restored')
    } catch (cause) {
      toast.error('Could not restore the conversation', {
        description: describeConnectionError(cause),
      })
    }
  }

  const discardRollback = async () => {
    try {
      await commitRetract.mutateAsync()
      onEditComplete()
      toast.success('Messages discarded')
    } catch (cause) {
      toast.error('Could not discard the messages', {
        description: describeConnectionError(cause),
      })
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Tab') {
      event.preventDefault()
      onCycleMode()
      return
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      // Touch keyboards have no Shift key, so Enter must insert a newline
      // there. The Send button submits on touch devices.
      if (isTouchDevice) return
      event.preventDefault()
      if (hasText || settingsOnly) submit()
    }
  }

  const addFiles = async (fileList: FileList | File[]) => {
    await addPromptFiles(
      Array.from(fileList),
      readAsDataUrl,
      (next) => setFiles((current) => [...current, ...next]),
      (notice) => toast.error(notice.title, { description: notice.description })
    )
  }

  const pending =
    sendPrompt.isPending ||
    runCommand.isPending ||
    saveAsDraft.isPending ||
    replyForm.isPending ||
    rejectForm.isPending ||
    startWork.pending ||
    switchAgent.isPending ||
    switchModel.isPending ||
    submittingForms
  const sendPending =
    sendPrompt.isPending ||
    runCommand.isPending ||
    saveAsDraft.isPending ||
    replyForm.isPending ||
    switchAgent.isPending ||
    switchModel.isPending ||
    submittingForms
  const canSend =
    !pending &&
    !disabled &&
    !dictation.active &&
    (settingsOnly ||
      (modelReady &&
        composerCanSend({
          text,
          formTouched: activeFormTouched,
          hasActiveForm: activeForm != null,
        })))
  const readOnly = thread?.readOnly === true
  const sendHint = disabled
    ? readOnly
      ? 'This sub-agent is read-only. Reply in its parent thread.'
      : 'This thread is unavailable. Your text is kept.'
    : dictation.active
      ? 'Finish voice input before sending'
      : settingsOnly
        ? `Switch to ${[
            stagedModel && (catalogModel?.name ?? stagedModel.id),
            stagedMode && modePillLabel(threadModeOf(thread), stagedMode),
            stagedAgent,
          ]
            .filter(Boolean)
            .join(' and ')}`
        : needsModel
          ? 'Choose a model before sending'
          : edit
            ? edit.files
              ? 'Replace the message and restore files'
              : 'Replace the message and resend'
            : activeForm
              ? hasText
                ? 'Send the message and form answers'
                : activeFormTouched
                  ? 'Send the form answers'
                  : 'Answer the form or add a message'
              : busy
                ? 'Send and steer the active run'
                : 'Send and start a run'

  async function sendHeldDictation(completion: DictationCompletion): Promise<void> {
    const draft = { text: textRef.current, files: filesRef.current }
    if (
      !canSendHeldDictation({
        completion,
        draft: {
          text: draft.text,
          editing: edit != null,
          hasActiveForm: activeForm != null,
        },
      }) ||
      disabled ||
      pending ||
      settingsOnly ||
      sendRef.current ||
      !modelReady
    ) {
      return
    }
    // Keep the dictation session finishing until the normal send path settles,
    // so the button cannot start a second recording while this one is sending.
    await sendNow('steer', draft, true)
  }

  async function sendWakeDictation(spoken: string): Promise<void> {
    const wake = readWakeSettings()
    const draft = { text: textRef.current, files: filesRef.current }
    if (
      !canAutoSendWakeDictation({
        completion: { text: spoken, origin: 'wake', finish: 'silence' },
        autoSend: wake.enabled && wake.autoSend,
        draft: {
          text: draft.text,
          fileCount: draft.files.length,
          editing: edit != null,
          hasActiveForm: activeForm != null,
        },
      })
    ) {
      return
    }
    if (disabled || pending || !modelReady) return
    // The dictation controller keeps this session in `finishing` until the
    // send settles, so wake listening cannot start a second request.
    await sendNow('steer', draft, true)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {edit ? (
        <ComposerNoticeBar
          icon={<PencilIcon className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />}
        >
          <span className="min-w-0 flex-1">
            Editing this message. Sending replaces it and removes everything after it.
          </span>
          <Label variant="caption" className="gap-1.5 leading-4 font-normal">
            <Checkbox
              checked={edit.files}
              onCheckedChange={(value) => onEditFilesChange(value === true)}
            />
            Restore files
          </Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            onClick={() => void cancelEdit()}
            disabled={retract.isPending || unretract.isPending}
          >
            Cancel
          </Button>
        </ComposerNoticeBar>
      ) : revert ? (
        <ComposerNoticeBar
          icon={
            <ArrowCounterClockwiseIcon className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          }
        >
          <span className="min-w-0 flex-1">
            Messages after this point are rolled back. Sending replaces them.
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            onClick={() => void undoRollback()}
            disabled={unretract.isPending || commitRetract.isPending}
          >
            Undo
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-destructive hover:text-destructive"
            onClick={() => setConfirmDiscard(true)}
            disabled={unretract.isPending || commitRetract.isPending}
          >
            Discard messages
          </Button>
        </ComposerNoticeBar>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          className={cn(
            'clara-composer-scroll flex min-h-0 flex-1 flex-col overflow-x-hidden overscroll-contain',
            scrollOverflow ? 'overflow-y-auto' : 'overflow-y-hidden'
          )}
        >
          <ComposerRequestList
            forms={forms}
            selection={activeSelection}
            answers={formAnswers}
            touchedForms={touchedForms}
            pending={Boolean(disabled) || pending}
            onSelectionChange={setSelection}
            onAnswersChange={updateFormAnswers}
          />

          {files.length > 0 && (
            <div className="flex shrink-0 flex-wrap gap-1.5 border-b px-3 py-2 max-md:gap-2">
              {files.map((file, index) => {
                const name = file.name ?? 'file'
                const image = promptFileImageSource(file)
                return (
                  <ImageAttachmentHover key={`${file.name}-${index}`} source={image} name={name}>
                    <Badge
                      variant="secondary"
                      size="micro"
                      title={image ? undefined : name}
                      className="max-w-full gap-1 max-md:h-9 max-md:overflow-visible"
                    >
                      <FileTextIcon className="size-3 shrink-0" />
                      <span className="min-w-0 truncate">{name}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                        className="relative ml-1 size-3 shrink-0 rounded-full p-0 hover:bg-none! hover:bg-background/50 max-md:size-7 max-md:after:absolute max-md:after:-inset-2 max-md:after:content-['']"
                      >
                        <XIcon className="size-3 max-md:size-4" />
                      </Button>
                    </Badge>
                  </ImageAttachmentHover>
                )
              })}
            </div>
          )}

          <Textarea
            ref={textareaRef}
            value={text}
            onChange={(event) => editText(event.target.value)}
            onKeyDown={onKeyDown}
            onPaste={(event) => {
              const paste = extractClipboardPaste(event.clipboardData)
              const action = clipboardPasteAction(paste)
              if (!action.attachFiles) {
                if (!clipboardPasteNeedsNativeImage(paste)) return
                void desktopClipboardImage().then((file) => {
                  if (file) void addFiles([file])
                })
                return
              }
              if (action.consumeEvent) event.preventDefault()
              void addFiles(paste.files)
            }}
            placeholder={
              readOnly
                ? 'This sub-agent is read-only. Reply in its parent thread.'
                : draft
                  ? 'Write your first message…  / commands   @ files'
                  : 'Write your reply…  / commands   @ files'
            }
            className="block [field-sizing:fixed] min-h-24 w-full shrink-0 grow basis-auto resize-none overflow-y-hidden rounded-none border-0 bg-transparent px-3 py-3 outline-none placeholder:text-muted-foreground transition-none focus-visible:border-transparent focus-visible:ring-0 md:min-h-[5.25rem] dark:bg-transparent"
          />
        </div>
      </div>

      <div className="flex h-[var(--bottom-bar-height)] shrink-0 items-center gap-0.5 border-t px-2 md:gap-1">
        <FileInput
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            if (event.target.files) void addFiles(event.target.files)
            event.target.value = ''
          }}
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-10 md:size-8"
              onClick={() => fileInputRef.current?.click()}
            >
              <PaperclipIcon className="size-4 md:size-3.5" />
              <span className="sr-only">Attach file</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Attach file</TooltipContent>
        </Tooltip>

        <div className="ml-auto flex min-w-0 items-center gap-1 md:gap-1.5">
          <div
            role="group"
            aria-label="Thread controls"
            className="flex h-10 min-w-0 items-center rounded-control border bg-muted/30 md:h-8"
          >
            {allowHarnessChange && thread && onSwitchDraftLocation && (
              <>
                <DraftProjectPicker thread={thread} onSwitch={onSwitchDraftLocation} />
                <Separator orientation="vertical" />
              </>
            )}
            <ModelPicker
              thread={thread}
              harnessID={harnessID}
              ready={ready}
              allowHarnessChange={allowHarnessChange}
              onSwitchDraftLocation={onSwitchDraftLocation}
              stagedModel={stagedModel}
              stagedMode={stagedMode}
              stagedAgent={stagedAgent}
              onStageModel={onStageModel}
              onStageMode={onStageMode}
              onStageAgent={onStageAgent}
              open={modelModal !== null}
              focusSettings={modelModal === 'settings'}
              onOpenChange={(open) => setModelModal(open ? 'models' : null)}
            />
            <Separator orientation="vertical" />
            <ModePill
              thread={thread}
              stagedMode={stagedMode}
              compact={activeForm != null}
              onCycleMode={onCycleMode}
            />
          </div>

          {activeForm && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-10 w-10 justify-center gap-0 px-0 md:h-8 md:w-auto md:gap-1 md:px-2.5"
                  onClick={skipQuestion}
                  disabled={pending}
                >
                  {rejectForm.isPending ? (
                    <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent md:size-3.5" />
                  ) : (
                    <SkipForwardIcon className="size-4 md:size-3.5" />
                  )}
                  <span className="max-md:sr-only">Skip</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Skip this question</TooltipContent>
            </Tooltip>
          )}

          {dictation.available && (
            <VoiceInputButton phase={dictation.phase} onInput={dictation.input} />
          )}

          <div className="flex shrink-0 items-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  className={cn(
                    'h-10 w-10 justify-center gap-0 px-0 md:h-8 md:w-auto md:gap-1 md:px-2.5',
                    // `rounded-control` is a custom radius, so tailwind-merge does
                    // not collapse it with `rounded-r-none`; the important flag
                    // keeps only the inner corner square on the split control.
                    actions.length > 0 && 'rounded-r-none!'
                  )}
                  onClick={submit}
                  disabled={!canSend}
                >
                  {sendPending ? (
                    <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent md:size-3.5" />
                  ) : (
                    <PaperPlaneTiltIcon className="size-4 md:size-3.5" />
                  )}
                  <span className="max-md:sr-only">Send</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{sendHint}</TooltipContent>
            </Tooltip>

            {actions.length > 0 && (
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        className="size-10 rounded-l-none! border-l border-primary-foreground/25 md:h-8 md:w-7"
                        disabled={pending || dictation.active}
                      >
                        <CaretDownIcon className="size-5 md:size-3.5" />
                        <span className="sr-only">Message options</span>
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>More send options</TooltipContent>
                </Tooltip>
                <DropdownMenuContent side="top" align="end" className="w-56">
                  {actions.map((action) => (
                    <ComposerActionItem
                      key={action}
                      action={action}
                      hasText={hasText}
                      modelReady={modelReady}
                      starting={startWork.pending}
                      onStartPlan={() => void startPlan()}
                      onSaveDraft={saveDraftMessage}
                      onQueue={queueMessage}
                    />
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </div>

      {palette && (
        <ComposerPaletteDialog
          token={palette}
          groups={paletteGroups}
          loading={paletteLoading}
          onQueryChange={searchPalette}
          onSelect={(item) => closePalette(insertPaletteItem(text, palette, item))}
          onRemove={() => closePalette(removeToken(text, palette))}
          onClose={() => closePalette()}
        />
      )}

      <Dialog
        open={confirmReplace !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmReplace(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Replace this message?</DialogTitle>
            <DialogDescription>
              Sending removes this message and the {edit?.laterCount ?? 0} message
              {(edit?.laterCount ?? 0) === 1 ? '' : 's'} after it from the conversation. This cannot
              be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmReplace(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                const delivery = confirmReplace
                setConfirmReplace(null)
                if (delivery) void sendNow(delivery)
              }}
            >
              Replace and send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard these messages?</DialogTitle>
            <DialogDescription>
              The removed messages stay gone and cannot be recovered. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDiscard(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmDiscard(false)
                void discardRollback()
              }}
            >
              Discard messages
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

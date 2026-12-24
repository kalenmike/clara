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
} from '@clara/api-contract'
import { toast } from 'sonner'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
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
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { Separator } from '@clara/ui/components/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { AgentPicker } from '@/components/chat/agent-picker'
import { ComposerRequestList } from '@/components/chat/composer-request-list'
import { ModePill } from '@/components/chat/mode-pill'
import type { HarnessModelSelection } from '@/components/chat/harness-model-dialog'
import { ModelPicker } from '@/components/chat/model-picker'
import {
  useAgents,
  useCommands,
  useModels,
  useReferences,
  useSkills,
} from '@/features/catalog/use-catalog'
import { primaryAgents } from '@/features/agents/default-agent'
import { composerActions, type ComposerAction } from '@/features/chat/composer-actions'
import type { ComposerMenuMode } from '@/features/chat/composer-menu'
import { useNotificationSettings } from '@/features/notifications/use-notification-settings'
import { playDoneSound } from '@/features/notifications/sounds'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { useDoneThread } from '@/features/threads/use-thread-archive'
import { useReopenThread } from '@/features/threads/use-threads'
import { appendDraftText, type ComposerDraft } from '@/features/chat/composer-tabs'
import {
  selectedVariant,
  stageAgent,
  stageVariant,
  stagedVariantMatchesModel,
  type StagedMode,
  type StagedVariant,
} from '@/features/chat/composer-staging'
import {
  composerCanSend,
  composerModeOnly,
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
  useCommitRetract,
  useRetractMessage,
  useUnretractMessage,
} from '@/features/chat/use-retract-message'
import type { ComposerEdit } from '@/features/chat/composer-provider'
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'
import { useScrollOverflow } from '@/hooks/use-scroll-overflow'
import { describeConnectionError } from '@clara/sdk'
import { saveDraft } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'
import { cn } from '@clara/ui/lib/utils'
import {
  BookOpenIcon,
  RobotIcon,
  CheckIcon,
  CaretDownIcon,
  FileTextIcon,
  PaperclipIcon,
  PencilIcon,
  FloppyDiskIcon,
  PaperPlaneTiltIcon,
  SparkleIcon,
  TrashIcon,
  XIcon,
  ArchiveIcon,
  QueueIcon,
  PlayIcon,
  ArrowCounterClockwiseIcon,
  SkipForwardIcon,
  LineSegmentIcon,
} from '@phosphor-icons/react'

type MenuItem = {
  id: string
  label: string
  description?: string
  kind: 'command' | 'file' | 'agent' | 'skill' | 'reference'
}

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
  onDone,
  onCycleMode,
  stagedAgent,
  stagedMode,
  stagedVariant,
  onStageAgent,
  onStageMode,
  onStageVariant,
  onSwitchDraftLocation,
}: {
  thread: ClaraThread | undefined
  threadID: string
  directory: string | undefined
  /** The harness that owns the thread's catalog and file lookups. */
  harnessID?: string
  busy: boolean
  /** The thread's messages are known, so thread actions are available. */
  ready: boolean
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
  /** Archives or deletes the thread and closes its tab. */
  onDone: (threadID: string) => void
  onCycleMode: () => void
  /** An agent chosen in the composer, applied with the next send. */
  stagedAgent?: string
  /** A mode chosen in the composer, applied with the next send. */
  stagedMode?: StagedMode
  /** A model variant chosen in the composer, applied with the next send. */
  stagedVariant?: StagedVariant
  onStageAgent: (agent: string | undefined) => void
  onStageMode: (mode: StagedMode | undefined) => void
  onStageVariant: (variant: StagedVariant | undefined) => void
  /** Recreates an unsent draft on another harness in the same directory. */
  onSwitchDraftLocation?: (location: ClaraProjectLocation, selection: HarnessModelSelection) => void
}) {
  const { client } = useClaraConnection()
  const [text, setText] = useState(() => startText ?? initialDraft.text)
  const [files, setFiles] = useState<PromptFile[]>(() => startFiles ?? initialDraft.files)
  const [submittingForms, setSubmittingForms] = useState(false)
  const [selection, setSelection] = useState<ComposerRequestSelection>(null)
  const [formAnswers, setFormAnswers] = useState<ComposerRequestAnswers>({})
  const [touchedForms, setTouchedForms] = useState<Record<string, boolean>>({})
  const [activeIndex, setActiveIndex] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const [modelOpen, setModelOpen] = useState(false)
  const [agentOpen, setAgentOpen] = useState(false)
  const [confirmReplace, setConfirmReplace] = useState<'steer' | 'queue' | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollOverflow = useScrollOverflow(scrollRef)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textRef = useRef(text)
  const sendRef = useRef(false)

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
  const done = useDoneThread()
  const reopenThread = useReopenThread()
  const { settings } = useNotificationSettings()
  const replyForm = useReplyForm(threadID)
  const rejectForm = useRejectForm(threadID)
  const cancelInbox = useCancelInbox(threadID)
  const formsQuery = useThreadForms(threadID)
  const startWork = useStartWork(threadID)
  const switchAgent = useSwitchAgent(threadID)
  const switchMode = useSwitchMode(threadID)
  const switchModel = useSwitchModel(threadID)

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
  const modeOnly = composerModeOnly({
    thread,
    stagedMode,
    text,
    fileCount: files.length,
    editing: edit != null,
    formTouched: activeFormTouched,
  })

  // A forward, selection insert, or edit handoff can land while this thread's
  // composer is already mounted, so the initial state alone is not enough.
  useEffect(() => {
    if (handoffID === undefined) return
    if (appendText) {
      setText((current) => appendDraftText(current, startText ?? ''))
    } else {
      setText(startText ?? '')
      setFiles(startFiles ?? [])
    }
    setDismissed(false)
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

  const token = useMemo(() => {
    const match = /(^|\s)([/@])([^\s/@]*)$/.exec(text)
    if (!match) return null
    return {
      kind: match[2] === '/' ? ('command' as const) : ('mention' as const),
      query: match[3],
      start: (match.index ?? 0) + match[1].length,
    }
  }, [text])

  const mentionQuery = token?.kind === 'mention' ? token.query : ''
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
    enabled: Boolean(
      client && directory && token?.kind === 'mention' && deferredMention.length > 0
    ),
    select: (result) => result.data,
    staleTime: 10_000,
  })

  const items = useMemo<MenuItem[]>(() => {
    if (!token || dismissed) return []
    const query = token.query.toLowerCase()

    if (token.kind === 'command') {
      return commands
        .filter(
          (command) =>
            command.name.toLowerCase().includes(query) ||
            command.description?.toLowerCase().includes(query)
        )
        .map((command) => ({
          id: `command:${command.name}`,
          label: `/${command.name}`,
          description: command.description,
          kind: 'command',
        }))
    }

    const next: MenuItem[] = []
    for (const file of fileQuery.data ?? []) {
      next.push({ id: `file:${file.path}`, label: `@${file.path}`, kind: 'file' })
    }
    for (const agent of agents) {
      if (
        query &&
        !agent.id.toLowerCase().includes(query) &&
        !agent.name.toLowerCase().includes(query)
      ) {
        continue
      }
      next.push({
        id: `agent:${agent.id}`,
        label: `@${agent.id}`,
        description: agent.description,
        kind: 'agent',
      })
    }
    for (const skill of skills) {
      if (query && !skill.name.toLowerCase().includes(query)) continue
      next.push({
        id: `skill:${skill.id}`,
        label: `@${skill.name}`,
        description: skill.description ?? 'skill',
        kind: 'skill',
      })
    }
    for (const reference of references) {
      if (query && !reference.name.toLowerCase().includes(query)) continue
      next.push({
        id: `reference:${reference.path}`,
        label: `@${reference.name}`,
        description: reference.path,
        kind: 'reference',
      })
    }
    return next.slice(0, 12)
  }, [token, dismissed, commands, fileQuery.data, agents, skills, references])

  useEffect(() => {
    setActiveIndex(0)
  }, [items.length])

  useEffect(() => {
    setDismissed(false)
  }, [token?.query, token?.kind])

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

  useEffect(() => {
    if (modelRequest > 0) setModelOpen(true)
  }, [modelRequest])

  useEffect(() => {
    if (agentRequest > 0) setAgentOpen(true)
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
    if (!stagedVariant) return
    if (!stagedVariantMatchesModel(stagedVariant, thread?.model)) {
      onStageVariant(undefined)
      return
    }
    if ((thread?.model?.variant ?? 'default') === stagedVariant.variant) {
      onStageVariant(undefined)
    }
  }, [onStageVariant, thread?.model, stagedVariant])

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

  const selectItem = (item: MenuItem) => {
    if (!token) return
    setText(text.slice(0, token.start) + `${item.label} `)
    setDismissed(true)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  const clear = () => {
    setText('')
    textRef.current = ''
    setFiles([])
    saveDraft(threadID, '')
    onDraftChange({ text: '', files: [] })
    onSent()
  }

  const catalogModel = resolveCatalogModel(modelsQuery.data, thread?.model)
  const storedModelHidden = Boolean(
    thread?.model &&
    isModelHidden(
      catalogModel?.providerID ?? thread.model.providerID,
      catalogModel?.modelID ?? thread.model.id
    )
  )
  const modelState = thread ? threadModelState(thread.model, storedModelHidden) : undefined
  const modelReady = modelState === 'ready'
  const needsModel = modelState === 'missing' || modelState === 'hidden'

  const releaseSend = () => {
    sendRef.current = false
    setSubmittingForms(false)
  }

  /** Apply the staged variant before a send, if it still belongs to this model. */
  const applyStagedVariant = async (): Promise<boolean> => {
    if (!stagedVariant || !stagedVariantMatchesModel(stagedVariant, thread?.model)) return true
    if ((thread?.model?.variant ?? 'default') === stagedVariant.variant) return true
    try {
      await switchModel.mutateAsync({
        id: stagedVariant.modelID,
        providerID: stagedVariant.providerID,
        variant: stagedVariant.variant === 'default' ? undefined : stagedVariant.variant,
      })
      return true
    } catch (cause) {
      if (isLocationRecoveryError(cause)) return false
      toast.error('Could not switch the model variant', {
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
    (await applyStagedVariant()) && (await applyStagedMode()) && (await applyStagedAgent())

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
    if (disabled || sendRef.current || !planReady || activeForm || !modelReady) return
    const value = text.trim()
    sendRef.current = true
    if (!(await applyStagedVariant())) {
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

  const sendNow = async (delivery: 'steer' | 'queue') => {
    const value = text.trim()
    const mode = edit ? 'steer' : delivery
    if (disabled || sendRef.current) return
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

    sendRef.current = true
    setSubmittingForms(true)

    if (!(await applyStagedSelection())) {
      releaseSend()
      return
    }

    if (edit) {
      try {
        await retract.mutateAsync({ messageID: edit.messageID, files: edit.files })
      } catch (cause) {
        releaseSend()
        if (isLocationRecoveryError(cause)) return
        toast.error('Could not retract the message', {
          description: describeConnectionError(cause),
        })
        return
      }
    }

    const command = value.startsWith('/')
      ? commands.find((item) => item.name === value.slice(1).split(/\s+/)[0])
      : undefined

    if (command) {
      if (edit) {
        releaseSend()
        toast.error('Commands cannot replace a message')
        return
      }
      if (activeForm) {
        if (activeFormTouched) {
          if (!(await submitActiveForm())) return
        } else if (!(await skipActiveForm())) {
          return
        }
      }

      const [, ...rest] = value.slice(1).split(/\s+/)
      runCommand.mutate(
        { name: command.name, text: rest.join(' '), files, delivery: mode },
        {
          onSuccess: () => {
            releaseSend()
            clear()
          },
          onError: (cause) => {
            releaseSend()
            if (isLocationRecoveryError(cause)) return
            toast.error('Could not run the command', {
              description: describeConnectionError(cause),
            })
          },
        }
      )
      return
    }

    if (!activeForm) {
      sendPrompt.mutate(
        { text: value, files, delivery: mode },
        {
          onSuccess: () => {
            releaseSend()
            clear()
            if (edit) onEditComplete()
          },
          onError: (cause) => {
            releaseSend()
            if (isLocationRecoveryError(cause)) return
            toast.error(
              mode === 'queue' ? 'Could not queue the message' : 'Could not send the message',
              { description: describeConnectionError(cause) }
            )
          },
        }
      )
      return
    }

    if (!activeFormTouched) {
      if (!(await skipActiveForm())) return
      sendPrompt.mutate(
        { text: value, files, delivery: mode },
        {
          onSuccess: () => {
            releaseSend()
            clear()
            if (edit) onEditComplete()
          },
          onError: (cause) => {
            releaseSend()
            if (isLocationRecoveryError(cause)) return
            toast.error(
              mode === 'queue' ? 'Could not queue the message' : 'Could not send the message',
              { description: describeConnectionError(cause) }
            )
          },
        }
      )
      return
    }

    if (!value) {
      if (!(await submitActiveForm())) return
      releaseSend()
      clear()
      return
    }

    let sent: ClaraThreadInboxUser
    try {
      sent = await sendPrompt.mutateAsync({ text: value, files, delivery: mode, resume: false })
    } catch (cause) {
      releaseSend()
      if (isLocationRecoveryError(cause)) return
      toast.error(mode === 'queue' ? 'Could not queue the message' : 'Could not send the message', {
        description: describeConnectionError(cause),
      })
      return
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
      releaseSend()
      if (isLocationRecoveryError(cause)) return
      toast.error('Could not submit the form response', {
        description: cancelled
          ? describeConnectionError(cause)
          : 'The message may already be queued. Check the thread before sending it again.',
      })
      return
    }

    releaseSend()
    clear()
  }

  /**
   * An empty Send with a staged mode switches the thread without a prompt. It
   * skips `clear`, because nothing was sent: the inbox monitor must not advance
   * and an untouched question keeps waiting.
   */
  const sendMode = async () => {
    sendRef.current = true
    setSubmittingForms(true)
    if (await applyStagedSelection()) onStageMode(undefined)
    releaseSend()
  }

  const send = async (delivery: 'steer' | 'queue') => {
    const value = text.trim()
    if (disabled || sendRef.current) return
    if (modeOnly) {
      if (!pending) await sendMode()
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
    if (!value || disabled || pending) return
    if (!(await applyStagedSelection())) return

    saveAsDraft.mutate(
      {
        text: value,
        files,
        title: thread?.title?.trim() ? undefined : draftTitleFromText(value),
      },
      {
        onSuccess: ({ titleUpdated }) => {
          if (!titleUpdated) {
            toast.warning('Draft saved, but the title could not be updated')
          }
          clear()
        },
        onError: (cause) => {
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
        empty: draft,
        archived,
        snoozed,
        hasText,
        canSaveDraft: menuMode === 'draft',
        planReady,
        formWaiting: forms.length > 0,
      })

  const finishThread = () => {
    if (!thread || done.isPending) return
    if (settings.uiSounds) playDoneSound(settings.volume)
    done.mutate(
      { thread, empty: false },
      {
        onSuccess: () => {
          toast.success(`Thread complete`, {
            description: 'Nice work. On to the next one.',
          })
          saveDraft(thread.id, '')
          onDraftChange({ text: '', files: [] })
          onDone(thread.id)
        },
        onError: () => toast.error(`Could not mark the thread done`),
      }
    )
  }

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

  const deleteEmptyDraft = () => {
    if (!thread || done.isPending) return
    done.mutate(
      { thread, empty: true },
      {
        onSuccess: () => {
          saveDraft(thread.id, '')
          onDraftChange({ text: '', files: [] })
          toast.success('Empty draft deleted')
          onDone(thread.id)
        },
        onError: () => toast.error('Could not delete the empty draft'),
      }
    )
  }

  const reopen = () => {
    if (!thread) return
    reopenThread.mutate(
      { thread },
      {
        onSuccess: () => toast.success(`Thread reopened`),
        onError: () => toast.error(`Could not reopen the thread`),
      }
    )
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (items.length > 0 && !dismissed) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActiveIndex((index) => (index + 1) % items.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActiveIndex((index) => (index - 1 + items.length) % items.length)
        return
      }
      if (event.key === 'Enter' && !event.shiftKey && !isTouchDevice) {
        event.preventDefault()
        const item = items[activeIndex]
        if (item) selectItem(item)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setDismissed(true)
        return
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        const item = items[activeIndex]
        if (item) selectItem(item)
        return
      }
    }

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
      if (hasText || modeOnly) submit()
    }
  }

  const addFiles = async (fileList: FileList | File[]) => {
    const next: PromptFile[] = []
    for (const file of Array.from(fileList)) {
      const uri = await readAsDataUrl(file)
      next.push({ uri, name: file.name })
    }
    setFiles((current) => [...current, ...next])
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
    done.isPending ||
    reopenThread.isPending ||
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
    (modeOnly ||
      (modelReady &&
        composerCanSend({
          text,
          formTouched: activeFormTouched,
          hasActiveForm: activeForm != null,
        })))
  const sendHint = modeOnly
    ? `Switch to ${modePillLabel(threadModeOf(thread), stagedMode)}`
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {edit ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b bg-amber-500/10 px-3 py-2 text-xs max-md:px-2">
          <PencilIcon className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 flex-1">
            Editing this message. Sending replaces it and removes everything after it.
          </span>
          <label className="flex items-center gap-1.5">
            <Checkbox
              checked={edit.files}
              onCheckedChange={(value) => onEditFilesChange(value === true)}
            />
            Restore files
          </label>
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
        </div>
      ) : revert ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b bg-amber-500/10 px-3 py-2 text-xs max-md:px-2">
          <ArrowCounterClockwiseIcon className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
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
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col">
        {items.length > 0 && !dismissed && (
          <div className="absolute inset-x-2 bottom-2 z-20 max-h-56 overflow-y-auto rounded-xl border bg-popover shadow-xl">
            <div className="sticky top-0 border-b bg-popover px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {token?.kind === 'command' ? 'Commands' : 'Mentions'}
            </div>
            <div className="p-1">
              {items.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseDown={(event) => {
                    event.preventDefault()
                    selectItem(item)
                  }}
                  onMouseEnter={() => setActiveIndex(index)}
                  className={cn(
                    'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left',
                    index === activeIndex && 'bg-accent'
                  )}
                >
                  <MenuIcon kind={item.kind} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-xs">{item.label}</span>
                    {item.description && (
                      <span className="block truncate text-[10px] text-muted-foreground">
                        {item.description}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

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
              {files.map((file, index) => (
                <Badge
                  key={`${file.name}-${index}`}
                  variant="secondary"
                  title={file.name}
                  className="max-w-full gap-1 text-[10px] max-md:h-9 max-md:overflow-visible"
                >
                  <FileTextIcon className="size-3 shrink-0" />
                  <span className="min-w-0 truncate">{file.name ?? 'file'}</span>
                  <button
                    type="button"
                    onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                    className="relative ml-1 shrink-0 rounded-full hover:bg-background/50 max-md:size-7 max-md:after:absolute max-md:after:-inset-2 max-md:after:content-['']"
                  >
                    <XIcon className="size-3 max-md:size-4" />
                  </button>
                </Badge>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            onPaste={(event) => {
              const pasted = Array.from(event.clipboardData.files)
              if (pasted.length > 0) {
                event.preventDefault()
                void addFiles(pasted)
              }
            }}
            placeholder={
              draft
                ? 'Write your first message…  / commands   @ files'
                : 'Write your reply…  / commands   @ files'
            }
            disabled={disabled}
            className="min-h-24 w-full shrink-0 grow basis-auto resize-none overflow-y-hidden bg-transparent px-3 py-3 text-base outline-none placeholder:text-muted-foreground disabled:opacity-60 md:min-h-[5.25rem] md:text-sm"
          />
        </div>
      </div>

      <div className="flex h-[var(--bottom-bar-height)] shrink-0 items-center gap-0.5 border-t px-2 md:gap-1">
        <input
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
              className="size-10 md:size-7"
              onClick={() => fileInputRef.current?.click()}
            >
              <PaperclipIcon className="size-4 md:size-3.5" />
              <span className="sr-only">Attach file</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Attach file</TooltipContent>
        </Tooltip>

        <div className="ml-auto flex min-w-0 items-center gap-0.5 md:gap-1">
          <ModelPicker
            thread={thread}
            harnessID={harnessID}
            allowHarnessChange={allowHarnessChange}
            onSwitchDraftLocation={onSwitchDraftLocation}
            open={modelOpen}
            onOpenChange={setModelOpen}
          />
          <AgentPicker
            thread={thread}
            harnessID={harnessID}
            selectedAgent={stagedAgent ?? thread?.agent}
            selectedMode={stagedMode}
            selectedVariant={selectedVariant(stagedVariant, thread?.model)}
            staged={Boolean(stagedAgent || stagedMode || stagedVariant)}
            onSelectAgent={(agentID) => {
              onStageAgent(stageAgent(thread?.agent, agentID))
              onStageMode(undefined)
            }}
            onSelectMode={(option) => {
              onStageMode(
                option.kind === 'plan' || option.kind === 'act'
                  ? { mode: option.kind, label: option.kind === 'plan' ? 'Plan' : 'Act' }
                  : { optionID: option.id, label: option.label }
              )
              onStageAgent(undefined)
            }}
            onSelectVariant={(variantID) =>
              onStageVariant(
                stageVariant(thread?.model, thread?.model?.variant ?? 'default', variantID)
              )
            }
            open={agentOpen}
            onOpenChange={setAgentOpen}
          />
          <ModePill thread={thread} stagedMode={stagedMode} onCycleMode={onCycleMode} />

          <Separator
            orientation="vertical"
            className="mx-0.5 h-5 shrink-0 bg-border/70 max-md:h-6 md:mx-1"
          />

          {activeForm && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-10 w-10 justify-center gap-0 px-0 sm:h-8 sm:w-auto sm:gap-1 sm:px-2.5"
                  onClick={skipQuestion}
                  disabled={pending}
                >
                  {rejectForm.isPending ? (
                    <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent sm:size-3.5" />
                  ) : (
                    <SkipForwardIcon className="size-4 sm:size-3.5" />
                  )}
                  <span className="max-md:sr-only">Skip</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Skip this question</TooltipContent>
            </Tooltip>
          )}

          <div className="flex items-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  className={cn(
                    'h-10 w-10 justify-center gap-0 px-0 sm:h-8 sm:w-auto sm:gap-1 sm:px-2.5',
                    actions.length > 0 && 'rounded-r-none'
                  )}
                  onClick={submit}
                  disabled={!canSend}
                >
                  {sendPending ? (
                    <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent sm:size-3.5" />
                  ) : (
                    <PaperPlaneTiltIcon className="size-4 sm:size-3.5" />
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
                        className="size-10 rounded-l-none border-l border-primary-foreground/25 sm:h-8 sm:w-7"
                        disabled={pending}
                      >
                        <CaretDownIcon className="size-5 sm:size-3.5" />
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
                      onDone={finishThread}
                      onSaveDraft={saveDraftMessage}
                      onQueue={queueMessage}
                      onDelete={deleteEmptyDraft}
                      onReopen={reopen}
                    />
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </div>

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

function ComposerActionItem({
  action,
  hasText,
  modelReady,
  starting,
  onStartPlan,
  onDone,
  onSaveDraft,
  onQueue,
  onDelete,
  onReopen,
}: {
  action: ComposerAction
  hasText: boolean
  modelReady: boolean
  starting: boolean
  onStartPlan: () => void
  onDone: () => void
  onSaveDraft: () => void
  onQueue: () => void
  onDelete: () => void
  onReopen: () => void
}) {
  if (action === 'start-plan') {
    return (
      <DropdownMenuItem onSelect={onStartPlan} disabled={starting || !modelReady}>
        {starting ? (
          <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <PlayIcon className="size-3.5" />
        )}
        <span className="flex-1">Start work</span>
        <span className="text-[10px] text-muted-foreground">
          {hasText ? 'with message' : 'from plan'}
        </span>
      </DropdownMenuItem>
    )
  }
  if (action === 'save-draft') {
    return (
      <DropdownMenuItem onSelect={onSaveDraft}>
        <FloppyDiskIcon className="size-3.5" />
        <span className="flex-1">Save as draft</span>
        <span className="text-[10px] text-muted-foreground">no reply</span>
      </DropdownMenuItem>
    )
  }
  if (action === 'queue') {
    return (
      <DropdownMenuItem onSelect={onQueue} disabled={!modelReady}>
        <QueueIcon className="size-3.5" />
        <span className="flex-1">Send as queued</span>
        <span className="text-[10px] text-muted-foreground">after this run</span>
      </DropdownMenuItem>
    )
  }
  if (action === 'done') {
    return (
      <DropdownMenuItem onSelect={onDone}>
        <CheckIcon className="size-3.5" />
        <span className="flex-1">Done</span>
        <span className="text-[10px] text-muted-foreground">archive</span>
      </DropdownMenuItem>
    )
  }
  if (action === 'delete-empty') {
    return (
      <DropdownMenuItem variant="destructive" onSelect={onDelete}>
        <TrashIcon className="size-3.5" />
        <span className="flex-1">Delete empty draft</span>
      </DropdownMenuItem>
    )
  }
  return (
    <DropdownMenuItem onSelect={onReopen}>
      <ArchiveIcon className="size-3.5" />
      <span className="flex-1">Reopen</span>
    </DropdownMenuItem>
  )
}

function MenuIcon({ kind }: { kind: MenuItem['kind'] }) {
  if (kind === 'command')
    return <LineSegmentIcon className="mt-0.5 size-3.5 text-muted-foreground" />
  if (kind === 'file') return <FileTextIcon className="mt-0.5 size-3.5 text-muted-foreground" />
  if (kind === 'agent') return <RobotIcon className="mt-0.5 size-3.5 text-muted-foreground" />
  if (kind === 'skill') return <SparkleIcon className="mt-0.5 size-3.5 text-muted-foreground" />
  return <BookOpenIcon className="mt-0.5 size-3.5 text-muted-foreground" />
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

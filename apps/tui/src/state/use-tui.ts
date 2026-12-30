import {
  chatStore,
  type ChatSnapshot,
  type ClaraConnectionSnapshot,
  type ClaraEvent,
  type ClaraForm,
  type ClaraModelRef,
  type ClaraThread,
  type ClaraSpace,
  type ThreadMailboxSignals,
} from '@clara/sdk'
import { useMemo, useSyncExternalStore } from 'react'
import { useEffect, useRef } from 'react'
import { planSend } from '../commands/dispatch.ts'
import type {
  AnsweredQuestion,
  AttentionKind,
  Notice,
  PickerItem,
  PickerKind,
  PickerState,
  QuestionPrompt,
  ThreadStatusKind,
  TuiActions,
  TuiConfig,
  TuiController,
  TuiOptions,
  TuiSnapshot,
} from '../types.ts'
import { tuiVersion } from '../version.ts'
import {
  countRunningSubagentThreads,
  filterSpaceAttentionThreads,
  slotViews,
  summarizeSpaceAttention,
} from './attention.ts'
import { emptyCatalog, modelsByProvider, primaryAgents } from './catalogs.ts'
import { loadConfig, rememberPrompt, saveConfig } from './config.ts'
import { isRelayed } from './connection.ts'
import {
  findFiles,
  loadCatalog,
  loadForms,
  loadMessages,
  loadPermissions,
  loadRunning,
  loadThreads,
  loadSignals,
  loadWorkspace,
} from './loader.ts'
import {
  answeredQuestionFromPrompt,
  backspaceQuestionAnswer as backspaceQuestionAnswerPrompt,
  confirmQuestion as confirmQuestionPrompt,
  createQuestionPrompt,
  currentQuestionField,
  isTextAnswerField,
  moveQuestionField as moveQuestionFieldPrompt,
  moveQuestionOption as moveQuestionOptionPrompt,
  questionAnswerPayload,
  toggleQuestionOption as toggleQuestionOptionPrompt,
  typeQuestionAnswer as typeQuestionAnswerPrompt,
} from './questions.ts'
import { NoPairedDeviceError, TuiRuntime } from './runtime.ts'
import {
  normalizeSpaceIDs,
  pruneSpaceIDs,
  resolveLocation,
  resolveProject,
  resolveThreadID,
  resolveThreadLocation,
  startable,
} from './selection.ts'
import { resolveThreadStatus } from './thread-status.ts'
import {
  groupThreads,
  isSnoozedThread,
  isThreadUnread,
  snoozeMetadata,
  unsnoozeMetadata,
} from './threads.ts'

const EMPTY_CHAT: ChatSnapshot = {
  messages: [],
  sent: [],
  status: { type: 'idle' },
  cost: 0,
  revision: 0,
  historyRevision: 0,
  hasOlder: false,
}

const EMPTY_CATALOG = emptyCatalog()

type StoreState = TuiSnapshot & {
  config: TuiConfig
  threadsBySpace: Map<string, ClaraThread[]>
  answeredByThread: Map<string, AnsweredQuestion[]>
  signals: Map<string, ThreadMailboxSignals>
  running?: Readonly<Record<string, unknown>>
  activeThreadID?: string
}

const THREAD_GROUPS: Record<string, string> = {
  attention: 'Attention',
  drafts: 'Drafts',
  working: 'Working',
  snoozed: 'Snoozed',
}

const REFRESH_EVENTS = new Set([
  'thread.execution.started',
  'thread.execution.succeeded',
  'thread.execution.failed',
  'thread.execution.interrupted',
  'thread.status',
  'thread.idle',
  'thread.created',
  'thread.renamed',
  'thread.archived',
  'thread.deleted',
  'thread.agent.selected',
  'thread.mode.selected',
  'thread.model.selected',
  'thread.metadata.updated',
  'thread.inbox.delivered',
  'thread.inbox.enqueued',
  'thread.inbox.cancelled',
  'thread.inbox.delivery.changed',
  'permission.asked',
  'permission.replied',
  'space.updated',
  'form.created',
  'form.replied',
  'form.cancelled',
])

/**
 * A small external store so async Clara work and the Ink tree share one
 * source of truth. React only reads a snapshot; all Clara calls live here.
 */
class TuiStore {
  readonly #options: TuiOptions
  readonly #listeners = new Set<() => void>()
  #state: StoreState
  #runtime: TuiRuntime | null = null
  #chatUnsubscribe: (() => void) | null = null
  #refreshTimer: ReturnType<typeof setTimeout> | null = null
  #rehydrateTimer: ReturnType<typeof setTimeout> | null = null
  #saveTimer: ReturnType<typeof setTimeout> | null = null
  #fileTimer: ReturnType<typeof setTimeout> | null = null
  #threadToken = 0
  #catalogToken = 0
  #handledForms = new Set<string>()
  #started = false
  #newThreadMode = false
  #reloading = false
  #refreshPending = false

  readonly actions: TuiActions

  constructor(options: TuiOptions) {
    this.#options = options
    this.#state = initialState(loadConfig())
    this.actions = {
      connectWithPairing: (code) => this.connectWithPairing(code),
      setActiveSlot: (index) => this.setActiveSlot(index),
      activateSpace: (spaceID) => this.activateSpace(spaceID),
      toggleSpaceSlot: (spaceID) => this.toggleSpaceSlot(spaceID),
      selectProject: (projectID) => this.selectProject(projectID),
      selectLocation: (locationID) => this.selectLocation(locationID),
      selectThread: (threadID) => this.selectThread(threadID),
      startNewThread: () => this.startNewThread(),
      send: (text) => this.send(text),
      interrupt: () => this.interrupt(),
      replyPermission: (requestID, decision) => this.replyPermission(requestID, decision),
      moveQuestionOption: (direction) => this.moveQuestionOption(direction),
      toggleQuestionOption: () => this.toggleQuestionOption(),
      moveQuestionField: (direction) => this.moveQuestionField(direction),
      confirmQuestion: () => this.confirmQuestion(),
      typeQuestionAnswer: (text) => this.typeQuestionAnswer(text),
      backspaceQuestionAnswer: () => this.backspaceQuestionAnswer(),
      skipQuestion: () => this.skipQuestion(),
      switchModel: (model) => this.switchModel(model),
      switchAgent: (agent) => this.switchAgent(agent),
      searchFiles: (query) => this.searchFiles(query),
      openPicker: (kind) => this.openPicker(kind),
      closePicker: () => this.#update({ picker: null }),
      movePicker: (direction) => this.movePicker(direction),
      choosePicker: () => this.choosePicker(),
      togglePickerSlot: () => this.togglePickerSlot(),
      openHelp: () => this.#update({ helpOpen: true }),
      closeHelp: () => this.#update({ helpOpen: false }),
      cycleVerbosity: () => this.cycleVerbosity(),
      dismissNotice: () => this.#update({ notices: this.#state.notices.slice(1) }),
      refresh: () => this.refresh(),
      quit: () => this.quit(),
    }
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  readonly getSnapshot = (): StoreState => this.#state

  setGeometry(width: number, height: number): void {
    if (this.#state.width === width && this.#state.height === height) return
    this.#update({ width, height })
  }

  async start(): Promise<void> {
    if (this.#started) return
    this.#started = true
    this.#update({ version: tuiVersion() })
    await this.#connect()
  }

  stop(): void {
    this.#runtime?.stop()
    this.#runtime = null
    this.#chatUnsubscribe?.()
    this.#chatUnsubscribe = null
    if (this.#refreshTimer) clearTimeout(this.#refreshTimer)
    if (this.#rehydrateTimer) clearTimeout(this.#rehydrateTimer)
    if (this.#saveTimer) clearTimeout(this.#saveTimer)
    if (this.#fileTimer) clearTimeout(this.#fileTimer)
  }

  async connectWithPairing(code: string): Promise<void> {
    await this.#connect(code)
  }

  async #connect(pair?: string): Promise<void> {
    this.#update({
      screen: 'connecting',
      connecting: true,
      fatalError: undefined,
      connection: { ...this.#state.connection, status: 'connecting', error: undefined },
    })
    this.#runtime?.stop()
    this.#runtime = null

    const pairing = pair ?? this.#options.pair
    const runtime = new TuiRuntime({
      pair: pairing,
      store: this.#options.store,
      ws: this.#options.ws,
      onEvent: (event) => this.#onEvent(event),
      onConnection: (snapshot) => this.#onConnection(snapshot),
      onStreamState: (stream) =>
        this.#update({ connection: { ...this.#state.connection, stream } }),
      onError: (message) => {
        this.#notice('error', message)
        this.#update({ connection: { ...this.#state.connection, error: message } })
      },
      onRecovered: (downForMs) => {
        this.#update({ notices: [] })
        if (downForMs > 5_000) void this.#refreshNow()
        void this.#rehydrate()
      },
    })
    this.#runtime = runtime

    try {
      await runtime.start(pairing)
      await this.#afterConnect()
    } catch (cause) {
      if (cause instanceof NoPairedDeviceError) {
        this.#update({ screen: 'pairing', connecting: false })
        this.#notice('info', 'Pair this terminal with a code from `clara clients pair`.')
        return
      }
      const message = errorMessage(cause)
      this.#update({
        screen: pair ? 'pairing' : 'fatal',
        connecting: false,
        fatalError: message,
      })
      this.#notice('error', message)
    }
  }

  async #afterConnect(): Promise<void> {
    const client = this.#runtime?.client
    if (!client) return
    const { spaces, harnesses } = await loadWorkspace(client)
    this.#update({ spaces, harnesses })

    const config = this.#initialConfig(spaces)
    this.#update({ config, history: config.promptHistory })
    this.#runtime?.setHarnesses(harnesses)
    this.#update({ screen: 'ready', connecting: false })

    await this.#reload()
    await this.#restoreThread()
    await this.#loadCatalog()
    if (spaces.length === 0) {
      this.#notice('info', 'This hub has no Spaces yet. Create one from the hub panel.')
    }
  }

  #initialConfig(spaces: readonly ClaraSpace[]): TuiConfig {
    const available = new Set(spaces.map((space) => space.id))
    let spaceIDs = normalizeSpaceIDs(this.#state.config.spaceIDs).filter((id) => available.has(id))
    if (spaceIDs.length === 0) spaceIDs = spaces.slice(0, 5).map((space) => space.id)
    spaceIDs = pruneSpaceIDs(spaceIDs, available, this.#state.config.activeSpaceID)
    const activeSpaceID = spaceIDs.includes(this.#state.config.activeSpaceID ?? '')
      ? this.#state.config.activeSpaceID
      : spaceIDs[0]
    return { ...this.#state.config, spaceIDs, activeSpaceID }
  }

  async #reload(): Promise<void> {
    const runtime = this.#runtime
    if (!runtime?.connected) return
    const client = runtime.client
    const spaces = this.#state.spaces
    const slotSpaces = spaces.filter((space) => this.#state.config.spaceIDs.includes(space.id))
    const results = await Promise.allSettled(
      slotSpaces.map((space) => loadThreads(client, space.id))
    )

    const threadsBySpace = new Map(this.#state.threadsBySpace)
    let failed = 0
    results.forEach((result, index) => {
      const space = slotSpaces[index]
      if (!space) return
      if (result.status === 'fulfilled') threadsBySpace.set(space.id, result.value)
      else failed += 1
    })
    if (failed > 0) this.#notice('error', 'Could not load every Space.')

    const threads = uniqueThreads([...threadsBySpace.values()].flat())
    const threadID = this.#state.activeThreadID
    const [signals, running, permissions, forms, yolo] = await Promise.all([
      loadSignals(client, threads).catch((cause: unknown) => {
        this.#notice('error', `Could not load thread signals: ${errorMessage(cause)}`)
        return new Map<string, ThreadMailboxSignals>()
      }),
      loadRunning(client),
      loadPermissions(client, spaces).catch(() => []),
      threadID ? loadForms(client, threadID).catch(() => [] as ClaraForm[]) : Promise.resolve([]),
      // An older hub has no YOLO route, which reads as off.
      client.yolo.settings().then(
        (settings) => settings.enabled,
        () => false
      ),
    ])

    this.#update({ threadsBySpace, signals, running, pendingPermissions: permissions, yolo })
    if (threadID && threadID === this.#state.activeThreadID) this.#syncForms(forms)
    if (permissions.length > 0 && !this.#state.permission) {
      this.#update({ permission: permissions[0] })
    }
    if (permissions.length === 0 && this.#state.permission) {
      this.#update({ permission: undefined })
    }
  }

  async #restoreThread(): Promise<void> {
    const space = this.#state.activeSpace
    if (!space) return
    const threads = this.#state.threadsBySpace.get(space.id) ?? []
    const requested = this.#state.config.lastThreadBySpace[space.id]
    const threadID = resolveThreadID(threads, requested)
    if (threadID) await this.#openThread(threadID)
    else this.#clearThread()
  }

  async #openThread(threadID: string, force = true): Promise<void> {
    if (!force && this.#state.activeThreadID === threadID) return
    const thread = this.#findThread(threadID)
    if (!thread) return
    const space = this.#state.activeSpace
    const project =
      space?.projects.find((candidate) => candidate.id === thread.projectID) ??
      space?.projects.find((candidate) =>
        candidate.locations.some((location) => location.harnessID === thread.harnessID)
      )
    const location = resolveThreadLocation(project, thread)

    const config = { ...this.#state.config }
    if (space) {
      config.lastThreadBySpace = { ...config.lastThreadBySpace, [space.id]: thread.id }
      if (project) {
        config.lastProjectBySpace = { ...config.lastProjectBySpace, [space.id]: project.id }
      }
      if (location) {
        config.lastLocationBySpace = {
          ...config.lastLocationBySpace,
          [space.id]: location.id,
        }
      }
    }

    this.#threadToken += 1
    const token = this.#threadToken
    this.#handledForms.clear()
    this.#newThreadMode = false
    this.#chatUnsubscribe?.()
    this.#chatUnsubscribe = null
    this.#update({
      activeThreadID: thread.id,
      config,
      chat: EMPTY_CHAT,
      forms: [],
      question: undefined,
    })
    this.#setConfig(config)
    this.#onChat(thread.id, token)
    this.#chatUnsubscribe = chatStore.subscribe(thread.id, () => this.#onChat(thread.id, token))

    const runtime = this.#runtime
    if (!runtime) return
    try {
      const [page, forms] = await Promise.all([
        loadMessages(runtime.client, thread.id),
        loadForms(runtime.client, thread.id).catch(() => [] as ClaraForm[]),
      ])
      if (token !== this.#threadToken) return
      chatStore.hydrate(thread.id, page.data, page.cursor.previous ?? null)
      chatStore.seedStatus(
        thread.id,
        this.#state.running?.[thread.id] ? { type: 'busy' } : { type: 'idle' }
      )
      this.#onChat(thread.id, token)
      this.#syncForms(forms)
      await this.#loadCatalog()
      if (isThreadUnread(thread)) {
        await runtime.client.thread
          .view({
            threadID: thread.id,
            ...(thread.time.idle !== undefined ? { idle: thread.time.idle } : {}),
          })
          .catch(() => undefined)
        this.#scheduleRefresh(250)
      }
    } catch (cause) {
      if (token !== this.#threadToken) return
      this.#notice('error', `Could not open the thread: ${errorMessage(cause)}`)
    }
  }

  #onChat(threadID: string, token: number): void {
    if (token !== this.#threadToken || this.#state.activeThreadID !== threadID) return
    const chat = chatStore.getSnapshot(threadID)
    this.#update({ chat, busy: chat.status.type !== 'idle' })
  }

  async #rehydrate(): Promise<void> {
    const id = this.#state.activeThreadID
    this.#threadToken += 1
    const token = this.#threadToken
    if (!id || !this.#runtime) return
    try {
      const [page, forms] = await Promise.all([
        loadMessages(this.#runtime.client, id),
        loadForms(this.#runtime.client, id).catch(() => [] as ClaraForm[]),
      ])
      if (token !== this.#threadToken) return
      chatStore.hydrate(id, page.data, page.cursor.previous ?? null)
      this.#onChat(id, token)
      this.#syncForms(forms)
    } catch (cause) {
      this.#notice('error', `Could not refresh the transcript: ${errorMessage(cause)}`)
    }
  }

  async #loadCatalog(): Promise<void> {
    const harnessID = this.#state.activeThread?.harnessID ?? this.#state.activeLocation?.harnessID
    const directory =
      this.#state.activeThread?.location.directory ?? this.#state.activeLocation?.directory
    this.#catalogToken += 1
    const token = this.#catalogToken
    if (!harnessID) {
      this.#update({ catalog: emptyCatalog() })
      return
    }
    this.#update({ catalog: emptyCatalog(harnessID, directory) })
    if (!this.#runtime) return
    const catalog = await loadCatalog(this.#runtime.client, harnessID, directory)
    if (token !== this.#catalogToken) return
    this.#update({ catalog })
  }

  #onConnection(snapshot: ClaraConnectionSnapshot): void {
    const relay = isRelayed(snapshot)
    this.#update({
      connection: {
        ...this.#state.connection,
        status: snapshot.status,
        relay,
        hubVersion: snapshot.hub?.server.version,
        error: snapshot.error ?? undefined,
      },
    })
  }

  #onEvent(event: ClaraEvent): void {
    if (event.type === 'permission.asked') {
      const request = event.data
      const pending = this.#state.pendingPermissions.some((item) => item.id === request.id)
      const pendingPermissions = pending
        ? this.#state.pendingPermissions
        : [...this.#state.pendingPermissions, request]
      this.#update({
        pendingPermissions,
        permission: this.#state.permission ?? request,
      })
      this.#scheduleRefresh()
      return
    }
    if (event.type === 'permission.replied') {
      const pendingPermissions = this.#state.pendingPermissions.filter(
        (item) => item.id !== event.data.requestID
      )
      const permission =
        this.#state.permission?.id === event.data.requestID
          ? pendingPermissions[0]
          : this.#state.permission
      this.#update({ pendingPermissions, permission })
      this.#scheduleRefresh()
      return
    }
    if (event.type === 'form.created') {
      this.#onFormCreated(event.data.form)
      this.#scheduleRefresh()
      return
    }
    if (event.type === 'form.replied' || event.type === 'form.cancelled') {
      this.#onFormSettled(event.data.id, event.data.threadID)
      this.#scheduleRefresh()
      if (event.data.threadID === this.#state.activeThreadID) {
        this.#scheduleRehydrate(300)
      }
      return
    }
    if (REFRESH_EVENTS.has(event.type)) this.#scheduleRefresh()
  }

  #onFormCreated(form: ClaraForm): void {
    if (form.threadID !== this.#state.activeThreadID) return
    if (this.#handledForms.has(form.id)) return
    const exists = this.#state.forms.some((candidate) => candidate.id === form.id)
    const forms = exists
      ? this.#state.forms.map((candidate) => (candidate.id === form.id ? form : candidate))
      : [...this.#state.forms, form]
    const question = this.#state.question ?? createQuestionPrompt(form)
    this.#update({ forms, question })
  }

  #onFormSettled(id: string, threadID: string): void {
    if (threadID !== this.#state.activeThreadID) return
    this.#removeForm(id)
  }

  /** Replace the pending form list without resetting the open prompt. */
  #syncForms(next: readonly ClaraForm[]): void {
    const forms = next.filter((form) => !this.#handledForms.has(form.id))
    const current = this.#state.question
    const preserved = current ? forms.find((form) => form.id === current.form.id) : undefined
    const question = preserved ? current : forms[0] ? createQuestionPrompt(forms[0]) : undefined
    this.#update({ forms, question })
  }

  #removeForm(id: string): void {
    const forms = this.#state.forms.filter((form) => form.id !== id)
    const question =
      this.#state.question?.form.id === id
        ? forms[0]
          ? createQuestionPrompt(forms[0])
          : undefined
        : this.#state.question
    this.#update({ forms, question })
  }

  /** Put a form back after a failed reply or skip, keeping the typed answers. */
  #restoreForm(question: QuestionPrompt): void {
    if (this.#state.question?.form.id === question.form.id) return
    const forms = this.#state.forms.some((form) => form.id === question.form.id)
      ? this.#state.forms
      : [question.form, ...this.#state.forms]
    this.#update({ forms, question })
  }

  #rememberAnswered(record: AnsweredQuestion): void {
    const answeredByThread = new Map(this.#state.answeredByThread)
    const current = answeredByThread.get(record.threadID) ?? []
    answeredByThread.set(record.threadID, [...current, record])
    this.#update({ answeredByThread })
  }

  #scheduleRefresh(delay = 350): void {
    if (this.#refreshTimer) clearTimeout(this.#refreshTimer)
    this.#refreshTimer = setTimeout(() => {
      this.#refreshTimer = null
      void this.#refreshNow()
    }, delay)
  }

  /** Reload the open transcript after a form settles on the server. */
  #scheduleRehydrate(delay = 300): void {
    if (this.#rehydrateTimer) clearTimeout(this.#rehydrateTimer)
    this.#rehydrateTimer = setTimeout(() => {
      this.#rehydrateTimer = null
      void this.#rehydrate()
    }, delay)
  }

  async #refreshNow(): Promise<void> {
    if (this.#reloading) {
      this.#refreshPending = true
      return
    }
    this.#reloading = true
    try {
      await this.#reload()
      if (!this.#newThreadMode && !this.#state.activeThread) await this.#restoreThread()
    } finally {
      this.#reloading = false
      if (this.#refreshPending) {
        this.#refreshPending = false
        this.#scheduleRefresh(50)
      }
    }
  }

  refresh(): void {
    this.#scheduleRefresh(0)
  }

  #update(patch: Partial<StoreState>): void {
    this.#state = derive({ ...this.#state, ...patch })
    for (const listener of this.#listeners) listener()
  }

  #setConfig(config: TuiConfig): void {
    this.#state = derive({ ...this.#state, config, history: config.promptHistory })
    for (const listener of this.#listeners) listener()
    this.#queueSave()
  }

  #queueSave(): void {
    if (this.#saveTimer) clearTimeout(this.#saveTimer)
    this.#saveTimer = setTimeout(() => {
      this.#saveTimer = null
      try {
        saveConfig(this.#state.config)
      } catch (cause) {
        this.#notice('error', `Could not save TUI settings: ${errorMessage(cause)}`)
      }
    }, 250)
  }

  #notice(tone: Notice['tone'], text: string): void {
    this.#update({ notices: [...this.#state.notices.slice(-2), { tone, text }] })
  }

  #findThread(threadID: string): ClaraThread | undefined {
    for (const threads of this.#state.threadsBySpace.values()) {
      const found = threads.find((thread) => thread.id === threadID)
      if (found) return found
    }
    return this.#state.activeThread?.id === threadID ? this.#state.activeThread : undefined
  }

  setActiveSlot(index: number): void {
    const slot = this.#state.slots[index]
    if (slot?.space) this.activateSpace(slot.space.id)
  }

  async activateSpace(spaceID: string): Promise<void> {
    const config = { ...this.#state.config }
    if (!config.spaceIDs.includes(spaceID)) {
      config.spaceIDs = addSpace(config.spaceIDs, spaceID, config.activeSpaceID)
    }
    config.activeSpaceID = spaceID
    this.#newThreadMode = false
    this.#setConfig(config)
    await this.#reload()
    await this.#restoreThread()
    await this.#loadCatalog()
  }

  toggleSpaceSlot(spaceID: string): void {
    const config = { ...this.#state.config }
    if (config.spaceIDs.includes(spaceID)) {
      if (config.activeSpaceID === spaceID) {
        this.#notice('info', 'Switch to another Space before removing this slot.')
        return
      }
      config.spaceIDs = config.spaceIDs.filter((id) => id !== spaceID)
    } else {
      config.spaceIDs = addSpace(config.spaceIDs, spaceID, config.activeSpaceID)
    }
    this.#setConfig(config)
    this.#update({ picker: this.#syncPickerSelection(config.spaceIDs) })
    this.#scheduleRefresh(0)
  }

  async selectProject(projectID: string): Promise<void> {
    const space = this.#state.activeSpace
    const project = space?.projects.find((candidate) => candidate.id === projectID)
    if (!space || !project) return
    const location = resolveLocation(project) ?? project.locations[0]
    const config = { ...this.#state.config }
    config.lastProjectBySpace = { ...config.lastProjectBySpace, [space.id]: project.id }
    if (location) {
      config.lastLocationBySpace = {
        ...config.lastLocationBySpace,
        [space.id]: location.id,
      }
    }
    const lastThreadBySpace = { ...config.lastThreadBySpace }
    delete lastThreadBySpace[space.id]
    config.lastThreadBySpace = lastThreadBySpace
    this.#setConfig(config)
    this.#clearThread()
    this.openPicker(null)
    await this.#loadCatalog()
  }

  async selectLocation(locationID: string): Promise<void> {
    const space = this.#state.activeSpace
    const location = space?.projects
      .flatMap((project) => project.locations)
      .find((candidate) => candidate.id === locationID)
    if (!space || !location) return
    const config = { ...this.#state.config }
    const project = space.projects.find((candidate) =>
      candidate.locations.some((item) => item.id === locationID)
    )
    if (project) {
      config.lastProjectBySpace = { ...config.lastProjectBySpace, [space.id]: project.id }
    }
    config.lastLocationBySpace = {
      ...config.lastLocationBySpace,
      [space.id]: location.id,
    }
    const lastThreadBySpace = { ...config.lastThreadBySpace }
    delete lastThreadBySpace[space.id]
    config.lastThreadBySpace = lastThreadBySpace
    this.#setConfig(config)
    this.#clearThread()
    this.openPicker(null)
    await this.#loadCatalog()
  }

  async selectThread(threadID: string | null): Promise<void> {
    this.openPicker(null)
    if (!threadID || threadID === '__new__') {
      this.startNewThread()
      return
    }
    await this.#openThread(threadID)
  }

  startNewThread(): void {
    this.openPicker(null)
    this.#clearThread()
    this.#notice('info', 'New thread ready. Send a message to create it.')
  }

  #clearThread(): void {
    this.#threadToken += 1
    this.#handledForms.clear()
    this.#newThreadMode = true
    this.#chatUnsubscribe?.()
    this.#chatUnsubscribe = null
    const space = this.#state.activeSpace
    const config = { ...this.#state.config }
    if (space) {
      const lastThreadBySpace = { ...config.lastThreadBySpace }
      delete lastThreadBySpace[space.id]
      config.lastThreadBySpace = lastThreadBySpace
    }
    this.#update({
      activeThreadID: undefined,
      chat: EMPTY_CHAT,
      busy: false,
      forms: [],
      question: undefined,
    })
    this.#setConfig(config)
  }

  async send(text: string): Promise<void> {
    const value = text.trim()
    if (!value) return
    const plan = planSend(value, {
      harnessCommands: this.#state.catalog.commands.map((command) => command.name),
      harnessKind: this.#state.activeHarness?.kind ?? this.#state.activeLocation?.harnessKind,
    })
    if (!plan) return

    if (plan.kind === 'local') {
      this.#runLocal(plan.command.name, plan.command.args)
      return
    }

    const thread = await this.#ensureThread()
    if (!thread || !this.#runtime) return
    this.#remember(value)

    try {
      if (plan.kind === 'command') {
        await this.#runtime.client.thread.command({
          threadID: thread.id,
          name: plan.name,
          text: plan.text,
        })
        this.#notice('info', `Ran /${plan.name}`)
      } else {
        const item = await this.#runtime.client.thread.prompt({
          threadID: thread.id,
          text: plan.text,
        })
        chatStore.deliverUser(thread.id, item)
        this.#onChat(thread.id, this.#threadToken)
      }
      this.#scheduleRefresh(300)
    } catch (cause) {
      this.#notice('error', `Could not send: ${errorMessage(cause)}`)
    }
  }

  async #ensureThread(): Promise<ClaraThread | undefined> {
    if (this.#state.activeThread) return this.#state.activeThread
    const location = this.#state.activeLocation
    const space = this.#state.activeSpace
    if (!location || !startable(location)) {
      this.#notice(
        'error',
        'Choose an online Project and harness first with /projects and /harness.'
      )
      return undefined
    }
    if (!this.#runtime) return undefined

    const config = this.#state.config
    try {
      const thread = await this.#runtime.client.thread.create({
        location: { directory: location.canonical ?? location.directory },
        harnessID: location.harnessID,
        projectID: location.projectID,
        locationID: location.id,
        agent: config.lastAgentByHarness[location.harnessID],
        model: config.lastModelByHarness[location.harnessID],
      })
      const threadsBySpace = new Map(this.#state.threadsBySpace)
      const existing = threadsBySpace.get(thread.spaceID ?? space?.id ?? '') ?? []
      threadsBySpace.set(thread.spaceID ?? space?.id ?? '', [thread, ...existing])
      this.#update({ threadsBySpace })
      await this.#openThread(thread.id)
      return thread
    } catch (cause) {
      this.#notice('error', `Could not create a thread: ${errorMessage(cause)}`)
      return undefined
    }
  }

  async interrupt(): Promise<void> {
    const thread = this.#state.activeThread
    if (!thread || !this.#runtime) return
    try {
      const result = await this.#runtime.client.thread.interrupt({ threadID: thread.id })
      this.#notice('info', result.interrupted ? 'Interrupted.' : 'The thread is not busy.')
      this.#scheduleRefresh(200)
    } catch (cause) {
      this.#notice('error', `Could not interrupt: ${errorMessage(cause)}`)
    }
  }

  async archiveThread(): Promise<void> {
    const thread = this.#state.activeThread
    if (!thread) {
      this.#notice('info', 'Open a thread before archiving it.')
      return
    }
    if (!this.#runtime) return
    try {
      await this.#runtime.client.thread.update({ threadID: thread.id, archived: true })
      this.#update({ threadsBySpace: withoutThread(this.#state.threadsBySpace, thread.id) })
      this.#clearThread()
      this.#notice('info', 'Archived the thread. New thread ready.')
      this.#scheduleRefresh(200)
    } catch (cause) {
      this.#notice('error', `Could not archive the thread: ${errorMessage(cause)}`)
    }
  }

  async toggleSnooze(): Promise<void> {
    const thread = this.#state.activeThread
    if (!thread) {
      this.#notice('info', 'Open a thread before snoozing it.')
      return
    }
    if (!this.#runtime) return
    const snoozed = isSnoozedThread(thread)
    try {
      const metadata = snoozed ? unsnoozeMetadata(thread.metadata) : snoozeMetadata(thread.metadata)
      await this.#runtime.client.thread.update({ threadID: thread.id, metadata })
      const updated = { ...thread, metadata }
      this.#update({ threadsBySpace: replaceThread(this.#state.threadsBySpace, updated) })
      this.#notice('info', snoozed ? 'Thread unsnoozed.' : 'Thread snoozed.')
      this.#scheduleRefresh(200)
    } catch (cause) {
      const action = snoozed ? 'unsnooze' : 'snooze'
      this.#notice('error', `Could not ${action} the thread: ${errorMessage(cause)}`)
    }
  }

  /** Turn YOLO on or off for the whole hub; no argument flips it. */
  async setYolo(choice?: string): Promise<void> {
    if (!this.#runtime) return
    if (choice !== undefined && choice !== 'on' && choice !== 'off') {
      this.#notice('info', 'Use /yolo, /yolo on, or /yolo off.')
      return
    }
    try {
      const client = this.#runtime.client
      const enabled = choice ? choice === 'on' : !(await client.yolo.settings()).enabled
      const settings = await client.yolo.updateSettings({ enabled })
      this.#update({ yolo: settings.enabled })
      this.#notice(
        'info',
        settings.enabled ? 'YOLO on. Everything is approved.' : 'YOLO off. Clara asks again.'
      )
      this.#scheduleRefresh(200)
    } catch (cause) {
      this.#notice('error', `Could not change YOLO: ${errorMessage(cause)}`)
    }
  }

  async replyPermission(requestID: string, decision: 'once' | 'always' | 'reject'): Promise<void> {
    const request = this.#state.pendingPermissions.find((item) => item.id === requestID)
    if (!request || !this.#runtime) return
    try {
      await this.#runtime.client.permission.reply({
        threadID: request.threadID,
        requestID,
        decision,
      })
      const pendingPermissions = this.#state.pendingPermissions.filter(
        (item) => item.id !== requestID
      )
      this.#update({
        pendingPermissions,
        permission: pendingPermissions[0],
      })
      this.#scheduleRefresh(200)
    } catch (cause) {
      this.#notice('error', `Could not answer the permission: ${errorMessage(cause)}`)
    }
  }

  moveQuestionOption(direction: 1 | -1): void {
    const prompt = this.#state.question
    if (!prompt) return
    this.#update({ question: moveQuestionOptionPrompt(prompt, direction) })
  }

  toggleQuestionOption(): void {
    const prompt = this.#state.question
    if (!prompt) return
    const field = currentQuestionField(prompt)
    const next = isTextAnswerField(field)
      ? typeQuestionAnswerPrompt(prompt, ' ')
      : toggleQuestionOptionPrompt(prompt)
    this.#update({ question: next })
  }

  moveQuestionField(direction: 1 | -1): void {
    const prompt = this.#state.question
    if (!prompt) return
    this.#update({ question: moveQuestionFieldPrompt(prompt, direction) })
  }

  typeQuestionAnswer(text: string): void {
    const prompt = this.#state.question
    if (!prompt) return
    this.#update({ question: typeQuestionAnswerPrompt(prompt, text) })
  }

  backspaceQuestionAnswer(): void {
    const prompt = this.#state.question
    if (!prompt) return
    this.#update({ question: backspaceQuestionAnswerPrompt(prompt) })
  }

  async confirmQuestion(): Promise<void> {
    const prompt = this.#state.question
    if (!prompt) return
    const result = confirmQuestionPrompt(prompt)
    if (!result.submit) {
      this.#update({ question: result.prompt })
      return
    }

    const runtime = this.#runtime
    if (!runtime) return
    const form = result.prompt.form
    const answer = questionAnswerPayload(result.prompt)
    this.#handledForms.add(form.id)
    this.#removeForm(form.id)
    try {
      await runtime.client.thread.form.reply({
        threadID: form.threadID,
        formID: form.id,
        answer,
      })
      this.#rememberAnswered(answeredQuestionFromPrompt(result.prompt, Date.now()))
      this.#notice('info', 'Answered the question.')
      this.#scheduleRefresh(150)
      this.#scheduleRehydrate()
    } catch (cause) {
      this.#handledForms.delete(form.id)
      this.#restoreForm(result.prompt)
      this.#notice('error', `Could not answer the question: ${errorMessage(cause)}`)
      this.#scheduleRefresh(0)
    }
  }

  async skipQuestion(): Promise<void> {
    const prompt = this.#state.question
    const runtime = this.#runtime
    if (!prompt || !runtime) return
    const form = prompt.form
    this.#handledForms.add(form.id)
    this.#removeForm(form.id)
    try {
      await runtime.client.thread.form.cancel({
        threadID: form.threadID,
        formID: form.id,
      })
      this.#notice('info', 'Skipped the question.')
      this.#scheduleRefresh(150)
      this.#scheduleRehydrate()
    } catch (cause) {
      this.#handledForms.delete(form.id)
      this.#restoreForm(prompt)
      this.#notice('error', `Could not skip the question: ${errorMessage(cause)}`)
      this.#scheduleRefresh(0)
    }
  }

  async switchModel(model: ClaraModelRef): Promise<void> {
    const thread = this.#state.activeThread
    const harnessID = thread?.harnessID ?? this.#state.activeLocation?.harnessID
    const config = { ...this.#state.config }
    if (harnessID) {
      config.lastModelByHarness = { ...config.lastModelByHarness, [harnessID]: model }
      this.#setConfig(config)
    }
    if (!thread || !this.#runtime) {
      this.#notice('info', 'Model set for the next thread.')
      this.openPicker(null)
      return
    }
    try {
      await this.#runtime.client.thread.switchModel({ threadID: thread.id, model })
      this.#notice('info', `Model switched to ${model.id}.`)
      this.openPicker(null)
      this.#scheduleRefresh(200)
    } catch (cause) {
      this.#notice('error', `Could not switch the model: ${errorMessage(cause)}`)
    }
  }

  async switchAgent(agent: string): Promise<void> {
    const thread = this.#state.activeThread
    const harnessID = thread?.harnessID ?? this.#state.activeLocation?.harnessID
    const config = { ...this.#state.config }
    if (harnessID) {
      config.lastAgentByHarness = { ...config.lastAgentByHarness, [harnessID]: agent }
      this.#setConfig(config)
    }
    if (!thread || !this.#runtime) {
      this.#notice('info', 'Agent set for the next thread.')
      this.openPicker(null)
      return
    }
    try {
      await this.#runtime.client.thread.switchAgent({ threadID: thread.id, agent })
      this.#notice('info', `Agent switched to ${agent}.`)
      this.openPicker(null)
      this.#scheduleRefresh(200)
    } catch (cause) {
      this.#notice('error', `Could not switch the agent: ${errorMessage(cause)}`)
    }
  }

  searchFiles(query: string): void {
    if (this.#fileTimer) clearTimeout(this.#fileTimer)
    const harnessID = this.#state.catalog.harnessID
    const directory = this.#state.catalog.directory
    if (!harnessID || !directory || !query.trim()) {
      if (this.#state.catalog.files.length > 0) {
        this.#update({ catalog: { ...this.#state.catalog, files: [] } })
      }
      return
    }
    this.#fileTimer = setTimeout(() => {
      this.#fileTimer = null
      if (!this.#runtime) return
      void findFiles(this.#runtime.client, harnessID, directory, query).then((files) => {
        if (this.#state.catalog.harnessID !== harnessID) return
        this.#update({ catalog: { ...this.#state.catalog, files } })
      })
    }, 150)
  }

  openPicker(kind: PickerKind | null): void {
    if (!kind) {
      this.#update({ picker: null })
      return
    }
    this.#update({ picker: buildPicker(kind, this.#state), helpOpen: false })
  }

  movePicker(direction: 1 | -1): void {
    const picker = this.#state.picker
    if (!picker) return
    const index = nextEnabled(picker.items, picker.index, direction)
    this.#update({ picker: { ...picker, index } })
  }

  choosePicker(): void {
    const picker = this.#state.picker
    if (!picker) return
    const item = picker.items[picker.index]
    if (!item || item.disabled) return
    switch (picker.kind) {
      case 'spaces':
        if (item.value) void this.activateSpace(item.value)
        this.openPicker(null)
        break
      case 'projects':
        if (item.value) void this.selectProject(item.value)
        break
      case 'harness':
        if (item.value) void this.selectLocation(item.value)
        break
      case 'models': {
        const [providerID, id, variant] = (item.value ?? '').split('\u0000')
        if (providerID && id)
          void this.switchModel({ providerID, id, ...(variant ? { variant } : {}) })
        break
      }
      case 'agents':
        if (item.value) void this.switchAgent(item.value)
        break
      case 'threads':
        void this.selectThread(item.value ?? null)
        break
      case 'permissions': {
        const request = this.#state.pendingPermissions.find(
          (candidate) => candidate.id === item.value
        )
        this.#update({ permission: request, picker: null })
        break
      }
      case 'help':
        this.#update({ picker: null, helpOpen: true })
        break
    }
  }

  togglePickerSlot(): void {
    const picker = this.#state.picker
    if (!picker || picker.kind !== 'spaces') return
    const item = picker.items[picker.index]
    if (!item?.value) return
    this.toggleSpaceSlot(item.value)
  }

  cycleVerbosity(): void {
    const next =
      this.#state.verbosity === 'focus'
        ? 'activity'
        : this.#state.verbosity === 'activity'
          ? 'debug'
          : 'focus'
    this.#update({ verbosity: next })
  }

  quit(): void {
    if (this.#saveTimer) clearTimeout(this.#saveTimer)
    try {
      saveConfig(this.#state.config)
    } catch {
      // Best effort on exit.
    }
    this.stop()
    process.exit(0)
  }

  #runLocal(name: string, args: readonly string[]): void {
    switch (name) {
      case 'spaces':
        this.openPicker('spaces')
        return
      case 'projects':
        this.openPicker('projects')
        return
      case 'harness':
        this.openPicker('harness')
        return
      case 'models':
        this.openPicker('models')
        return
      case 'agents':
        this.openPicker('agents')
        return
      case 'threads':
        this.openPicker('threads')
        return
      case 'permissions':
        this.openPicker('permissions')
        return
      case 'yolo':
        void this.setYolo(args[0])
        return
      case 'new':
        this.startNewThread()
        return
      case 'archive':
        void this.archiveThread()
        return
      case 'snooze':
        void this.toggleSnooze()
        return
      case 'interrupt':
        void this.interrupt()
        return
      case 'help':
        this.#update({ helpOpen: true })
        return
      case 'quit':
        this.quit()
        return
      default:
        this.#notice(
          'info',
          `Unknown command /${name}${args.length > 0 ? ` ${args.join(' ')}` : ''}.`
        )
    }
  }

  #remember(text: string): void {
    const config = {
      ...this.#state.config,
      promptHistory: rememberPrompt(this.#state.config, text),
    }
    this.#setConfig(config)
  }

  #syncPickerSelection(spaceIDs: readonly string[]): PickerState | null {
    const picker = this.#state.picker
    if (!picker || picker.kind !== 'spaces') return picker
    return { ...picker, selected: spaceIDs }
  }
}

function initialState(config: TuiConfig): StoreState {
  return {
    screen: 'connecting',
    connecting: true,
    connection: { status: 'disconnected', stream: 'offline', relay: false },
    version: '0.0.0',
    spaces: [],
    harnesses: [],
    slots: [],
    threads: [],
    catalog: EMPTY_CATALOG,
    chat: EMPTY_CHAT,
    pendingPermissions: [],
    yolo: false,
    forms: [],
    answeredQuestions: [],
    notices: [],
    picker: null,
    helpOpen: false,
    busy: false,
    verbosity: 'focus',
    width: terminalColumns(),
    height: terminalRows(),
    history: config.promptHistory,
    config,
    threadsBySpace: new Map(),
    answeredByThread: new Map(),
    signals: new Map(),
  }
}

function derive(state: StoreState): StoreState {
  const config = state.config
  const spaceIDs = normalizeSpaceIDs(config.spaceIDs)
  const activeSpaceID = spaceIDs.includes(config.activeSpaceID ?? '')
    ? config.activeSpaceID
    : spaceIDs[0]
  const activeSpace = state.spaces.find((space) => space.id === activeSpaceID)
  const activeThread = state.activeThreadID
    ? findThreadInMaps(state.threadsBySpace, state.activeThreadID)
    : undefined

  let activeProject = activeSpace?.projects.find(
    (project) => project.id === activeThread?.projectID
  )
  if (!activeProject && activeSpace) {
    activeProject = resolveProject(activeSpace, config.lastProjectBySpace[activeSpace.id])
  }
  const activeLocation = activeThread
    ? resolveThreadLocation(activeProject, activeThread)
    : activeProject
      ? resolveLocation(activeProject, config.lastLocationBySpace[activeSpace?.id ?? ''])
      : undefined

  const awaitingInput = new Set(state.pendingPermissions.map((request) => request.threadID))
  const spaceThreads = activeSpaceID ? (state.threadsBySpace.get(activeSpaceID) ?? []) : []
  const threads = groupThreads(spaceThreads, state.signals, state.running, awaitingInput)
  const activeRow = threads.find((row) => row.thread.id === state.activeThreadID)
  const threadStatus: ThreadStatusKind | undefined = state.activeThread
    ? activeRow
      ? resolveThreadStatus({ active: activeRow.running, attention: activeRow.kind })
      : 'idle'
    : undefined
  const harnessID = activeThread?.harnessID ?? activeLocation?.harnessID
  const activeHarness = harnessID
    ? state.harnesses.find((harness) => harness.harnessID === harnessID)
    : undefined
  const activeModel =
    activeThread?.model ?? (harnessID ? config.lastModelByHarness[harnessID] : undefined)
  const activeAgent =
    activeThread?.agent ?? (harnessID ? config.lastAgentByHarness[harnessID] : undefined)

  const summaries = new Map<string, { kind: AttentionKind | null; running: number }>()
  for (const space of state.spaces) {
    if (!spaceIDs.includes(space.id)) continue
    const spaceThreads = state.threadsBySpace.get(space.id) ?? []
    const live = spaceThreads.filter((thread) => !isSnoozedThread(thread))
    const candidates = filterSpaceAttentionThreads(live).slice(0, 12)
    const summary = summarizeSpaceAttention({
      threads: candidates,
      signals: state.signals,
      running: state.running,
      awaitingInput,
      runningSubagents: countRunningSubagentThreads(live, state.running),
    })
    summaries.set(space.id, { kind: summary.kind, running: summary.running })
  }

  const answeredQuestions = state.activeThreadID
    ? (state.answeredByThread.get(state.activeThreadID) ?? [])
    : []
  const busy = activeThread ? chatStore.getSnapshot(activeThread.id).status.type !== 'idle' : false
  return {
    ...state,
    config: { ...config, spaceIDs },
    activeSpace,
    activeThread,
    activeHarness,
    activeModel,
    activeAgent,
    threadStatus,
    activeProject,
    activeLocation,
    answeredQuestions,
    threads,
    slots: slotViews(state.spaces, spaceIDs, summaries, activeSpaceID),
    busy,
    history: config.promptHistory,
  }
}

function buildPicker(kind: PickerKind, state: StoreState): PickerState {
  switch (kind) {
    case 'spaces':
      return {
        kind,
        title: 'Spaces · Space toggles a slot, Enter opens',
        index: 0,
        selected: state.config.spaceIDs,
        items: state.spaces.map((space) => ({
          id: space.id,
          value: space.id,
          label: space.name ?? space.id,
          description: `${space.projects.length} project${space.projects.length === 1 ? '' : 's'}`,
          badge: slotBadge(state, space.id),
        })),
      }
    case 'projects':
      return {
        kind,
        title: `Projects in ${state.activeSpace?.name ?? 'Space'}`,
        index: 0,
        items: (state.activeSpace?.projects ?? []).map((project) => ({
          id: project.id,
          value: project.id,
          label: project.name ?? project.canonical,
          description: `${project.locations.filter(startable).length} online · ${project.canonical}`,
        })),
        emptyText: 'No projects in this Space.',
      }
    case 'harness':
      return {
        kind,
        title: `Harness for ${state.activeProject?.name ?? 'project'}`,
        index: 0,
        items: (state.activeProject?.locations ?? []).map((location) => ({
          id: location.id,
          value: location.id,
          label: `${location.harnessLabel} · ${location.label ?? location.directory}`,
          description: location.directory,
          badge: location.online ? 'online' : 'offline',
          disabled: !startable(location),
        })),
        emptyText: 'No project locations.',
      }
    case 'models': {
      const items: PickerItem[] = []
      for (const group of modelsByProvider(state.catalog)) {
        for (const model of group.models) {
          const label = model.name || model.modelID
          const description =
            model.limit.context > 0
              ? `${group.provider} · ${Math.round(model.limit.context / 1000)}k context`
              : group.provider
          const id = `model:${model.providerID}:${model.id}`
          const value = `${model.providerID}\u0000${model.id}`
          items.push({ id, value, label, description, group: group.provider, badge: model.status })
          for (const variant of model.variants) {
            items.push({
              id: `${id}:${variant.id}`,
              value: `${value}\u0000${variant.id}`,
              label: `${label} · ${variant.id}`,
              description,
              group: group.provider,
            })
          }
        }
      }
      return {
        kind,
        title: 'Provider / model',
        index: 0,
        items,
        emptyText: 'No models reported.',
      }
    }
    case 'agents':
      return {
        kind,
        title: 'Agent',
        index: 0,
        items: primaryAgents(state.catalog).map((agent) => ({
          id: agent.id,
          value: agent.id,
          label: agent.name,
          description: agent.description,
          badge: agent.mode,
        })),
        emptyText: 'No primary agents reported.',
      }
    case 'threads': {
      const items: PickerItem[] = [
        {
          id: '__new__',
          value: '__new__',
          label: 'New thread',
          description: 'Create a thread on the selected project and harness',
          group: 'Start',
        },
        ...state.threads.map((row): PickerItem => ({
          id: row.thread.id,
          value: row.thread.id,
          label: row.thread.title?.trim() || 'Untitled thread',
          description: threadDescription(row.thread),
          group: THREAD_GROUPS[row.group],
          accent: row.kind ?? (row.running ? 'running' : 'idle'),
          badge:
            state.config.lastThreadBySpace[state.activeSpace?.id ?? ''] === row.thread.id
              ? 'current'
              : undefined,
        })),
      ]
      return {
        kind,
        title: `Threads in ${state.activeSpace?.name ?? 'Space'}`,
        index: 0,
        items,
        emptyText: 'No threads in this Space.',
      }
    }
    case 'permissions':
      return {
        kind,
        title: 'Pending approvals',
        index: 0,
        items: state.pendingPermissions.map((request) => ({
          id: request.id,
          value: request.id,
          label: request.action,
          description: request.resources.join(', '),
          group: request.threadID,
        })),
        emptyText: 'No pending approvals.',
      }
    case 'help':
      return { kind, title: 'Help', index: 0, items: [] }
  }
}

function slotBadge(state: StoreState, spaceID: string): string | undefined {
  const space = state.spaces.find((candidate) => candidate.id === spaceID)
  if (!space) return undefined
  const live = (state.threadsBySpace.get(space.id) ?? []).filter(
    (thread) => !isSnoozedThread(thread)
  )
  const summary = summarizeSpaceAttention({
    threads: filterSpaceAttentionThreads(live).slice(0, 12),
    signals: state.signals,
    running: state.running,
    awaitingInput: new Set(state.pendingPermissions.map((request) => request.threadID)),
    runningSubagents: countRunningSubagentThreads(live, state.running),
  })
  return summary.kind ?? (summary.running > 0 ? 'running' : undefined)
}

function threadDescription(thread: ClaraThread): string {
  const project =
    thread.location.directory.split('/').filter(Boolean).at(-1) ?? thread.location.directory
  return `${project} · ${relativeTime(thread.time.updated)}`
}

function relativeTime(time: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000))
  if (seconds < 60) return 'now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`
  return `${Math.floor(seconds / 86_400)}d`
}

function nextEnabled(items: readonly PickerItem[], index: number, direction: 1 | -1): number {
  if (items.length === 0) return 0
  let next = index
  for (let step = 0; step < items.length; step += 1) {
    next = (next + direction + items.length) % items.length
    if (!items[next]?.disabled) return next
  }
  return index
}

function addSpace(
  spaceIDs: readonly string[],
  spaceID: string,
  activeSpaceID: string | undefined
): string[] {
  if (spaceIDs.includes(spaceID)) return [...spaceIDs]
  const next = [...spaceIDs, spaceID]
  if (next.length <= 5) return next
  const evict = next.findIndex((id) => id !== activeSpaceID)
  next.splice(evict >= 0 ? evict : 0, 1)
  return next
}

function findThreadInMaps(
  threadsBySpace: ReadonlyMap<string, readonly ClaraThread[]>,
  threadID: string
): ClaraThread | undefined {
  for (const threads of threadsBySpace.values()) {
    const found = threads.find((thread) => thread.id === threadID)
    if (found) return found
  }
  return undefined
}

function withoutThread(
  threadsBySpace: ReadonlyMap<string, readonly ClaraThread[]>,
  threadID: string
): Map<string, ClaraThread[]> {
  const next = new Map<string, ClaraThread[]>()
  for (const [spaceID, threads] of threadsBySpace) {
    next.set(
      spaceID,
      threads.filter((thread) => thread.id !== threadID)
    )
  }
  return next
}

function replaceThread(
  threadsBySpace: ReadonlyMap<string, readonly ClaraThread[]>,
  updated: ClaraThread
): Map<string, ClaraThread[]> {
  const next = new Map<string, ClaraThread[]>()
  for (const [spaceID, threads] of threadsBySpace) {
    next.set(
      spaceID,
      threads.map((thread) => (thread.id === updated.id ? updated : thread))
    )
  }
  return next
}

function uniqueThreads(threads: readonly ClaraThread[]): ClaraThread[] {
  const byID = new Map<string, ClaraThread>()
  for (const thread of threads) byID.set(thread.id, thread)
  return [...byID.values()]
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function terminalColumns(): number {
  const columns = process.stdout.columns
  return columns && columns > 0 ? columns : 80
}

function terminalRows(): number {
  const rows = process.stdout.rows
  return rows && rows > 0 ? rows : 24
}

/** React binding: one store per app, one stable action object. */
export function useTui(options: TuiOptions): TuiController {
  const storeRef = useRef<TuiStore | null>(null)
  if (!storeRef.current) storeRef.current = new TuiStore(options)
  const store = storeRef.current
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)

  useEffect(() => {
    void store.start()
    return () => store.stop()
  }, [store])

  useEffect(() => {
    const onResize = () => store.setGeometry(terminalColumns(), terminalRows())
    process.stdout.on('resize', onResize)
    return () => {
      process.stdout.off('resize', onResize)
    }
  }, [store])

  return useMemo(() => ({ ...snapshot, ...store.actions }), [snapshot, store])
}

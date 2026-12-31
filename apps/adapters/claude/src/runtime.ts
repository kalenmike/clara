import { randomUUID } from 'node:crypto'
import { ThreadWorktreeTracker } from '@clara/adapter-runtime'
import { createLogger } from '@clara/logging'
import {
  planMetadata,
  type ClaraEvent,
  type ClaraJsonValue,
  type ClaraForm,
  type ClaraFormField,
  type ClaraFormValue,
  type ClaraModelRef,
  type ClaraPermissionRequest,
  type ClaraThreadInboxCompaction,
  type ClaraThreadBackgroundWork,
  type ClaraThreadInboxInfo,
  type ClaraThreadInboxSynthetic,
  type ClaraThreadInboxUser,
  type ClaraThreadMode,
  type ClaraThreadModes,
  type ClaraTokenUsage,
} from '@clara/api-contract'
import { BackgroundWorkTracker } from './background.ts'
import type { ClaudeConfig, ClaudePermissionMode } from './config.ts'
import { AdapterError } from './errors.ts'
import { commandText } from './injected.ts'
import {
  MODE_LABELS,
  actPermissionMode,
  modeOptionsFor,
  permissionModeFor,
  threadModeFor,
} from './mode.ts'
import type { EventBus } from '@clara/adapter-runtime'
import type { ClaudeProvider } from './provider.ts'
import type {
  ClaudeGateway,
  ClaudePermissionDecision,
  ClaudePermissionRequest,
  ClaudeSession,
  ClaudeTaskEvent,
  ClaudeTurnEvent,
  ClaudeUsage,
} from './sdk.ts'
import { parseSubagentThreadID, subagentThreadID } from './subagents.ts'
import type { TaskList } from './task-list.ts'
import { claudePromptFiles, type ClaudePromptFile } from './prompt-files.ts'
import type { ThreadService } from './threads.ts'
import { ThreadTitleTracker } from './title-tracker.ts'
import { emptyTokens } from './store.ts'

export type PromptInput = {
  text: string
  files?: unknown[]
  agents?: unknown[]
  skills?: unknown[]
  metadata?: Record<string, ClaraJsonValue>
  delivery?: 'steer' | 'queue'
  resume?: boolean
}

export type SyntheticInput = {
  text: string
  description?: string
  metadata?: Record<string, ClaraJsonValue>
  delivery?: 'steer' | 'queue'
  /** `false` records the text for the next prompt instead of running it. */
  resume?: boolean
}

export type CommandInput = {
  name: string
  text?: string
  files?: unknown[]
  delivery?: 'steer' | 'queue'
}

export type CompactInput = {
  delivery?: 'steer' | 'queue'
}

type TurnInput = {
  text: string
  files: ClaudePromptFile[]
  model?: string
  agent: string
  permissionMode?: ClaudePermissionMode
  /** Recorded in the transcript without a model reply. */
  appendOnly: boolean
  compact: boolean
}

type Queued = {
  item: ClaraThreadInboxInfo
  input: TurnInput
}

type ToolOwner = {
  assistantMessageID: string
  ordinal: number
}

type ActiveTurn = {
  threadId: string
  directory: string
  model?: string
  provider: ClaudeProvider
  agent: string
  permissionMode?: ClaudePermissionMode
  appendOnly: boolean
  compact: boolean
  session?: ClaudeSession
  assistantMessageID?: string
  nextOrdinal: Map<string, number>
  ordinals: Map<string, number>
  streamed: Set<string>
  toolOwners: Map<string, ToolOwner>
  deniedTools: Set<string>
  endedSteps: Set<string>
  /** Usage of each model response, keyed by assistant message ID. */
  stepTokens: Map<string, ClaraTokenUsage>
  queue: Queued[]
  interrupted: boolean
  finished: boolean
  done: Deferred<void>
}

type PendingForm = {
  form: ClaraForm
  questions: QuestionInput[]
  threadId: string
  resolve: (decision: ClaudePermissionDecision) => void
}

type QuestionInput = {
  question: string
  header?: string
  multiSelect?: boolean
  options?: { label: string; description?: string }[]
}

type PendingPermission = {
  request: ClaraPermissionRequest
  input: Record<string, unknown>
  threadId: string
  directory: string
  toolUseID: string
  /** Rules an "always" reply applies; empty when Claude Code offers none. */
  updates: PermissionUpdate[]
  resolve: (decision: ClaudePermissionDecision) => void
}

type LiveSession = {
  session: ClaudeSession
  directory: string
  agent: string
  model?: string
  permissionMode?: ClaudePermissionMode
  tasks: TaskList
  idleTimer?: ReturnType<typeof setTimeout>
}

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

function newTurn(
  input: Pick<
    ActiveTurn,
    | 'threadId'
    | 'directory'
    | 'model'
    | 'provider'
    | 'agent'
    | 'permissionMode'
    | 'appendOnly'
    | 'compact'
    | 'session'
  >
): ActiveTurn {
  return {
    ...input,
    nextOrdinal: new Map(),
    ordinals: new Map(),
    streamed: new Set(),
    toolOwners: new Map(),
    deniedTools: new Set(),
    endedSteps: new Set(),
    stepTokens: new Map(),
    queue: [],
    interrupted: false,
    finished: false,
    done: deferred<void>(),
  }
}

/**
 * Owns per-thread prompt queues, live turns, permission prompts, and the
 * translation from Agent SDK events to Clara events.
 */
export class ClaudeRuntime {
  private readonly logger = createLogger('adapter')
  private readonly claude: ClaudeGateway
  private readonly threads: ThreadService
  private readonly bus: EventBus
  private readonly config: ClaudeConfig
  private readonly activeTurns = new Map<string, ActiveTurn>()
  /** Running subagents by thread ID. They share the parent's session. */
  private readonly subagentTurns = new Map<string, ActiveTurn>()
  private readonly sessions = new Map<string, LiveSession>()
  private readonly pending = new Map<string, PendingPermission>()
  private readonly pendingForms = new Map<string, PendingForm>()
  private readonly lastFinish = new Map<
    string,
    'stop' | 'length' | 'tool-calls' | 'content-filter' | 'error' | 'unknown'
  >()
  private readonly background: BackgroundWorkTracker
  private readonly worktrees: ThreadWorktreeTracker
  private readonly titles: ThreadTitleTracker
  private closed = false

  constructor(claude: ClaudeGateway, threads: ThreadService, bus: EventBus, config: ClaudeConfig) {
    this.claude = claude
    this.threads = threads
    this.bus = bus
    this.config = config
    this.background = new BackgroundWorkTracker((type, data) => this.emit(type, data))
    this.titles = new ThreadTitleTracker(
      (threadID) => threads.generatedTitle(threadID),
      (threadID, title) => this.emit('thread.renamed', { threadID, title })
    )
    this.worktrees = new ThreadWorktreeTracker((threadID, directory) =>
      this.emit('thread.worktree.changed', {
        threadID,
        worktree: directory ? { directory } : null,
      })
    )
  }

  private modelFor(thread: { model?: { id: string } }): string | undefined {
    return thread.model?.id ?? this.config.model ?? this.claude.defaultModel()
  }

  private permissionModeFor(thread: { mode?: { optionID?: string } }): ClaudePermissionMode {
    const id = thread.mode?.optionID
    if (
      id === 'default' ||
      id === 'acceptEdits' ||
      id === 'plan' ||
      id === 'bypassPermissions' ||
      id === 'dontAsk' ||
      id === 'auto'
    ) {
      return id
    }
    return this.config.permissionMode ?? actPermissionMode(this.config)
  }

  async prompt(threadId: string, input: PromptInput): Promise<ClaraThreadInboxUser> {
    const thread = await this.threads.get(threadId)
    const directory = thread.location.directory
    if (!directory) throw new AdapterError(400, 'invalid_request', 'The thread has no directory')
    const delivery = input.delivery ?? 'steer'
    const item: ClaraThreadInboxUser = {
      id: randomUUID(),
      threadID: threadId,
      type: 'user',
      delivery,
      payload: {
        text: input.text,
        ...(input.files ? { files: filesPayload(input.files) } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
      time: { created: Date.now() },
    }
    const model = this.modelFor(thread)
    const turnInput: TurnInput = {
      text: input.text,
      files: claudePromptFiles(input.files),
      ...(model ? { model } : {}),
      agent: thread.agent ?? this.config.agent ?? 'claude',
      permissionMode: this.permissionModeFor(thread),
      appendOnly: false,
      compact: false,
    }

    const active = this.activeTurns.get(threadId)
    if (active) {
      if (delivery === 'queue' || !active.session || active.appendOnly || active.finished) {
        active.queue.push({ item, input: turnInput })
        this.emit('thread.inbox.enqueued', { threadID: threadId, inboxID: item.id, item })
      } else {
        active.session.send({
          text: turnInput.text,
          files: turnInput.files,
          priority: 'next',
          userMessageID: String(item.id),
        })
        this.emit('thread.inbox.delivered', {
          threadID: threadId,
          inboxID: String(item.id),
          item,
        })
      }
      return item
    }

    void this.start(threadId, directory, turnInput, item)
    return item
  }

  async synthetic(threadId: string, input: SyntheticInput): Promise<ClaraThreadInboxSynthetic> {
    const thread = await this.threads.get(threadId)
    const directory = thread.location.directory
    if (!directory) throw new AdapterError(400, 'invalid_request', 'The thread has no directory')
    const delivery = input.delivery ?? 'steer'
    const item: ClaraThreadInboxSynthetic = {
      id: randomUUID(),
      threadID: threadId,
      type: 'synthetic',
      delivery,
      payload: {
        text: input.text,
        ...(input.description ? { description: input.description } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
      time: { created: Date.now() },
    }
    const model = this.modelFor(thread)
    const turnInput: TurnInput = {
      text: input.text,
      files: [],
      ...(model ? { model } : {}),
      agent: thread.agent ?? this.config.agent ?? 'claude',
      permissionMode: this.permissionModeFor(thread),
      appendOnly: input.resume === false,
      compact: false,
    }
    const active = this.activeTurns.get(threadId)
    if (active) {
      if (
        turnInput.appendOnly ||
        delivery === 'queue' ||
        !active.session ||
        active.appendOnly ||
        active.finished
      ) {
        active.queue.push({ item, input: turnInput })
        this.emit('thread.inbox.enqueued', { threadID: threadId, inboxID: item.id, item })
      } else {
        active.session.send({
          text: turnInput.text,
          priority: 'next',
          userMessageID: String(item.id),
        })
        this.emit('thread.inbox.delivered', {
          threadID: threadId,
          inboxID: String(item.id),
          item,
        })
        this.noteSynthetic(threadId, active.directory, item)
      }
    } else {
      void this.start(threadId, directory, turnInput, item)
    }
    return item
  }

  async compact(threadId: string, input: CompactInput): Promise<ClaraThreadInboxCompaction> {
    const thread = await this.threads.get(threadId)
    const directory = thread.location.directory
    if (!directory) throw new AdapterError(400, 'invalid_request', 'The thread has no directory')
    const delivery = input.delivery ?? 'queue'
    const item: ClaraThreadInboxCompaction = {
      id: randomUUID(),
      threadID: threadId,
      type: 'compaction',
      delivery,
      payload: {},
      time: { created: Date.now() },
    }
    const model = this.modelFor(thread)
    const turnInput: TurnInput = {
      text: '/compact',
      files: [],
      ...(model ? { model } : {}),
      agent: thread.agent ?? this.config.agent ?? 'claude',
      permissionMode: this.permissionModeFor(thread),
      appendOnly: false,
      compact: true,
    }
    const active = this.activeTurns.get(threadId)
    if (active) {
      active.queue.push({ item, input: turnInput })
      this.emit('thread.inbox.enqueued', { threadID: threadId, inboxID: item.id, item })
    } else {
      void this.start(threadId, directory, turnInput, item)
    }
    return item
  }

  async command(threadId: string, input: CommandInput): Promise<void> {
    const args = input.text?.trim()
    const command = { name: input.name, ...(args ? { arguments: args } : {}) }
    await this.prompt(threadId, {
      text: commandText(command),
      metadata: { command },
      ...(input.files ? { files: input.files } : {}),
      ...(input.delivery ? { delivery: input.delivery } : {}),
    })
  }

  async interrupt(threadId: string): Promise<{ interrupted: boolean }> {
    const subagent = parseSubagentThreadID(threadId)
    if (subagent) {
      const live = this.sessions.get(subagent.sessionId)
      if (!live || !this.subagentTurns.has(threadId)) return { interrupted: false }
      // Claude Code reports the stop as a task event, which ends the run.
      await live.session.stopTask(subagent.agentID)
      return { interrupted: true }
    }
    const active = this.activeTurns.get(threadId)
    if (!active?.session) return { interrupted: false }
    active.interrupted = true
    await active.session.interrupt()
    return { interrupted: true }
  }

  async setModel(threadId: string, model: ClaraModelRef): Promise<void> {
    const thread = await this.threads.get(threadId)
    const directory = thread.location.directory
    if (!directory) throw new AdapterError(400, 'invalid_request', 'The thread has no directory')
    this.threads.setSelection(threadId, { directory, model })
    const live = this.sessions.get(threadId)
    if (live) {
      live.model = model.id
      await live.session.setModel(model.id)
    }
    const active = this.activeTurns.get(threadId)
    if (active) {
      active.model = model.id
      for (const queued of active.queue) queued.input.model = model.id
    }
    this.emit('thread.model.selected', {
      threadID: threadId,
      model,
      ...(thread.model ? { previous: thread.model } : {}),
    })
  }

  async setAgent(threadId: string, agent: string): Promise<void> {
    const thread = await this.threads.get(threadId)
    const directory = thread.location.directory
    if (!directory) throw new AdapterError(400, 'invalid_request', 'The thread has no directory')
    this.threads.setSelection(threadId, { directory, agent })
    const active = this.activeTurns.get(threadId)
    if (active) {
      for (const queued of active.queue) queued.input.agent = agent
    } else {
      const live = this.sessions.get(threadId)
      if (live) this.dropSession(threadId, live.session)
    }
    this.emit('thread.agent.selected', {
      threadID: threadId,
      agent,
      ...(thread.agent ? { previous: thread.agent } : {}),
    })
  }

  async modes(threadId: string): Promise<ClaraThreadModes> {
    const thread = await this.threads.get(threadId)
    return {
      current: thread.mode ?? threadModeFor(undefined, this.config),
      groupLabel: 'Permission mode',
      options: modeOptionsFor(this.config),
    }
  }

  async setMode(
    threadId: string,
    input: { mode?: 'plan' | 'act'; optionID?: string }
  ): Promise<ClaraThreadMode> {
    const thread = await this.threads.get(threadId)
    const directory = thread.location.directory
    if (!directory) throw new AdapterError(400, 'invalid_request', 'The thread has no directory')
    const permissionMode = permissionModeFor(input, this.config)
    this.threads.setSelection(threadId, { directory, permissionMode })
    const live = this.sessions.get(threadId)
    if (live) {
      live.permissionMode = permissionMode
      await live.session.setPermissionMode(permissionMode)
    }
    const active = this.activeTurns.get(threadId)
    if (active) {
      active.permissionMode = permissionMode
      for (const queued of active.queue) queued.input.permissionMode = permissionMode
    }
    const mode = threadModeFor(permissionMode, this.config)
    this.emit('thread.mode.selected', { threadID: threadId, mode })
    return mode
  }

  /** A mode reported by the harness wins over the last requested mode. */
  private observedPermissionMode(threadId: string, mode: ClaudePermissionMode): void {
    const live = this.sessions.get(threadId)
    if (live) live.permissionMode = mode
    const active = this.activeTurns.get(threadId)
    if (active) {
      if (active.permissionMode === mode) return
      active.permissionMode = mode
      for (const queued of active.queue) queued.input.permissionMode = mode
    }
    const directory = active?.directory ?? live?.directory
    if (!directory) return
    this.threads.setSelection(threadId, { directory, permissionMode: mode })
    this.emit('thread.mode.selected', {
      threadID: threadId,
      mode: threadModeFor(mode, this.config),
    })
  }

  activeThreads(): Record<string, { type: 'running' }> {
    const result: Record<string, { type: 'running' }> = {}
    for (const active of this.activeTurns.values()) {
      if (!active.appendOnly) result[active.threadId] = { type: 'running' }
    }
    for (const threadId of this.subagentTurns.keys()) result[threadId] = { type: 'running' }
    return result
  }

  /** Running background work across every thread, for hub snapshots. */
  backgroundWork(): ClaraThreadBackgroundWork[] {
    return this.background.list()
  }

  /**
   * Request the harness stop one background task. The task stays listed until
   * the stop succeeds, then ends immediately while the task event catches up.
   */
  async stopBackground(threadId: string, workId: string): Promise<{ stopped: boolean }> {
    const live = this.sessions.get(threadId)
    if (!live || !this.background.has(threadId, workId)) return { stopped: false }
    try {
      await live.session.stopTask(workId)
    } catch {
      return { stopped: false }
    }
    this.background.stop(threadId, workId)
    return { stopped: true }
  }

  inbox(threadId: string): ClaraThreadInboxInfo[] {
    return this.activeTurns.get(threadId)?.queue.map((entry) => entry.item) ?? []
  }

  cancelInbox(threadId: string, inboxID: string): void {
    const active = this.activeTurns.get(threadId)
    if (!active) return
    const index = active.queue.findIndex((entry) => entry.item.id === inboxID)
    if (index < 0) return
    active.queue.splice(index, 1)
    this.emit('thread.inbox.cancelled', { threadID: threadId, inboxID })
  }

  permissions(directory?: string): ClaraPermissionRequest[] {
    const requests: ClaraPermissionRequest[] = []
    for (const pending of this.pending.values()) {
      if (directory && pending.directory !== directory) continue
      requests.push(pending.request)
    }
    return requests
  }

  async replyPermission(
    threadId: string,
    requestID: string,
    decision: 'once' | 'always' | 'reject',
    message?: string
  ): Promise<void> {
    const pending = this.pending.get(requestID)
    if (!pending || pending.threadId !== threadId) {
      throw new AdapterError(404, 'PermissionNotFoundError', 'That permission request is gone')
    }
    this.pending.delete(requestID)
    this.emit('permission.replied', {
      threadID: threadId,
      requestID,
      reply: decision,
    })
    if (decision === 'reject') {
      pending.resolve({ behavior: 'deny', message: message ?? 'The user rejected the action' })
      return
    }
    // "Always" applies Claude Code's own suggestions as the CLI's "don't ask
    // again" does. Most arrive scoped to the session (for example a switch to
    // acceptEdits), so keep every scope rather than only local settings.
    const permissions: PermissionUpdate[] = decision === 'always' ? [...pending.updates] : []
    // Without a named mode, a thread that started in Plan falls back to Claude
    // Code's default mode and asks about routine calls. Approval means Act.
    if (pending.request.action === 'ExitPlanMode') {
      permissions.push({
        type: 'setMode',
        mode: actPermissionMode(this.config),
        destination: 'session',
      })
    }
    pending.resolve({
      behavior: 'allow',
      updatedInput: pending.input,
      ...(permissions.length > 0 ? { updatedPermissions: permissions } : {}),
    })
  }

  forms(threadId: string): ClaraForm[] {
    return [...this.pendingForms.values()]
      .filter((pending) => pending.threadId === threadId)
      .map((pending) => pending.form)
  }

  async replyForm(
    threadId: string,
    formID: string,
    answer: Record<string, ClaraFormValue>
  ): Promise<void> {
    const pending = this.pendingForms.get(formID)
    if (!pending || pending.threadId !== threadId) {
      throw new AdapterError(404, 'FormNotFoundError', 'That question is no longer waiting')
    }
    this.pendingForms.delete(formID)
    this.emit('form.replied', { id: formID, threadID: threadId, answer })
    const answers: Record<string, string | string[]> = {}
    for (let index = 0; index < pending.questions.length; index += 1) {
      const question = pending.questions[index]
      if (!question) continue
      const value = answer[`q${index}`]
      if (value === undefined) continue
      answers[question.question] = question.multiSelect
        ? Array.isArray(value)
          ? value
          : [String(value)]
        : Array.isArray(value)
          ? value.join(', ')
          : String(value)
    }
    pending.resolve({
      behavior: 'allow',
      updatedInput: { questions: pending.questions, answers },
    })
  }

  async cancelForm(threadId: string, formID: string): Promise<void> {
    const pending = this.pendingForms.get(formID)
    if (!pending || pending.threadId !== threadId) {
      throw new AdapterError(404, 'FormNotFoundError', 'That question is no longer waiting')
    }
    this.pendingForms.delete(formID)
    this.emit('form.cancelled', { id: formID, threadID: threadId })
    pending.resolve({ behavior: 'deny', message: 'The user dismissed the question' })
  }

  close(): void {
    this.closed = true
    this.titles.close()
    for (const pending of this.pendingForms.values()) {
      pending.resolve({ behavior: 'deny', message: 'The adapter is shutting down' })
    }
    this.pendingForms.clear()
    for (const pending of this.pending.values()) {
      pending.resolve({ behavior: 'deny', message: 'The adapter is shutting down' })
    }
    this.pending.clear()
    const active = [...this.activeTurns.values()]
    this.activeTurns.clear()
    const sessions = [...this.sessions.entries()]
    this.sessions.clear()
    for (const [threadId, live] of sessions) {
      this.clearIdleTimer(live)
      live.session.close()
      this.endWork(threadId)
    }
    for (const turn of active) {
      turn.finished = true
      turn.done.resolve()
    }
  }

  /** Stop a live session when its thread is deleted. */
  closeThread(threadId: string): void {
    this.titles.forget(threadId)
    const live = this.sessions.get(threadId)
    if (live) this.dropSession(threadId, live.session)
    const active = this.activeTurns.get(threadId)
    if (!active || active.finished) return
    active.queue.length = 0
    this.fail(active, new Error('The thread was deleted'))
  }

  /** A moved thread keeps its live turn, then reopens in the new directory. */
  invalidateThread(threadId: string): void {
    if (this.activeTurns.has(threadId)) return
    const live = this.sessions.get(threadId)
    if (live) this.dropSession(threadId, live.session)
  }

  private clearIdleTimer(live: LiveSession): void {
    if (!live.idleTimer) return
    clearTimeout(live.idleTimer)
    live.idleTimer = undefined
  }

  private scheduleIdle(threadId: string, live: LiveSession): void {
    this.clearIdleTimer(live)
    const configured = this.config.idleTimeoutMinutes
    const minutes =
      configured !== undefined && Number.isFinite(configured) ? Math.max(1, configured) : 15
    const timer = setTimeout(() => {
      if (this.sessions.get(threadId) !== live) return
      if (this.activeTurns.has(threadId)) return
      // Closing the session would kill work Claude Code still runs.
      if (this.background.running(threadId)) {
        this.scheduleIdle(threadId, live)
        return
      }
      this.dropSession(threadId, live.session)
    }, minutes * 60_000)
    timer.unref?.()
    live.idleTimer = timer
  }

  private dropSession(threadId: string, session: ClaudeSession): void {
    const live = this.sessions.get(threadId)
    if (!live || live.session !== session) return
    this.clearIdleTimer(live)
    this.sessions.delete(threadId)
    session.close()
    this.endWork(threadId)
  }

  private handleSessionExit(threadId: string, session: ClaudeSession): void {
    const live = this.sessions.get(threadId)
    if (!live || live.session !== session) return
    this.clearIdleTimer(live)
    this.sessions.delete(threadId)
    this.endWork(threadId)
    const active = this.activeTurns.get(threadId)
    if (active && !active.finished && !active.appendOnly && !this.closed) {
      this.fail(active, new Error('Claude Code session ended'))
    }
  }

  private async ensureSession(
    threadId: string,
    directory: string,
    input: TurnInput
  ): Promise<LiveSession> {
    const existing = this.sessions.get(threadId)
    if (existing) {
      if (existing.directory === directory && existing.agent === input.agent) {
        this.clearIdleTimer(existing)
        return existing
      }
      this.dropSession(threadId, existing.session)
    }

    const tasks = await this.threads.taskList(threadId, directory)
    const state: { session?: ClaudeSession; exited: boolean } = { exited: false }
    const session = await this.claude.openSession({
      sessionId: threadId,
      directory,
      ...(input.model ? { model: input.model } : {}),
      agent: input.agent,
      ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
      onEvent: (event) => this.onEventFor(threadId, event),
      onPermission: (request) => this.onPermissionFor(threadId, request),
      onPermissionMode: (mode) => this.observedPermissionMode(threadId, mode),
      onStderr: (chunk) => {
        this.logger.debug(chunk.trimEnd())
      },
      onExit: () => {
        state.exited = true
        if (state.session) this.handleSessionExit(threadId, state.session)
      },
    })
    state.session = session
    if (state.exited) {
      session.close()
      throw new AdapterError(500, 'claude_error', 'Claude Code ended before the prompt started')
    }
    const live: LiveSession = {
      session,
      directory,
      tasks,
      agent: input.agent,
      ...(input.model ? { model: input.model } : {}),
      ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
    }
    this.sessions.set(threadId, live)
    return live
  }

  private onEventFor(threadId: string, event: ClaudeTurnEvent): void {
    if (isTaskEvent(event)) {
      this.background.apply(threadId, event)
      this.onSubagentTask(threadId, event)
      return
    }
    if (event.type === 'subagent') {
      this.onSubagentEvent(threadId, event)
      return
    }
    this.noteTools(threadId, event)
    let active = this.activeTurns.get(threadId)
    // Claude Code starts a turn on its own when background work reports back.
    if (!active && opensTurn(event)) active = this.adoptTurn(threadId)
    if (!active) return
    this.onEvent(active, event)
  }

  /** The Claude Code process ended, and its tasks and subagents with it. */
  private endWork(threadId: string): void {
    this.background.endThread(threadId)
    for (const id of this.subagentsOf(threadId)) this.endSubagent(id, 'stopped')
  }

  private subagentsOf(sessionId: string): string[] {
    return [...this.subagentTurns.keys()].filter(
      (id) => parseSubagentThreadID(id)?.sessionId === sessionId
    )
  }

  /** Follow the task frames of a subagent as the execution of its thread. */
  private onSubagentTask(sessionId: string, event: ClaudeTaskEvent): void {
    if (event.type === 'tasks-changed') {
      // An ended task leaves this list after its own end frames, so a run
      // still open here only missed them.
      const live = new Set(event.tasks.map((task) => task.taskID))
      for (const id of this.subagentsOf(sessionId)) {
        const run = this.threads.subagentRun(id)
        if (run?.backgrounded && !live.has(run.agentID)) this.endSubagent(id, 'completed')
      }
      return
    }

    const threadId = subagentThreadID(sessionId, event.taskID)
    switch (event.type) {
      case 'task-started':
        // A backgrounded main session is a local agent task too.
        if (event.taskType !== 'local_agent' || event.subagentType === 'main-session') return
        if (!parseSubagentThreadID(threadId)) return
        this.startSubagent(sessionId, event)
        return
      case 'task-updated': {
        const run = this.threads.subagentRun(threadId)
        if (run && event.backgrounded === true) run.backgrounded = true
        if (event.status === 'completed' || event.status === 'failed') {
          this.endSubagent(threadId, event.status, event.error)
        } else if (event.status === 'killed') {
          this.endSubagent(threadId, 'stopped')
        }
        return
      }
      case 'task-ended':
        this.endSubagent(threadId, event.status, event.summary)
        return
      case 'task-progress':
        return
    }
  }

  private startSubagent(
    sessionId: string,
    event: Extract<ClaudeTaskEvent, { type: 'task-started' }>
  ): void {
    if (this.subagentTurns.has(subagentThreadID(sessionId, event.taskID))) return
    const live = this.sessions.get(sessionId)
    if (!live || this.closed) return
    const now = Date.now()
    // Claude Code can name a parent it no longer tracks; treat that as none.
    const parentAgentID =
      event.parentTaskID &&
      this.threads.subagentRun(subagentThreadID(sessionId, event.parentTaskID))
        ? event.parentTaskID
        : undefined
    const threadId = this.threads.startSubagent(
      {
        sessionId,
        agentID: event.taskID,
        ...(parentAgentID ? { parentAgentID } : {}),
        ...(event.toolUseID ? { toolUseID: event.toolUseID } : {}),
        ...(event.subagentType ? { agent: event.subagentType } : {}),
        ...(event.description ? { title: event.description } : {}),
        backgrounded: event.backgrounded === true,
        createdAt: now,
        updatedAt: now,
      },
      live.directory
    )
    this.subagentTurns.set(
      threadId,
      newTurn({
        threadId,
        directory: live.directory,
        provider: this.claude.provider(),
        agent: event.subagentType ?? 'claude',
        appendOnly: false,
        compact: false,
        session: live.session,
      })
    )
    this.emit('thread.execution.started', { threadID: threadId })
    this.emit('thread.status', { threadID: threadId, status: { type: 'busy' } })
  }

  private onSubagentEvent(
    sessionId: string,
    message: Extract<ClaudeTurnEvent, { type: 'subagent' }>
  ): void {
    const threadId = message.agentID
      ? subagentThreadID(sessionId, message.agentID)
      : this.subagentsOf(sessionId).find(
          (id) => this.threads.subagentRun(id)?.toolUseID === message.toolUseID
        )
    const turn = threadId ? this.subagentTurns.get(threadId) : undefined
    if (!turn) return
    const run = this.threads.subagentRun(turn.threadId)
    if (run) run.updatedAt = Date.now()
    const { event } = message
    if (event.type === 'tool-result') {
      this.toolResult(turn, event.toolID, event.content, event.isError)
      return
    }
    if (event.type !== 'assistant') return
    // Name the shells a subagent leaves running, as for the main agent.
    for (const block of event.content) {
      if (block.type !== 'tool_use') continue
      this.background.noteTool(sessionId, block.id, {
        name: block.name,
        input: block.input,
        assistantMessageID: event.assistantMessageID,
      })
    }
    // Each completed block arrives alone, so continue the response's ordinals.
    this.assistant(turn, event, turn.nextOrdinal.get(event.assistantMessageID) ?? 0)
  }

  private endSubagent(
    threadId: string,
    status: 'completed' | 'failed' | 'stopped',
    detail?: string
  ): void {
    const turn = this.subagentTurns.get(threadId)
    if (!turn) return
    this.subagentTurns.delete(threadId)
    turn.finished = true
    if (turn.assistantMessageID && !turn.endedSteps.has(turn.assistantMessageID)) {
      this.emit('thread.step.ended', {
        threadID: threadId,
        assistantMessageID: turn.assistantMessageID,
        finish: status === 'failed' ? 'error' : (this.lastFinish.get(threadId) ?? 'stop'),
        cost: 0,
        tokens: turn.stepTokens.get(turn.assistantMessageID) ?? emptyTokens(),
      })
    }
    this.lastFinish.delete(threadId)
    this.cancelPermissions(turn)
    const run = this.threads.subagentRun(threadId)
    if (run) {
      run.updatedAt = Date.now()
      run.outcome =
        status === 'completed' ? 'succeeded' : status === 'failed' ? 'failed' : 'interrupted'
    }
    if (status === 'completed') {
      this.emit('thread.execution.succeeded', { threadID: threadId })
    } else if (status === 'failed') {
      this.emit('thread.execution.failed', {
        threadID: threadId,
        error: { type: 'claude_error', message: detail || 'The sub-agent failed' },
      })
    } else {
      this.emit('thread.execution.interrupted', { threadID: threadId, reason: 'user' })
    }
    this.emit('thread.idle', { threadID: threadId })
    this.emit('thread.status', { threadID: threadId, status: { type: 'idle' } })
    turn.done.resolve()
    if (run) this.endForegroundSubagents(run.sessionId, run.agentID, status)
  }

  /**
   * A foreground subagent blocks whoever launched it, so it cannot outlive
   * that run. Close any whose end frame never came.
   */
  private endForegroundSubagents(
    sessionId: string,
    parentAgentID: string | undefined,
    status: 'completed' | 'failed' | 'stopped'
  ): void {
    for (const id of this.subagentsOf(sessionId)) {
      const run = this.threads.subagentRun(id)
      if (!run || run.backgrounded || run.parentAgentID !== parentAgentID) continue
      this.endSubagent(id, status)
    }
  }

  private noteTools(threadId: string, event: ClaudeTurnEvent): void {
    const tasks = this.sessions.get(threadId)?.tasks
    if (event.type === 'tool-input-started') {
      this.background.noteTool(threadId, event.toolID, {
        name: event.name,
        assistantMessageID: event.assistantMessageID,
      })
    } else if (event.type === 'tool-called') {
      tasks?.called(event.toolID, event.name, event.input)
      this.background.noteTool(threadId, event.toolID, {
        input: event.input,
        assistantMessageID: event.assistantMessageID,
      })
    } else if (event.type === 'assistant') {
      for (const block of event.content) {
        if (block.type !== 'tool_use') continue
        tasks?.called(block.id, block.name, block.input)
        this.background.noteTool(threadId, block.id, {
          name: block.name,
          input: block.input,
          assistantMessageID: event.assistantMessageID,
        })
      }
    }
  }

  /**
   * Open a turn for output that no prompt started, such as the reply Claude
   * Code runs when background work finishes while the thread is idle.
   */
  private adoptTurn(threadId: string): ActiveTurn | undefined {
    const live = this.sessions.get(threadId)
    if (!live || this.closed) return undefined
    const active = newTurn({
      threadId,
      directory: live.directory,
      ...(live.model ? { model: live.model } : {}),
      provider: this.claude.provider(),
      agent: live.agent,
      ...(live.permissionMode ? { permissionMode: live.permissionMode } : {}),
      appendOnly: false,
      compact: false,
      session: live.session,
    })
    this.activeTurns.set(threadId, active)
    this.clearIdleTimer(live)
    this.emit('thread.execution.started', { threadID: threadId })
    this.emit('thread.status', { threadID: threadId, status: { type: 'busy' } })
    void active.done.promise.then(() => this.afterTurn(threadId, active, live.directory))
    return active
  }

  private onPermissionFor(
    threadId: string,
    request: ClaudePermissionRequest
  ): Promise<ClaudePermissionDecision> {
    const active = this.activeTurns.get(threadId)
    const subagentID = request.agentID ? subagentThreadID(threadId, request.agentID) : undefined
    const subagent = subagentID ? this.subagentTurns.get(subagentID) : undefined
    // A foreground subagent holds up the parent's run, so ask there. One in the
    // background outlives that run and asks in its own thread.
    if (
      subagent &&
      (!active || active.finished || this.threads.subagentRun(subagent.threadId)?.backgrounded)
    ) {
      return this.onPermission(subagent, request)
    }
    if (!active || active.finished) {
      return Promise.resolve({
        behavior: 'deny',
        message: 'The run ended before the request was answered',
      })
    }
    return this.onPermission(active, request)
  }

  /** Keep the labels of a delivered synthetic input and announce it. */
  private noteSynthetic(
    threadId: string,
    directory: string,
    item: ClaraThreadInboxSynthetic
  ): void {
    const { text, description, metadata } = item.payload
    const record = {
      ...(description ? { description } : {}),
      ...(metadata ? { metadata } : {}),
    }
    // An empty record still marks the entry as synthetic in history.
    this.threads.recordSynthetic(threadId, { id: String(item.id), directory, record })
    this.emit('thread.synthetic', { threadID: threadId, text, ...record })
  }

  private async start(
    threadId: string,
    directory: string,
    input: TurnInput,
    item: ClaraThreadInboxInfo
  ): Promise<void> {
    const active = newTurn({
      threadId,
      directory,
      ...(input.model ? { model: input.model } : {}),
      provider: this.claude.provider(),
      agent: input.agent,
      permissionMode: input.permissionMode,
      appendOnly: input.appendOnly,
      compact: input.compact,
    })
    this.activeTurns.set(threadId, active)

    if (!active.appendOnly) {
      this.emit('thread.execution.started', { threadID: threadId })
      this.emit('thread.status', { threadID: threadId, status: { type: 'busy' } })
    }
    this.emit('thread.inbox.delivered', {
      threadID: threadId,
      inboxID: String(item.id),
      item,
    })
    if (item.type === 'synthetic') this.noteSynthetic(threadId, directory, item)
    if (active.compact) {
      this.emit('thread.compaction.started', { threadID: threadId, reason: 'manual' })
    }

    let live: LiveSession | undefined
    try {
      live = await this.ensureSession(threadId, directory, input)
      if (active.finished) {
        if (this.sessions.get(threadId) === live) this.dropSession(threadId, live.session)
      } else {
        active.session = live.session
        if (active.model && live.model !== active.model) {
          await live.session.setModel(active.model)
          live.model = active.model
        }
        if (active.permissionMode && live.permissionMode !== active.permissionMode) {
          await live.session.setPermissionMode(active.permissionMode)
          live.permissionMode = active.permissionMode
        }
        if (active.finished) {
          if (this.sessions.get(threadId) === live) this.dropSession(threadId, live.session)
        } else {
          this.clearIdleTimer(live)
          live.session.send({
            text: input.text,
            ...(input.files.length > 0 ? { files: input.files } : {}),
            ...(input.appendOnly ? { appendOnly: true } : {}),
            ...(item.type !== 'compaction' ? { userMessageID: String(item.id) } : {}),
          })
          this.threads.markStarted(threadId)
          if (!active.appendOnly) this.titles.start(threadId)
          if (active.appendOnly) {
            const timer = setTimeout(() => {
              if (active.finished) return
              active.finished = true
              active.done.resolve()
            }, 750)
            timer.unref?.()
          }
        }
      }
    } catch (cause) {
      if (live && this.sessions.get(threadId) === live) {
        this.dropSession(threadId, live.session)
      }
      this.fail(active, cause)
    }

    await active.done.promise
    this.afterTurn(threadId, active, directory)
  }

  /** Release a finished turn, then start the next queued prompt or arm the idle timer. */
  private afterTurn(threadId: string, active: ActiveTurn, directory: string): void {
    if (this.activeTurns.get(threadId) === active) this.activeTurns.delete(threadId)
    this.lastFinish.delete(threadId)
    this.cancelPermissions(active)
    this.titles.finish(threadId)
    this.worktrees.check(threadId, directory)
    // The SDK's maxTurns and maxBudgetUsd counters span one query process, so
    // reopen between prompts when a per-prompt cap is configured. Background
    // work dies with the process, so wait until it has finished.
    if (
      !active.appendOnly &&
      (this.config.maxTurns || this.config.maxBudgetUsd) &&
      !this.background.running(threadId)
    ) {
      const capped = this.sessions.get(threadId)
      if (capped) this.dropSession(threadId, capped.session)
    }
    const next = this.closed ? undefined : active.queue.shift()
    if (next) {
      const nextDirectory = this.threads.directoryFor(threadId) ?? directory
      void this.start(threadId, nextDirectory, next.input, next.item)
    } else {
      const current = this.sessions.get(threadId)
      if (current) this.scheduleIdle(threadId, current)
    }
  }

  private onEvent(active: ActiveTurn, event: ClaudeTurnEvent): void {
    if (event.type === 'result') {
      this.finish(active, event)
      return
    }
    if (active.finished || active.appendOnly) return

    switch (event.type) {
      case 'init':
        active.model = event.model
        active.provider = event.provider
        this.threads.noteTools(active.threadId, event.tools)
        return
      case 'message-start':
        active.streamed.add(event.assistantMessageID)
        this.startStep(active, event.assistantMessageID, event.model)
        return
      case 'text-started':
        active.streamed.add(event.assistantMessageID)
        this.emit('thread.text.started', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal: this.ordinalFor(active, event.assistantMessageID, event.ordinal),
        })
        return
      case 'text-delta':
        this.emit('thread.text.delta', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal: this.ordinalFor(active, event.assistantMessageID, event.ordinal),
          delta: event.delta,
        })
        return
      case 'text-ended':
        this.emit('thread.text.ended', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal: this.ordinalFor(active, event.assistantMessageID, event.ordinal),
          text: event.text ?? '',
        })
        return
      case 'reasoning-started':
        active.streamed.add(event.assistantMessageID)
        this.emit('thread.reasoning.started', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal: this.ordinalFor(active, event.assistantMessageID, event.ordinal),
        })
        return
      case 'reasoning-delta':
        this.emit('thread.reasoning.delta', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal: this.ordinalFor(active, event.assistantMessageID, event.ordinal),
          delta: event.delta,
        })
        return
      case 'reasoning-ended':
        this.emit('thread.reasoning.ended', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal: this.ordinalFor(active, event.assistantMessageID, event.ordinal),
          text: event.text ?? '',
        })
        return
      case 'tool-input-started': {
        active.streamed.add(event.assistantMessageID)
        this.startStep(active, event.assistantMessageID, active.model ?? 'default')
        const ordinal = this.ordinalFor(active, event.assistantMessageID, event.index)
        active.toolOwners.set(event.toolID, {
          assistantMessageID: event.assistantMessageID,
          ordinal,
        })
        this.emit('thread.tool.input.started', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          id: event.toolID,
          name: event.name,
        })
        return
      }
      case 'tool-input-delta':
        this.emit('thread.tool.input.delta', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          id: event.toolID,
          delta: event.delta,
        })
        return
      case 'tool-input-ended':
        this.emit('thread.tool.input.ended', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          id: event.toolID,
          text: event.text,
        })
        return
      case 'tool-called':
        this.emit('thread.tool.called', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          id: event.toolID,
          name: event.name,
          input: event.input as Record<string, ClaraJsonValue>,
          executed: !active.deniedTools.has(event.toolID),
          ...(active.deniedTools.has(event.toolID)
            ? {
                native: {
                  denied: true,
                },
              }
            : {}),
        })
        return
      case 'usage':
        this.recordStepTokens(active, event.assistantMessageID, event.usage)
        return
      case 'assistant':
        this.assistant(active, event)
        return
      case 'tool-result':
        this.toolResult(active, event.toolID, event.content, event.isError)
        this.worktrees.check(active.threadId, active.directory)
        return
      case 'compact':
        this.emit('thread.compaction.ended', {
          threadID: active.threadId,
          reason: event.trigger,
          text: 'Context compacted',
        })
        return
      case 'error':
        this.fail(active, new Error(event.message))
        return
      default:
        return
    }
  }

  /**
   * Merge usage for one response. Stream frames and the per-block assistant
   * messages report the same response at different points, and partial
   * messages can carry a stale output count, so keep the largest value seen.
   */
  private recordStepTokens(
    active: ActiveTurn,
    assistantMessageID: string,
    usage: ClaudeUsage
  ): void {
    const next = claraTokens(usage)
    const current = active.stepTokens.get(assistantMessageID)
    if (!current) {
      if (hasTokens(next)) active.stepTokens.set(assistantMessageID, next)
      return
    }
    active.stepTokens.set(assistantMessageID, {
      input: Math.max(current.input, next.input),
      output: Math.max(current.output, next.output),
      reasoning: Math.max(current.reasoning, next.reasoning),
      cache: {
        read: Math.max(current.cache.read, next.cache.read),
        write: Math.max(current.cache.write, next.cache.write),
      },
    })
  }

  private startStep(active: ActiveTurn, assistantMessageID: string, model: string): void {
    if (active.assistantMessageID === assistantMessageID) return
    if (active.assistantMessageID && !active.endedSteps.has(active.assistantMessageID)) {
      this.emit('thread.step.ended', {
        threadID: active.threadId,
        assistantMessageID: active.assistantMessageID,
        finish: 'tool-calls',
        cost: 0,
        tokens: active.stepTokens.get(active.assistantMessageID) ?? emptyTokens(),
      })
      active.endedSteps.add(active.assistantMessageID)
    }
    active.assistantMessageID = assistantMessageID
    this.emit('thread.step.started', {
      threadID: active.threadId,
      assistantMessageID,
      agent: active.agent,
      model: { id: model, providerID: active.provider.id },
      started: Date.now(),
    })
  }

  private assistant(
    active: ActiveTurn,
    event: Extract<ClaudeTurnEvent, { type: 'assistant' }>,
    firstIndex = 0
  ): void {
    this.startStep(active, event.assistantMessageID, event.model)
    this.lastFinish.set(active.threadId, finishOf(event.stopReason))
    if (event.usage) this.recordStepTokens(active, event.assistantMessageID, event.usage)
    if (active.streamed.has(event.assistantMessageID)) return

    event.content.forEach((block, index) => {
      const ordinal = this.ordinalFor(active, event.assistantMessageID, firstIndex + index)
      if (block.type === 'text') {
        this.emit('thread.text.started', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal,
        })
        this.emit('thread.text.ended', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal,
          text: block.text,
        })
      } else if (block.type === 'thinking') {
        this.emit('thread.reasoning.started', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal,
        })
        this.emit('thread.reasoning.ended', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          ordinal,
          text: block.text,
        })
      } else {
        active.toolOwners.set(block.id, {
          assistantMessageID: event.assistantMessageID,
          ordinal,
        })
        this.emit('thread.tool.input.started', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          id: block.id,
          name: block.name,
        })
        this.emit('thread.tool.input.ended', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          id: block.id,
          text: JSON.stringify(block.input),
        })
        this.emit('thread.tool.called', {
          threadID: active.threadId,
          assistantMessageID: event.assistantMessageID,
          id: block.id,
          name: block.name,
          input: block.input as Record<string, ClaraJsonValue>,
          executed: !active.deniedTools.has(block.id),
        })
      }
    })
  }

  private toolResult(active: ActiveTurn, toolID: string, content: string, isError: boolean): void {
    const owner = active.toolOwners.get(toolID)
    if (!owner) return
    const text = truncate(content)
    if (isError) {
      this.emit('thread.tool.failed', {
        threadID: active.threadId,
        assistantMessageID: owner.assistantMessageID,
        id: toolID,
        error: { type: 'tool_error', message: text || 'The tool failed' },
        ...(text ? { content: [{ type: 'text' as const, text }] } : {}),
        executed: true,
      })
    } else {
      const plan = this.sessions.get(active.threadId)?.tasks.completed(toolID, content)
      this.emit('thread.tool.success', {
        threadID: active.threadId,
        assistantMessageID: owner.assistantMessageID,
        id: toolID,
        content: [{ type: 'text' as const, text }],
        ...(plan ? { metadata: planMetadata(plan) } : {}),
        executed: true,
      })
    }
  }

  private async onPermission(
    active: ActiveTurn,
    request: ClaudePermissionRequest
  ): Promise<ClaudePermissionDecision> {
    if (request.toolName === 'AskUserQuestion') {
      return this.askUserQuestion(active, request)
    }
    const owner = active.toolOwners.get(request.toolUseID)
    const updates = request.suppressAlwaysAllow
      ? []
      : (request.suggestions ?? []).filter(isPermissionUpdate)
    const claraRequest: ClaraPermissionRequest = {
      id: randomUUID(),
      threadID: active.threadId,
      action: request.toolName,
      resources: permissionResources(request.toolName, request.input),
      ...(updates.length > 0
        ? { save: updates.flatMap(permissionUpdateLabels) }
        : { alwaysAvailable: false }),
      metadata: {
        input: request.input as Record<string, ClaraJsonValue>,
        ...(request.title ? { title: request.title } : {}),
        ...(request.description ? { description: request.description } : {}),
      },
      source: {
        type: 'tool',
        messageID: owner?.assistantMessageID ?? active.assistantMessageID ?? '',
        id: request.toolUseID,
      },
      ...(request.title ? { message: request.title } : {}),
    }
    const waiting = deferred<ClaudePermissionDecision>()
    this.pending.set(claraRequest.id, {
      request: claraRequest,
      input: request.input,
      threadId: active.threadId,
      directory: active.directory,
      toolUseID: request.toolUseID,
      updates,
      resolve: waiting.resolve,
    })
    this.emit('permission.asked', claraRequest)
    // Claude Code can withdraw a request; its card would otherwise stay open.
    const withdraw = () =>
      this.withdrawPermission(claraRequest.id, 'Claude Code withdrew the request')
    if (request.signal.aborted) withdraw()
    else request.signal.addEventListener('abort', withdraw, { once: true })
    return waiting.promise
  }

  private finish(active: ActiveTurn, result: Extract<ClaudeTurnEvent, { type: 'result' }>): void {
    if (active.finished) return
    active.finished = true
    if (active.assistantMessageID && !active.endedSteps.has(active.assistantMessageID)) {
      this.emit('thread.step.ended', {
        threadID: active.threadId,
        assistantMessageID: active.assistantMessageID,
        finish:
          result.errors.length > 0 ? 'error' : (this.lastFinish.get(active.threadId) ?? 'stop'),
        cost: result.costUsd,
        // result.usage sums every API call in the turn; the step carries only
        // its own response so the context meter reflects the real window.
        tokens: active.stepTokens.get(active.assistantMessageID) ?? emptyTokens(),
      })
      active.endedSteps.add(active.assistantMessageID)
    }

    const tokens = tokensFromResult(result)
    const outcome =
      result.aborted || active.interrupted
        ? 'interrupted'
        : result.subtype === 'success' && result.errors.length === 0
          ? 'succeeded'
          : 'failed'
    this.endForegroundSubagents(
      active.threadId,
      undefined,
      outcome === 'succeeded' ? 'completed' : 'stopped'
    )
    const error = result.errors.join('\n') || `Claude Code stopped: ${result.subtype}`
    const recorded = this.threads.recordTurn(active.threadId, {
      directory: active.directory,
      costUsd: result.costUsd,
      tokens,
      outcome,
      started: true,
      ...(active.model ? { model: active.model } : {}),
      providerID: active.provider.id,
      agent: active.agent,
      ...(outcome === 'failed' ? { error } : {}),
    })
    this.emit('thread.usage.updated', {
      threadID: active.threadId,
      cost: recorded.cost,
      tokens: recorded.tokens,
    })
    if (outcome === 'interrupted') {
      this.emit('thread.execution.interrupted', {
        threadID: active.threadId,
        reason: 'user',
      })
    } else if (outcome === 'failed') {
      this.emit('thread.execution.failed', {
        threadID: active.threadId,
        error: { type: result.subtype, message: error },
      })
    } else {
      this.emit('thread.execution.succeeded', { threadID: active.threadId })
    }
    this.emit('thread.idle', { threadID: active.threadId })
    this.emit('thread.status', { threadID: active.threadId, status: { type: 'idle' } })
    active.done.resolve()
  }

  private fail(active: ActiveTurn, cause: unknown): void {
    if (active.finished) return
    active.finished = true
    const message = cause instanceof Error ? cause.message : String(cause)
    this.endForegroundSubagents(active.threadId, undefined, 'stopped')
    if (active.assistantMessageID) {
      this.emit('thread.step.failed', {
        threadID: active.threadId,
        assistantMessageID: active.assistantMessageID,
        error: { type: 'claude_error', message },
        ...(active.stepTokens.has(active.assistantMessageID)
          ? { tokens: active.stepTokens.get(active.assistantMessageID) }
          : {}),
      })
    }
    this.threads.recordTurn(active.threadId, {
      directory: active.directory,
      costUsd: 0,
      tokens: emptyTokens(),
      outcome: 'failed',
      started: true,
      ...(active.model ? { model: active.model } : {}),
      providerID: active.provider.id,
      agent: active.agent,
      error: message,
    })
    this.emit('thread.execution.failed', {
      threadID: active.threadId,
      error: { type: 'claude_error', message },
    })
    this.emit('thread.idle', { threadID: active.threadId })
    this.emit('thread.status', { threadID: active.threadId, status: { type: 'idle' } })
    active.done.resolve()
  }

  private askUserQuestion(
    active: ActiveTurn,
    request: ClaudePermissionRequest
  ): Promise<ClaudePermissionDecision> {
    const questions = questionInputs(request.input)
    if (questions.length === 0) {
      return Promise.resolve({
        behavior: 'deny',
        message: 'Claude asked an invalid question',
      })
    }
    const formID = randomUUID()
    const fields: ClaraFormField[] = questions.map((question, index) => {
      const options = (question.options ?? []).map((option) => ({
        value: option.label,
        label: option.label,
        ...(option.description ? { description: option.description } : {}),
      }))
      if (question.multiSelect) {
        return {
          type: 'multiselect',
          key: `q${index}`,
          title: question.header ?? `Question ${index + 1}`,
          description: question.question,
          required: true,
          options,
          custom: true,
        }
      }
      return {
        type: 'string',
        key: `q${index}`,
        title: question.header ?? `Question ${index + 1}`,
        description: question.question,
        required: true,
        options,
        custom: true,
      }
    })
    const form: ClaraForm = {
      id: formID,
      threadID: active.threadId,
      title: request.title ?? 'Claude Code needs input',
      fields: fields as [ClaraFormField, ...ClaraFormField[]],
    }
    const waiting = deferred<ClaudePermissionDecision>()
    this.pendingForms.set(formID, {
      form,
      questions,
      threadId: active.threadId,
      resolve: waiting.resolve,
    })
    this.emit('form.created', { form })
    return waiting.promise
  }

  private cancelPermissions(active: ActiveTurn): void {
    for (const [id, pending] of this.pendingForms) {
      if (pending.threadId !== active.threadId) continue
      this.pendingForms.delete(id)
      this.emit('form.cancelled', { id, threadID: active.threadId })
      pending.resolve({
        behavior: 'deny',
        message: 'The run ended before the question was answered',
      })
    }
    for (const [id, pending] of this.pending) {
      if (pending.threadId !== active.threadId) continue
      this.withdrawPermission(id, 'The run ended before the request was answered')
    }
  }

  /** Close a request nobody answered and clear its card. */
  private withdrawPermission(id: string, message: string): void {
    const pending = this.pending.get(id)
    if (!pending) return
    this.pending.delete(id)
    this.emit('permission.replied', { threadID: pending.threadId, requestID: id, reply: 'reject' })
    pending.resolve({ behavior: 'deny', message })
  }

  private ordinalFor(active: ActiveTurn, assistantMessageID: string, index: number): number {
    const key = `${assistantMessageID}:${index}`
    const existing = active.ordinals.get(key)
    if (existing !== undefined) return existing
    const next = active.nextOrdinal.get(assistantMessageID) ?? 0
    active.ordinals.set(key, next)
    active.nextOrdinal.set(assistantMessageID, next + 1)
    return next
  }

  private emit<T extends ClaraEvent['type']>(
    type: T,
    data: Extract<ClaraEvent, { type: T }>['data']
  ): void {
    this.bus.publish({
      id: randomUUID(),
      type,
      created: Date.now(),
      data,
    } as Extract<ClaraEvent, { type: T }>)
  }
}

function questionInputs(input: Record<string, unknown>): QuestionInput[] {
  const questions = input.questions
  if (!Array.isArray(questions)) return []
  return questions.flatMap((question) => {
    if (!isRecord(question) || typeof question.question !== 'string') return []
    const options = Array.isArray(question.options)
      ? question.options.flatMap((option) => {
          if (!isRecord(option) || typeof option.label !== 'string') return []
          return [
            {
              label: option.label,
              ...(typeof option.description === 'string'
                ? { description: option.description }
                : {}),
            },
          ]
        })
      : []
    return [
      {
        question: question.question,
        ...(typeof question.header === 'string' ? { header: question.header } : {}),
        ...(question.multiSelect === true ? { multiSelect: true } : {}),
        ...(options.length > 0 ? { options } : {}),
      },
    ]
  })
}

function permissionResources(toolName: string, input: Record<string, unknown>): string[] {
  const candidates = [
    input.command,
    input.file_path,
    input.path,
    input.pattern,
    input.url,
    input.query,
  ]
  const found = candidates.filter(
    (value): value is string => typeof value === 'string' && value.length > 0
  )
  if (found.length > 0) return found.map((value) => truncate(value))
  return [toolName]
}

function filesPayload(files: unknown[]): NonNullable<ClaraThreadInboxUser['payload']['files']> {
  return files.flatMap((file) => {
    if (!isRecord(file)) return []
    const uri = typeof file.uri === 'string' ? file.uri : undefined
    if (!uri) return []
    return [
      {
        data: '',
        mime: typeof file.mime === 'string' ? file.mime : 'application/octet-stream',
        source: { type: 'uri' as const, uri },
        ...(typeof file.name === 'string' ? { name: file.name } : {}),
      },
    ]
  })
}

function tokensFromResult(result: Extract<ClaudeTurnEvent, { type: 'result' }>): ClaraTokenUsage {
  const models = Object.values(result.modelUsage)
  if (models.length === 0) return claraTokens(result.usage)
  return models.reduce(
    (total, model) => ({
      input: total.input + model.input,
      output: total.output + model.output,
      reasoning: total.reasoning + model.reasoning,
      cache: {
        read: total.cache.read + model.cacheRead,
        write: total.cache.write + model.cacheWrite,
      },
    }),
    emptyTokens()
  )
}

function hasTokens(tokens: ClaraTokenUsage): boolean {
  return (
    tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write > 0
  )
}

function claraTokens(usage: ClaudeUsage | undefined): ClaraTokenUsage {
  if (!usage) return emptyTokens()
  return {
    input: usage.input,
    output: usage.output,
    reasoning: usage.reasoning,
    cache: { read: usage.cacheRead, write: usage.cacheWrite },
  }
}

function finishOf(
  reason: string | undefined
): 'stop' | 'length' | 'tool-calls' | 'content-filter' | 'error' | 'unknown' {
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return 'stop'
    case 'tool_use':
    case 'pause_turn':
      return 'tool-calls'
    case 'max_tokens':
      return 'length'
    case 'refusal':
      return 'content-filter'
    default:
      return 'unknown'
  }
}

function truncate(value: string, max = 48_000): string {
  return value.length > max
    ? `${value.slice(0, max)}\n[truncated ${value.length - max} characters]`
    : value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const PERMISSION_DESTINATIONS = new Set([
  'session',
  'localSettings',
  'projectSettings',
  'userSettings',
  'cliArg',
])

type PermissionUpdate = Record<string, unknown> & { type: string; destination: string }

/** What a suggested update remembers, for the approval card. */
function permissionUpdateLabels(update: PermissionUpdate): string[] {
  if (update.type === 'setMode' && typeof update.mode === 'string') {
    const label = MODE_LABELS[update.mode as ClaudePermissionMode] ?? update.mode
    return [`${label} mode for this thread`]
  }
  if (update.type === 'addDirectories' && Array.isArray(update.directories)) {
    return update.directories.map((directory) => `Access to ${String(directory)}`)
  }
  if (Array.isArray(update.rules)) {
    return update.rules.filter(isRecord).map((rule) => {
      const content = typeof rule.ruleContent === 'string' ? `(${rule.ruleContent})` : ''
      return `${String(rule.toolName)}${content}`
    })
  }
  return []
}

function isPermissionUpdate(value: unknown): value is PermissionUpdate {
  return (
    isRecord(value) &&
    typeof value.type === 'string' &&
    typeof value.destination === 'string' &&
    PERMISSION_DESTINATIONS.has(value.destination)
  )
}

const TASK_EVENTS = new Set<ClaudeTurnEvent['type']>([
  'task-started',
  'task-updated',
  'task-progress',
  'task-ended',
  'tasks-changed',
])

function isTaskEvent(event: ClaudeTurnEvent): event is ClaudeTaskEvent {
  return TASK_EVENTS.has(event.type)
}

/** Model output that only belongs to a turn; anything else is ignored when idle. */
function opensTurn(event: ClaudeTurnEvent): boolean {
  return (
    event.type === 'message-start' ||
    event.type === 'text-started' ||
    event.type === 'reasoning-started' ||
    event.type === 'tool-input-started' ||
    event.type === 'assistant'
  )
}

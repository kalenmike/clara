import { randomUUID } from 'node:crypto'
import type {
  ClaraEvent,
  ClaraForm,
  ClaraFormValue,
  ClaraJsonValue,
  ClaraModelRef,
  ClaraPermissionRequest,
  ClaraThreadInboxCompaction,
  ClaraThreadInboxInfo,
  ClaraThreadInboxSynthetic,
  ClaraThreadInboxUser,
  ClaraThreadMode,
  ClaraThreadModes,
  ClaraTokenUsage,
} from '@clara/api-contract'
import { AdapterError, ThreadWorktreeTracker } from '@clara/adapter-runtime'
import type { AcpRequestID, AcpServerRequest } from './acp/client.ts'
import { SessionManager, type SessionHandle } from './acp/manager.ts'
import { toolInput } from './acp/tools.ts'
import { AGENT, COMPACTED, type PromptIdentity, type TranscriptChange } from './acp/transcript.ts'
import type {
  AcpContentBlock,
  AcpElicitationParams,
  AcpPermissionOption,
  AcpPermissionParams,
  AcpPromptResult,
  AcpUpdate,
} from './acp/types.ts'
import type { AntigravityConfig } from './config.ts'
import type { EventBus } from '@clara/adapter-runtime'
import { toAntigravityError } from './errors.ts'
import { toContent, toForm } from './forms.ts'
import { modeIDs, modeOptions, requestedMode, threadMode } from './mode.ts'
import { PROVIDER_ID, modelRef, optionValue } from './models.ts'
import { filesPayload, promptBlocks } from './prompt.ts'
import { hashPrompt, type StoredReply, type ThreadRecord, type ThreadStore } from './store.ts'
import type { ThreadService } from './threads.ts'
import { addTokens, emptyTokens, lastCall, toTokens } from './usage.ts'

/** How long an agent that woke itself must stay quiet before it counts as idle. */
const WAKE_QUIET_MS = 5_000

type Delivery = 'steer' | 'queue'

export type PromptInput = { text: string; files?: unknown[]; delivery?: Delivery }

export type SyntheticInput = {
  text: string
  description?: string
  metadata?: Record<string, ClaraJsonValue>
  delivery?: Delivery
}

export type CommandInput = { name: string; text?: string; files?: unknown[]; delivery?: Delivery }

type Submission = {
  item: ClaraThreadInboxInfo
  identity: PromptIdentity
  text: string
  blocks: AcpContentBlock[]
  /** A command is not echoed as a delivered prompt. */
  announce: boolean
}

type Turn = {
  handle: SessionHandle
  /** Prompts Antigravity has not answered. Steering adds one to a running turn. */
  outstanding: number
  queue: Submission[]
  compacting: boolean
  summary: string
  interrupted: boolean
  failed?: string
  stopReason?: string
  /** The assistant message being written. */
  step?: string
  totals: ClaraTokenUsage
  call?: ClaraTokenUsage
  quiet?: NodeJS.Timeout
}

type PendingPermission = {
  request: ClaraPermissionRequest
  handle: SessionHandle
  rpcID: AcpRequestID
  options: AcpPermissionOption[]
  approvalKey: string
}

type PendingForm = {
  form: ClaraForm
  handle: SessionHandle
  rpcID: AcpRequestID
  params: AcpElicitationParams
}

/** Runs prompts and translates Antigravity's live updates into Clara events. */
export class AntigravityRuntime {
  private readonly threads: ThreadService
  private readonly store: ThreadStore
  private readonly bus: EventBus
  private readonly manager: SessionManager
  private readonly worktrees: ThreadWorktreeTracker
  private readonly turns = new Map<string, Turn>()
  /** Serializes submissions, so two prompts cannot both start a turn. */
  private readonly submitting = new Map<string, Promise<unknown>>()
  private readonly pendingPermissions = new Map<string, PendingPermission>()
  private readonly pendingForms = new Map<string, PendingForm>()
  /** Antigravity offers only one-time approval, so the adapter remembers "always". */
  private readonly alwaysApproved = new Map<string, Set<string>>()

  constructor(
    config: AntigravityConfig,
    binary: string,
    threads: ThreadService,
    store: ThreadStore,
    bus: EventBus
  ) {
    this.threads = threads
    this.store = store
    this.bus = bus
    this.worktrees = new ThreadWorktreeTracker((threadID, directory) =>
      this.emit('thread.worktree.changed', {
        threadID,
        worktree: directory ? { directory } : null,
      })
    )
    this.manager = new SessionManager({
      config,
      binary,
      onUpdate: (handle, update) => this.onUpdate(handle, update),
      onRequest: (handle, request) => this.onRequest(handle, request),
      onExit: (handle) => this.onExit(handle),
    })
    threads.live = {
      busy: (threadID) => this.turns.has(threadID),
      transcript: (threadID) => this.manager.get(threadID)?.transcript,
      changed: (threadID, updated) => this.changed(threadID, updated),
      close: async (threadID) => {
        const turn = this.turns.get(threadID)
        if (turn) {
          turn.queue.length = 0
          turn.interrupted = true
          this.settle(turn)
        }
        this.alwaysApproved.delete(threadID)
        await this.manager.dispose(threadID)
      },
    }
  }

  async prompt(threadID: string, input: PromptInput): Promise<ClaraThreadInboxUser> {
    const item: ClaraThreadInboxUser = {
      ...inboxItem(threadID, input.delivery),
      type: 'user',
      payload: {
        text: input.text,
        ...(input.files ? { files: filesPayload(input.files) } : {}),
      },
    }
    await this.submit(threadID, {
      item,
      identity: { id: item.id, kind: 'user' },
      text: input.text,
      blocks: promptBlocks(input.text, input.files),
      announce: true,
    })
    return item
  }

  async synthetic(threadID: string, input: SyntheticInput): Promise<ClaraThreadInboxSynthetic> {
    const details = {
      ...(input.description ? { description: input.description } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    }
    const item: ClaraThreadInboxSynthetic = {
      ...inboxItem(threadID, input.delivery),
      type: 'synthetic',
      payload: { text: input.text, ...details },
    }
    await this.submit(threadID, {
      item,
      identity: { id: item.id, kind: 'synthetic', ...details },
      text: input.text,
      blocks: promptBlocks(input.text, undefined),
      announce: true,
    })
    return item
  }

  async command(threadID: string, input: CommandInput): Promise<void> {
    const text = `/${input.name}${input.text?.trim() ? ` ${input.text}` : ''}`
    const item: ClaraThreadInboxUser = {
      ...inboxItem(threadID, input.delivery),
      type: 'user',
      payload: { text, ...(input.files ? { files: filesPayload(input.files) } : {}) },
    }
    await this.submit(threadID, {
      item,
      identity: { id: item.id, kind: 'user' },
      text,
      blocks: promptBlocks(text, input.files),
      announce: false,
    })
  }

  async compact(
    threadID: string,
    input: { delivery?: Delivery; customInstructions?: string }
  ): Promise<ClaraThreadInboxCompaction> {
    const item: ClaraThreadInboxCompaction = {
      ...inboxItem(threadID, 'queue'),
      type: 'compaction',
      payload: {},
    }
    const text = ['/compact', input.customInstructions?.trim()].filter(Boolean).join(' ')
    await this.submit(threadID, {
      item,
      identity: { id: item.id, kind: 'user' },
      text,
      blocks: promptBlocks(text, undefined),
      announce: true,
    })
    return item
  }

  interrupt(threadID: string): { interrupted: boolean } {
    const turn = this.turns.get(threadID)
    if (!turn) return { interrupted: false }
    turn.interrupted = true
    this.cancelRequests(threadID)
    turn.handle.client.notify('session/cancel', { sessionId: threadID })
    // A turn the agent started itself has no prompt response to wait for.
    if (turn.outstanding === 0) this.settle(turn)
    return { interrupted: true }
  }

  async setModel(threadID: string, model: ClaraModelRef): Promise<void> {
    if (model.providerID !== PROVIDER_ID) {
      throw new AdapterError(400, 'invalid_request', 'Antigravity runs only its own models')
    }
    const summary = await this.threads.require(threadID)
    const previous = summary.record?.model
      ? modelRef(summary.record.model, summary.record.effort)
      : undefined
    this.store.update(threadID, summary, (record) => {
      record.model = model.id
      if (model.variant) record.effort = model.variant
      else delete record.effort
    })
    await this.applyIfOpen(threadID)
    this.emit('thread.model.selected', { threadID, model, ...(previous ? { previous } : {}) })
  }

  async modes(threadID: string): Promise<ClaraThreadModes> {
    const { record } = await this.threads.require(threadID)
    return {
      current: threadMode(record?.mode, this.threads.modes),
      groupLabel: 'Approval mode',
      options: modeOptions(this.threads.modes),
    }
  }

  async setMode(
    threadID: string,
    input: { mode?: 'plan' | 'act'; optionID?: string }
  ): Promise<ClaraThreadMode> {
    const summary = await this.threads.require(threadID)
    const selected = requestedMode(input, this.threads.modes)
    this.store.update(threadID, summary, (record) => {
      record.mode = selected
    })
    await this.applyIfOpen(threadID)
    const mode = threadMode(selected, this.threads.modes)
    this.emit('thread.mode.selected', { threadID, mode })
    return mode
  }

  activeThreads(): Record<string, { type: 'running' }> {
    return Object.fromEntries(
      [...this.turns.keys()].map((threadID) => [threadID, { type: 'running' as const }])
    )
  }

  inbox(threadID: string): ClaraThreadInboxInfo[] {
    return this.turns.get(threadID)?.queue.map((entry) => entry.item) ?? []
  }

  cancelInbox(threadID: string, inboxID: string): void {
    const queue = this.turns.get(threadID)?.queue
    const index = queue?.findIndex((entry) => entry.item.id === inboxID) ?? -1
    if (!queue || index < 0) return
    queue.splice(index, 1)
    this.emit('thread.inbox.cancelled', { threadID, inboxID })
  }

  permissions(directory?: string): ClaraPermissionRequest[] {
    return [...this.pendingPermissions.values()]
      .filter((pending) => !directory || pending.handle.cwd === directory)
      .map((pending) => pending.request)
  }

  replyPermission(
    threadID: string,
    requestID: string,
    decision: 'once' | 'always' | 'reject'
  ): void {
    const pending = this.pendingPermissions.get(requestID)
    if (pending?.request.threadID !== threadID) {
      throw new AdapterError(404, 'PermissionNotFoundError', 'That permission request is gone')
    }
    this.pendingPermissions.delete(requestID)
    if (decision === 'always') {
      const approved = this.alwaysApproved.get(threadID) ?? new Set<string>()
      approved.add(pending.approvalKey)
      this.alwaysApproved.set(threadID, approved)
    }
    pending.handle.client.respond(pending.rpcID, permissionOutcome(pending.options, decision))
    this.emit('permission.replied', { threadID, requestID, reply: decision })
  }

  forms(threadID: string): ClaraForm[] {
    return [...this.pendingForms.values()]
      .map((pending) => pending.form)
      .filter((form) => form.threadID === threadID)
  }

  replyForm(threadID: string, formID: string, answer: Record<string, ClaraFormValue>): void {
    const pending = this.takeForm(threadID, formID)
    pending.handle.client.respond(pending.rpcID, {
      action: 'accept',
      content: toContent(pending.params, answer),
    })
    this.emit('form.replied', { id: formID, threadID, answer })
  }

  cancelForm(threadID: string, formID: string): void {
    const pending = this.takeForm(threadID, formID)
    pending.handle.client.respond(pending.rpcID, { action: 'cancel' })
    this.emit('form.cancelled', { id: formID, threadID })
  }

  async close(): Promise<void> {
    for (const turn of this.turns.values()) {
      clearTimeout(turn.quiet)
      this.cancelRequests(turn.handle.threadID)
    }
    this.turns.clear()
    await this.manager.close()
  }

  private takeForm(threadID: string, formID: string): PendingForm {
    const pending = this.pendingForms.get(formID)
    if (pending?.form.threadID !== threadID) {
      throw new AdapterError(404, 'FormNotFoundError', 'That question is no longer waiting')
    }
    this.pendingForms.delete(formID)
    return pending
  }

  private submit(threadID: string, entry: Submission): Promise<void> {
    const previous = this.submitting.get(threadID) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(() => this.accept(threadID, entry))
    this.submitting.set(threadID, next)
    const forget = () => {
      if (this.submitting.get(threadID) === next) this.submitting.delete(threadID)
    }
    next.then(forget, forget)
    return next
  }

  private async accept(threadID: string, entry: Submission): Promise<void> {
    const active = this.turns.get(threadID)
    if (active) {
      if (entry.item.delivery === 'queue' || active.compacting) {
        active.queue.push(entry)
        this.emit('thread.inbox.enqueued', { threadID, inboxID: entry.item.id, item: entry.item })
        return
      }
      this.send(active, entry)
      return
    }
    // Reading the thread first also closes a session another program changed.
    const summary = await this.threads.require(threadID)
    if (this.changed(threadID, summary.updated)) await this.manager.dispose(threadID)
    const handle = await this.manager.open(summary)
    this.threads.modes = modeIDs(handle.options)
    this.store.update(threadID, summary, () => {})
    await this.applySelection(handle)
    this.send(this.startTurn(handle), entry)
  }

  private startTurn(handle: SessionHandle): Turn {
    const turn: Turn = {
      handle,
      outstanding: 0,
      queue: [],
      compacting: false,
      summary: '',
      interrupted: false,
      totals: emptyTokens(),
    }
    this.turns.set(handle.threadID, turn)
    handle.busy = true
    this.emit('thread.execution.started', { threadID: handle.threadID })
    this.emit('thread.status', { threadID: handle.threadID, status: { type: 'busy' } })
    return turn
  }

  private send(turn: Turn, entry: Submission): void {
    const { handle } = turn
    const { threadID } = handle
    const now = Date.now()
    clearTimeout(turn.quiet)
    turn.quiet = undefined
    turn.outstanding += 1
    if (entry.item.type === 'compaction') {
      turn.compacting = true
      this.store.update(threadID, handle, (record) => {
        record.prompts.push({
          id: entry.item.id,
          kind: 'compaction',
          hash: hashPrompt(entry.text),
          created: now,
        })
      })
      this.emit('thread.inbox.delivered', { threadID, inboxID: entry.item.id, item: entry.item })
      this.emit('thread.compaction.started', { threadID, reason: 'manual' })
    } else {
      this.publish(handle, turn, handle.transcript.addUser(entry.identity, entry.text, now))
      this.endStep(turn, 'tool-calls')
      this.store.update(threadID, handle, (record) => {
        record.updated = now
        record.prompts.push({ ...entry.identity, hash: hashPrompt(entry.text), created: now })
      })
      if (entry.identity.kind === 'synthetic') {
        const { description, metadata } = entry.identity
        this.emit('thread.synthetic', {
          threadID,
          text: entry.text,
          ...(description ? { description } : {}),
          ...(metadata ? { metadata } : {}),
        })
      }
      if (entry.announce) {
        this.emit('thread.inbox.delivered', { threadID, inboxID: entry.item.id, item: entry.item })
      }
    }
    handle.client
      .request<AcpPromptResult>('session/prompt', { sessionId: threadID, prompt: entry.blocks }, 0)
      .then(
        (result) => {
          if (result.usage) this.addUsage(turn, result)
          turn.stopReason = result.stopReason
        },
        (cause: unknown) => {
          turn.failed = toAntigravityError(cause).message
        }
      )
      .then(() => {
        turn.outstanding -= 1
        if (turn.outstanding === 0) this.settle(turn, entry.item.id)
      })
  }

  /**
   * Select the thread's model, thinking level, and mode. Loading a session
   * resets them, so this runs before every new turn.
   */
  private async applySelection(handle: SessionHandle): Promise<void> {
    const { threadID, client } = handle
    const record = this.store.update(threadID, handle, (item) => {
      item.model ??= optionValue({ configOptions: handle.options }, 'model')
    })
    const mode = threadMode(record.mode, this.threads.modes).optionID
    for (const [id, value] of [
      ['model', record.model],
      ['thought_level', record.effort],
      ['mode', mode],
    ] as const) {
      const option = handle.options.find((item) => item.id === id)
      if (!value || !option || option.currentValue === value) continue
      if (!option.options?.some((item) => item.value === value)) {
        // A level that belongs to another model is not worth failing a prompt.
        if (id === 'thought_level') continue
        throw new AdapterError(400, 'invalid_request', `Antigravity does not offer ${value}`)
      }
      handle.options = (await client.setOption(threadID, id, value)) ?? handle.options
      // Never run a prompt on a model the person did not choose.
      if (optionValue({ configOptions: handle.options }, id) !== value) {
        throw new AdapterError(502, 'upstream_error', `Antigravity did not switch to ${value}`)
      }
    }
  }

  private async applyIfOpen(threadID: string): Promise<void> {
    const handle = this.manager.get(threadID)
    if (handle) await this.applySelection(handle)
  }

  /** The first check after a run records the conversation's own change time. */
  private changed(threadID: string, updated: number): boolean {
    const handle = this.manager.get(threadID)
    if (!handle || handle.busy) return false
    handle.stamp ??= updated
    return handle.stamp !== updated
  }

  private onUpdate(handle: SessionHandle, update: AcpUpdate): void {
    let turn = this.turns.get(handle.threadID)
    switch (update.sessionUpdate) {
      case 'config_option_update':
        if (update.configOptions) handle.options = update.configOptions
        return
      case 'session_info_update':
        if (update.title) this.threads.titled(handle.threadID, update.title)
        return
      case 'usage_update': {
        const usage = update._meta?.antigravity?.turnUsage
        if (!turn || !usage) return
        const totals = toTokens(usage)
        // Totals restart with each prompt, including one that steers a turn.
        const restarted = sum(totals) < sum(turn.totals)
        turn.call = lastCall(totals, restarted ? emptyTokens() : turn.totals)
        turn.totals = totals
        return
      }
      case 'agent_message_chunk':
      case 'agent_thought_chunk':
      case 'tool_call':
      case 'tool_call_update':
        break
      default:
        return
    }
    if (turn?.compacting) {
      const content: unknown = update.content
      if (update.sessionUpdate === 'agent_message_chunk' && hasText(content)) {
        turn.summary += content.text
      }
      return
    }
    // Finished background work can wake the agent after its prompt was answered.
    turn ??= this.startTurn(handle)
    this.publish(handle, turn, handle.transcript.apply(update, Date.now()))
    this.watchQuiet(turn)
  }

  /** End a turn no prompt started once the agent has been quiet for a while. */
  private watchQuiet(turn: Turn): void {
    clearTimeout(turn.quiet)
    if (turn.outstanding > 0) return
    turn.quiet = setTimeout(() => {
      const { threadID, transcript } = turn.handle
      const waiting = [...this.pendingPermissions.values(), ...this.pendingForms.values()].some(
        (pending) => pending.handle.threadID === threadID
      )
      if (waiting || transcript.running()) this.watchQuiet(turn)
      else this.settle(turn)
    }, WAKE_QUIET_MS)
    turn.quiet.unref?.()
  }

  private publish(handle: SessionHandle, turn: Turn, changes: TranscriptChange[]): void {
    const { threadID } = handle
    for (const change of changes) {
      const assistantMessageID = change.messageID
      const base = { threadID, assistantMessageID }
      switch (change.type) {
        case 'step-started':
          turn.step = assistantMessageID
          this.emit('thread.step.started', {
            ...base,
            agent: AGENT,
            model: this.model(threadID),
            started: change.created,
          })
          break
        case 'part-started':
          this.emit(change.kind === 'text' ? 'thread.text.started' : 'thread.reasoning.started', {
            ...base,
            ordinal: change.ordinal,
          })
          break
        case 'part-delta':
          this.emit(change.kind === 'text' ? 'thread.text.delta' : 'thread.reasoning.delta', {
            ...base,
            ordinal: change.ordinal,
            delta: change.delta,
          })
          break
        case 'part-ended':
          this.emit(change.kind === 'text' ? 'thread.text.ended' : 'thread.reasoning.ended', {
            ...base,
            ordinal: change.ordinal,
            text: change.text,
          })
          break
        case 'tool-started': {
          const { id, name, state } = change.tool
          const input = state.status === 'streaming' ? {} : state.input
          this.emit('thread.tool.input.started', { ...base, id, name })
          this.emit('thread.tool.input.ended', { ...base, id, text: JSON.stringify(input) })
          this.emit('thread.tool.called', { ...base, id, name, input, executed: true })
          break
        }
        case 'tool-ended': {
          const { id, state } = change.tool
          if (state.status === 'completed') {
            this.emit('thread.tool.success', {
              ...base,
              id,
              content: state.content,
              ...(state.metadata ? { metadata: state.metadata } : {}),
              executed: true,
            })
          } else if (state.status === 'error') {
            this.emit('thread.tool.failed', {
              ...base,
              id,
              error: state.error,
              ...(state.content ? { content: state.content } : {}),
              ...(state.metadata ? { metadata: state.metadata } : {}),
              executed: true,
            })
          }
          this.worktrees.check(threadID, handle.cwd)
          break
        }
      }
      // A woken agent continues the last reply, so its step is already known.
      if (change.type !== 'tool-ended') turn.step ??= assistantMessageID
    }
  }

  private onRequest(handle: SessionHandle, request: AcpServerRequest): void {
    const { threadID, client } = handle
    // One process serves one thread, so requests from subagents belong here too.
    const turn = this.turns.get(threadID) ?? this.startTurn(handle)
    if (request.method === 'elicitation/create') {
      const params = request.params as AcpElicitationParams
      const form = toForm(randomUUID(), threadID, params)
      if (!form) {
        client.respond(request.id, { action: 'cancel' })
        return
      }
      this.pendingForms.set(form.id, { form, handle, rpcID: request.id, params })
      this.emit('form.created', { form })
      this.watchQuiet(turn)
      return
    }

    const { toolCall, options = [] } = request.params as Partial<AcpPermissionParams>
    if (!toolCall) {
      client.respond(request.id, { outcome: { outcome: 'cancelled' } })
      return
    }
    const { name, input } = toolInput(toolCall)
    const approvalKey = JSON.stringify([name, input])
    if (this.alwaysApproved.get(threadID)?.has(approvalKey)) {
      client.respond(request.id, permissionOutcome(options, 'once'))
      return
    }
    const resource = [input.command, input.path, toolCall.title].find(
      (value) => typeof value === 'string'
    )
    const messageID = handle.transcript.toolOwner(toolCall.toolCallId)
    const permission: ClaraPermissionRequest = {
      id: randomUUID(),
      threadID,
      action: name,
      resources: typeof resource === 'string' ? [resource] : [],
      metadata: { input },
      ...(messageID ? { source: { type: 'tool', messageID, id: toolCall.toolCallId } } : {}),
      ...(typeof input.description === 'string' ? { message: input.description } : {}),
    }
    this.pendingPermissions.set(permission.id, {
      request: permission,
      handle,
      rpcID: request.id,
      options,
      approvalKey,
    })
    this.emit('permission.asked', permission)
    this.watchQuiet(turn)
  }

  private onExit(handle: SessionHandle): void {
    const turn = this.turns.get(handle.threadID)
    if (turn?.handle !== handle) return
    turn.failed ??= 'The Antigravity process exited'
    // Prompt requests fail first and settle the turn; this covers the rest.
    if (turn.outstanding === 0) this.settle(turn)
  }

  private addUsage(turn: Turn, result: AcpPromptResult): void {
    const { threadID } = turn.handle
    const record = this.store.update(threadID, turn.handle, (item) => {
      item.tokens = addTokens(item.tokens ?? emptyTokens(), toTokens(result.usage))
    })
    this.emit('thread.usage.updated', {
      threadID,
      cost: 0,
      tokens: record.tokens ?? emptyTokens(),
    })
  }

  private settle(turn: Turn, itemID: string = randomUUID()): void {
    const { handle } = turn
    const { threadID } = handle
    if (this.turns.get(threadID) !== turn) return
    clearTimeout(turn.quiet)
    this.publish(handle, turn, handle.transcript.finish(Date.now()))
    this.cancelRequests(threadID)
    const interrupted = turn.interrupted || turn.stopReason === 'cancelled'
    // A cancelled run can also report an error; the person asked for that.
    const failed = interrupted ? undefined : turn.failed
    if (turn.compacting) this.endCompaction(turn, itemID, interrupted ? 'Cancelled' : failed)
    this.endStep(turn, finishOf(turn.stopReason), failed)
    this.turns.delete(threadID)
    handle.busy = false
    handle.lastUsedAt = Date.now()
    delete handle.stamp
    this.threads.invalidate()
    this.worktrees.check(threadID, handle.cwd)

    if (interrupted) {
      this.emit('thread.execution.interrupted', { threadID, reason: 'user' })
    } else if (failed) {
      this.emit('thread.execution.failed', {
        threadID,
        error: { type: 'antigravity_error', message: failed },
      })
    } else {
      this.emit('thread.execution.succeeded', { threadID })
    }
    this.emit('thread.status', { threadID, status: { type: 'idle' } })
    this.emit('thread.idle', { threadID })
    this.runQueue(threadID, turn.queue)
  }

  /** Start the next queued prompt and keep the rest waiting behind it. */
  private runQueue(threadID: string, queue: Submission[]): void {
    const [next, ...rest] = queue
    if (!next) return
    void this.submit(threadID, next).then(
      () => {
        this.turns.get(threadID)?.queue.unshift(...rest)
      },
      (cause: unknown) => {
        for (const { item } of queue) {
          this.emit('thread.inbox.cancelled', { threadID, inboxID: item.id })
        }
        this.emit('thread.execution.failed', {
          threadID,
          error: { type: 'antigravity_error', message: toAntigravityError(cause).message },
        })
      }
    )
  }

  private endCompaction(turn: Turn, id: string, failed: string | undefined): void {
    const { threadID, transcript } = turn.handle
    if (failed) {
      this.emit('thread.compaction.failed', {
        threadID,
        reason: 'manual',
        error: { type: 'antigravity_error', message: failed },
      })
      return
    }
    const text = turn.summary.trim() || COMPACTED
    transcript.addCompaction(id, text, Date.now())
    this.emit('thread.compaction.ended', { threadID, reason: 'manual', text })
  }

  private endStep(
    turn: Turn,
    finish: 'stop' | 'length' | 'tool-calls' | 'content-filter',
    failed?: string
  ): void {
    const assistantMessageID = turn.step
    if (!assistantMessageID) return
    turn.step = undefined
    const { threadID, transcript } = turn.handle
    const message = transcript.assistant(assistantMessageID)
    const tokens = turn.call ?? emptyTokens()
    const reply: StoredReply = {
      created: message?.time.created ?? Date.now(),
      completed: Date.now(),
      tokens,
      model: this.model(threadID),
      ...(failed ? { error: failed } : { finish }),
    }
    this.store.update(threadID, turn.handle, (record: ThreadRecord) => {
      record.replies[assistantMessageID] = reply
    })
    if (message) {
      message.time.completed = reply.completed
      message.tokens = tokens
      message.finish = failed ? 'error' : finish
      message.model = this.model(threadID)
    }
    if (failed) {
      const error = { type: 'antigravity_error', message: failed }
      if (message) message.error = error
      this.emit('thread.step.failed', { threadID, assistantMessageID, error, tokens })
      return
    }
    this.emit('thread.step.ended', { threadID, assistantMessageID, finish, cost: 0, tokens })
  }

  private model(threadID: string): ClaraModelRef {
    const record = this.store.get(threadID)
    return modelRef(record?.model ?? 'unknown', record?.effort)
  }

  private cancelRequests(threadID: string): void {
    for (const [requestID, pending] of this.pendingPermissions) {
      if (pending.handle.threadID !== threadID) continue
      this.pendingPermissions.delete(requestID)
      pending.handle.client.respond(pending.rpcID, { outcome: { outcome: 'cancelled' } })
      this.emit('permission.replied', { threadID, requestID, reply: 'reject' })
    }
    for (const [id, pending] of this.pendingForms) {
      if (pending.handle.threadID !== threadID) continue
      this.pendingForms.delete(id)
      pending.handle.client.respond(pending.rpcID, { action: 'cancel' })
      this.emit('form.cancelled', { id, threadID })
    }
  }

  private emit<T extends ClaraEvent['type']>(
    type: T,
    data: Extract<ClaraEvent, { type: T }>['data']
  ): void {
    this.bus.publish({ id: randomUUID(), type, created: Date.now(), data } as Extract<
      ClaraEvent,
      { type: T }
    >)
  }
}

function inboxItem(threadID: string, delivery: Delivery = 'steer') {
  return { id: randomUUID(), threadID, delivery, time: { created: Date.now() } }
}

function permissionOutcome(
  options: readonly AcpPermissionOption[],
  decision: 'once' | 'always' | 'reject'
) {
  const kinds = {
    once: ['allow_once'],
    always: ['allow_always', 'allow_once'],
    reject: ['reject_once'],
  }[decision]
  const option = kinds
    .map((kind) => options.find((item) => item.kind === kind))
    .find((item) => item !== undefined)
  return {
    outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' },
  }
}

function finishOf(reason: string | undefined): 'stop' | 'length' | 'content-filter' {
  if (reason === 'max_tokens') return 'length'
  return reason === 'refusal' ? 'content-filter' : 'stop'
}

function sum(tokens: ClaraTokenUsage): number {
  return tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write
}

function hasText(content: unknown): content is { text: string } {
  return (
    typeof content === 'object' &&
    content !== null &&
    'text' in content &&
    typeof content.text === 'string'
  )
}

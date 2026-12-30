import { randomUUID } from 'node:crypto'
import { createLogger } from '@clara/logging'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  planMetadata,
  type ClaraEvent,
  type ClaraForm,
  type ClaraFormValue,
  type ClaraJsonValue,
  type ClaraModelRef,
  type ClaraPermissionRequest,
  type ClaraThread,
  type ClaraThreadInboxCompaction,
  type ClaraThreadInboxInfo,
  type ClaraThreadInboxSynthetic,
  type ClaraThreadInboxUser,
  type ClaraTokenUsage,
} from '@clara/api-contract'
import { AdapterError, readInlineFile, ThreadWorktreeTracker } from '@clara/adapter-runtime'
import type { PiConfig, PiThinkingLevel } from './config.ts'
import { sessionDirFor } from './config.ts'
import type { EventBus } from '@clara/adapter-runtime'
import { activeBranch, messageText, sessionUsage, type PiMessage } from './pi/format.ts'
import type { PiRpcRecord, PiUiRequest } from './pi/client.ts'
import { PiProcessManager, type PiSessionHandle } from './pi/manager.ts'
import { planOf } from './pi/plan.ts'
import type { PromptIdentity } from './pi/transcript.ts'
import { finishOf, toolContentOf } from './pi/transcript.ts'
import type { ThreadService } from './threads.ts'

const PROMPT_TIMEOUT_MS = 60_000
const COMMAND_TIMEOUT_MS = 30_000
const UI_TIMEOUT_MS = 10 * 60_000
const THINKING_LEVELS = new Set<PiThinkingLevel>([
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
])

export type PromptInput = {
  text: string
  files?: unknown[]
  agents?: unknown[]
  skills?: unknown[]
  delivery?: 'steer' | 'queue'
  resume?: boolean
}

export type SyntheticInput = {
  text: string
  description?: string
  metadata?: Record<string, ClaraJsonValue>
  delivery?: 'steer' | 'queue'
}

export type CommandInput = {
  name: string
  text?: string
  files?: unknown[]
  delivery?: 'steer' | 'queue'
}

export type CompactInput = {
  delivery?: 'steer' | 'queue'
  customInstructions?: string
}

type QueuedInbox = {
  item: ClaraThreadInboxInfo
  identity: PromptIdentity
  text: string
  images: PiImage[]
  action: 'prompt' | 'compact'
}

type PiImage = { type: 'image'; data: string; mimeType: string }

type ActiveTurn = {
  threadID: string
  handle: PiSessionHandle
  directory: string
  busy: boolean
  synthetic: boolean
  interrupted: boolean
  sawStart: boolean
  failed?: string
  assistantMessageID?: string
  assistantModel?: { id: string; providerID: string }
  endedSteps: Set<string>
  ordinals: Map<number, number>
  nextOrdinal: number
  completed: Set<string>
  tools: Set<string>
  toolByIndex: Map<number, string>
  pending: PromptIdentity[]
  queue: QueuedInbox[]
  compactionCommand: boolean
}

type PendingPermission = {
  request: ClaraPermissionRequest
  threadID: string
  directory: string
  requestID: string
  /** Identifies the confirmation so an always reply can skip its repeats. */
  approvalKey: string
  timer: NodeJS.Timeout
}

type PendingForm = {
  form: ClaraForm
  threadID: string
  directory: string
  requestID: string
  timer: NodeJS.Timeout
}

/**
 * Owns Pi children, prompt queues, streamed event translation, and the
 * extension UI dialogs Pi surfaces through RPC mode.
 */
export class PiRuntime {
  private readonly logger = createLogger('adapter')
  private readonly config: PiConfig
  private readonly threads: ThreadService
  private readonly bus: EventBus
  private readonly manager: PiProcessManager
  private readonly worktrees: ThreadWorktreeTracker
  private readonly turns = new Map<string, ActiveTurn>()
  private readonly pendingPermissions = new Map<string, PendingPermission>()
  private readonly pendingForms = new Map<string, PendingForm>()
  /** Extension confirmations the user answered with always, per thread. */
  private readonly alwaysApproved = new Map<string, Set<string>>()
  private closed = false

  constructor(config: PiConfig, binary: string, threads: ThreadService, bus: EventBus) {
    this.config = config
    this.threads = threads
    this.bus = bus
    this.worktrees = new ThreadWorktreeTracker((threadID, directory) =>
      this.emit('thread.worktree.changed', {
        threadID,
        worktree: directory ? { directory } : null,
      })
    )
    this.manager = new PiProcessManager({
      config,
      binary,
      onEvent: (handle, event) => this.onEvent(handle, event),
      onUiRequest: (handle, request) => this.onUiRequest(handle, request),
      onExit: (handle) => this.onExit(handle),
    })
    threads.closeNativeSession = (threadID) => this.manager.dispose(threadID)
    threads.renameNativeSession = async (threadID, title) => {
      const handle = this.manager.get(threadID)
      if (!handle) return false
      await handle.client.request({ type: 'set_session_name', name: title }, COMMAND_TIMEOUT_MS)
      this.manager.markBusy(handle, handle.busy)
      return true
    }
  }

  async prompt(threadID: string, input: PromptInput): Promise<ClaraThreadInboxUser> {
    const item: ClaraThreadInboxUser = {
      id: randomUUID(),
      threadID,
      type: 'user',
      delivery: input.delivery ?? 'steer',
      payload: {
        text: input.text,
        ...(input.files ? { files: filesPayload(input.files) } : {}),
      },
      time: { created: Date.now() },
    }
    const identity: PromptIdentity = { id: item.id, kind: 'user' }
    await this.submit(threadID, input.text, input.files, identity, item, 'prompt')
    return item
  }

  async synthetic(threadID: string, input: SyntheticInput): Promise<ClaraThreadInboxSynthetic> {
    const item: ClaraThreadInboxSynthetic = {
      id: randomUUID(),
      threadID,
      type: 'synthetic',
      delivery: input.delivery ?? 'steer',
      payload: {
        text: input.text,
        ...(input.description ? { description: input.description } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
      time: { created: Date.now() },
    }
    const identity: PromptIdentity = {
      id: item.id,
      kind: 'synthetic',
      ...(input.description ? { description: input.description } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    }
    await this.submit(
      threadID,
      input.text,
      undefined,
      identity,
      item,
      'prompt',
      input.delivery ?? 'steer'
    )
    return item
  }

  async command(threadID: string, input: CommandInput): Promise<void> {
    const text = `/${input.name}${input.text?.trim() ? ` ${input.text}` : ''}`
    const item: ClaraThreadInboxUser = {
      id: randomUUID(),
      threadID,
      type: 'user',
      delivery: input.delivery ?? 'steer',
      payload: {
        text,
        ...(input.files ? { files: filesPayload(input.files) } : {}),
      },
      time: { created: Date.now() },
    }
    await this.submit(
      threadID,
      text,
      input.files,
      { id: item.id, kind: 'user' },
      item,
      'prompt',
      input.delivery ?? 'steer',
      false
    )
  }

  async compact(threadID: string, input: CompactInput): Promise<ClaraThreadInboxCompaction> {
    const item: ClaraThreadInboxCompaction = {
      id: randomUUID(),
      threadID,
      type: 'compaction',
      delivery: input.delivery ?? 'queue',
      payload: {},
      time: { created: Date.now() },
    }
    const active = this.turns.get(threadID)
    if (active && active.busy) {
      active.queue.push({
        item,
        identity: { id: item.id, kind: 'user' },
        text: '',
        images: [],
        action: 'compact',
      })
      this.emit('thread.inbox.enqueued', { threadID, inboxID: item.id, item })
      return item
    }
    this.emit('thread.inbox.delivered', { threadID, inboxID: item.id, item })
    void this.compactNow(threadID, input.customInstructions)
    return item
  }

  async interrupt(threadID: string): Promise<{ interrupted: boolean }> {
    const active = this.turns.get(threadID)
    if (!active || !active.busy) return { interrupted: false }
    active.interrupted = true
    this.cancelUiRequests(threadID, 'The user interrupted the run')
    void active.handle.client.request({ type: 'abort' }, 60_000).catch(() => {
      // agent_settled or an exit still completes the turn.
    })
    return { interrupted: true }
  }

  async setModel(threadID: string, model: ClaraModelRef): Promise<void> {
    const target = await this.threads.target(threadID)
    const handle = await this.manager.open(target)
    const previous = handle.state.model
      ? { id: handle.state.model.id, providerID: handle.state.model.provider }
      : undefined
    const state = await handle.client.request<{ id: string; name?: string; provider: string }>(
      { type: 'set_model', provider: model.providerID, modelId: model.id },
      COMMAND_TIMEOUT_MS
    )
    if (model.variant && THINKING_LEVELS.has(model.variant as PiThinkingLevel)) {
      await handle.client
        .request(
          { type: 'set_thinking_level', level: model.variant as PiThinkingLevel },
          COMMAND_TIMEOUT_MS
        )
        .catch(() => {})
    }
    handle.state.model = { ...state, name: state.name ?? state.id }
    this.manager.markBusy(handle, handle.busy)
    this.emit('thread.model.selected', {
      threadID,
      model: { id: state.id, providerID: state.provider },
      ...(previous ? { previous } : {}),
    })
    this.threads.invalidateProjects()
  }

  async setAgent(threadID: string, agent: string): Promise<void> {
    if (agent !== 'pi') {
      throw new AdapterError(400, 'invalid_request', 'Pi runs a single built-in agent')
    }
    this.emit('thread.agent.selected', { threadID, agent: 'pi' })
  }

  activeThreads(): Record<string, { type: 'running' }> {
    const result: Record<string, { type: 'running' }> = {}
    for (const [threadID, active] of this.turns) {
      if (active.busy) result[threadID] = { type: 'running' }
    }
    return result
  }

  inbox(threadID: string): ClaraThreadInboxInfo[] {
    return this.turns.get(threadID)?.queue.map((entry) => entry.item) ?? []
  }

  async cancelInbox(threadID: string, inboxID: string): Promise<void> {
    const active = this.turns.get(threadID)
    if (!active) return
    const index = active.queue.findIndex((entry) => entry.item.id === inboxID)
    if (index < 0) return
    const [removed] = active.queue.splice(index, 1)
    this.emit('thread.inbox.cancelled', { threadID, inboxID })
    if (active.busy) {
      try {
        await active.handle.client.request({ type: 'clear_queue' }, COMMAND_TIMEOUT_MS)
      } catch {
        return
      }
      const cleared = new Set(active.queue.map((entry) => entry.identity.id))
      if (removed) cleared.add(removed.identity.id)
      active.pending = active.pending.filter((identity) => !cleared.has(identity.id))
      for (const entry of active.queue) {
        if (entry.action !== 'prompt') continue
        try {
          await active.handle.client.request(
            {
              type: entry.item.delivery === 'queue' ? 'follow_up' : 'steer',
              message: entry.text,
              ...(entry.images.length > 0 ? { images: entry.images } : {}),
            },
            COMMAND_TIMEOUT_MS
          )
          active.pending.push(entry.identity)
        } catch {
          // A failed re-queue leaves the item in Clara's inbox for a retry.
        }
      }
    }
  }

  permissions(directory?: string): ClaraPermissionRequest[] {
    return [...this.pendingPermissions.values()]
      .filter((pending) => !directory || pending.directory === directory)
      .map((pending) => pending.request)
  }

  async replyPermission(
    threadID: string,
    requestID: string,
    decision: 'once' | 'always' | 'reject',
    message?: string
  ): Promise<void> {
    const pending = this.pendingPermissions.get(requestID)
    if (!pending || pending.threadID !== threadID) {
      throw new AdapterError(404, 'PermissionNotFoundError', 'That permission request is gone')
    }
    this.pendingPermissions.delete(requestID)
    clearTimeout(pending.timer)
    this.emit('permission.replied', { threadID, requestID, reply: decision })
    if (decision === 'reject') {
      this.handleFor(threadID)?.client.respond({
        id: pending.requestID,
        confirmed: false,
      })
      if (message) this.logger.error('extension confirmation rejected', message)
      return
    }
    if (decision === 'always') {
      const approved = this.alwaysApproved.get(threadID) ?? new Set<string>()
      approved.add(pending.approvalKey)
      this.alwaysApproved.set(threadID, approved)
    }
    this.handleFor(threadID)?.client.respond({ id: pending.requestID, confirmed: true })
  }

  forms(threadID: string): ClaraForm[] {
    return [...this.pendingForms.values()]
      .filter((pending) => pending.threadID === threadID)
      .map((pending) => pending.form)
  }

  async replyForm(
    threadID: string,
    formID: string,
    answer: Record<string, ClaraFormValue>
  ): Promise<void> {
    const pending = this.pendingForms.get(formID)
    if (!pending || pending.threadID !== threadID) {
      throw new AdapterError(404, 'FormNotFoundError', 'That question is no longer waiting')
    }
    this.pendingForms.delete(formID)
    clearTimeout(pending.timer)
    this.emit('form.replied', { id: formID, threadID, answer })
    const value = answer.value
    this.handleFor(threadID)?.client.respond({
      id: pending.requestID,
      value: Array.isArray(value) ? value.join(', ') : String(value ?? ''),
    })
  }

  async cancelForm(threadID: string, formID: string): Promise<void> {
    const pending = this.pendingForms.get(formID)
    if (!pending || pending.threadID !== threadID) {
      throw new AdapterError(404, 'FormNotFoundError', 'That question is no longer waiting')
    }
    this.pendingForms.delete(formID)
    clearTimeout(pending.timer)
    this.emit('form.cancelled', { id: formID, threadID })
    this.handleFor(threadID)?.client.respond({ id: pending.requestID, cancelled: true })
  }

  async fork(threadID: string, before?: string): Promise<ClaraThread> {
    if (this.manager.get(threadID)?.busy) {
      throw new AdapterError(409, 'thread_busy', 'Interrupt the run before forking this thread')
    }
    const parent = await this.threads.read(threadID)
    const branch = activeBranch(parent.session.entries)
    const boundary = before
      ? boundaryIndex(branch, before, this.threads.identities(threadID))
      : branch.length
    if (boundary <= 0) {
      throw new AdapterError(400, 'invalid_request', 'There is no message to fork before')
    }
    const newID = randomUUID()
    const time = new Date()
    const title = parent.summary.name ? `${parent.summary.name} (fork)` : undefined
    const header = {
      type: 'session' as const,
      version: 3,
      id: newID,
      timestamp: time.toISOString(),
      cwd: parent.summary.cwd,
      parentSession: parent.path,
    }
    const copied = branch.slice(0, boundary)
    const lines = [JSON.stringify(header), ...copied.map((entry) => JSON.stringify(entry))]
    if (title) {
      lines.push(
        JSON.stringify({
          type: 'session_info',
          id: randomUUID().replaceAll('-', '').slice(0, 8),
          parentId: copied[copied.length - 1]?.id ?? null,
          timestamp: time.toISOString(),
          name: title,
        })
      )
    }
    const directory = sessionDirFor(this.config, parent.summary.cwd)
    const path = join(directory, `${time.toISOString().replace(/[:.]/g, '-')}_${newID}.jsonl`)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    writeFileSync(path, `${lines.join('\n')}\n`, { mode: 0o600 })
    this.threads.invalidateProjects()
    this.emit('thread.forked', {
      threadID: newID,
      parentID: threadID,
      boundary: { type: 'before', messageID: before ?? '' },
    })
    return this.threads.fromPath(path)
  }

  async close(): Promise<void> {
    this.closed = true
    for (const pending of this.pendingPermissions.values()) {
      clearTimeout(pending.timer)
      this.handleFor(pending.threadID)?.client.respond({
        id: pending.requestID,
        cancelled: true,
      })
    }
    for (const pending of this.pendingForms.values()) {
      clearTimeout(pending.timer)
      this.handleFor(pending.threadID)?.client.respond({
        id: pending.requestID,
        cancelled: true,
      })
    }
    this.pendingPermissions.clear()
    this.pendingForms.clear()
    this.turns.clear()
    await this.manager.close()
  }

  private async submit(
    threadID: string,
    text: string,
    files: unknown[] | undefined,
    identity: PromptIdentity,
    item: ClaraThreadInboxInfo,
    action: 'prompt' | 'compact',
    delivery: 'steer' | 'queue' = 'steer',
    announce = true
  ): Promise<void> {
    // An unsupported attachment must fail before a turn is marked busy.
    const { message, images } = composePrompt(text, files)
    const active = this.turns.get(threadID)
    if (active?.busy) {
      const request = delivery === 'queue' ? 'follow_up' : 'steer'
      try {
        await active.handle.client.request(
          { type: request, message, ...(images.length > 0 ? { images } : {}) },
          COMMAND_TIMEOUT_MS
        )
        active.pending.push(identity)
        if (delivery === 'queue' && announce) {
          active.queue.push({ item, identity, text: message, images, action })
          this.emit('thread.inbox.enqueued', { threadID, inboxID: item.id, item })
        } else if (announce) {
          this.emit('thread.inbox.delivered', { threadID, inboxID: item.id, item })
        }
        return
      } catch {
        // The run settled between the check and the request; start a new turn.
      }
    }

    const target = await this.threads.target(threadID)
    const handle = await this.manager.open(target)
    const turn = this.startTurn(handle, identity)
    if (action === 'compact') {
      if (announce) this.emit('thread.inbox.delivered', { threadID, inboxID: item.id, item })
      void this.compactNow(threadID, undefined)
      return
    }
    this.emit('thread.execution.started', { threadID })
    this.emit('thread.status', { threadID, status: { type: 'busy' } })
    if (identity.kind === 'synthetic') {
      this.emit('thread.synthetic', {
        threadID,
        text,
        ...(identity.description ? { description: identity.description } : {}),
        ...(identity.metadata ? { metadata: identity.metadata } : {}),
      })
    }
    void this.runPrompt(turn, message, images, announce ? item : undefined)
  }

  private startTurn(handle: PiSessionHandle, identity: PromptIdentity): ActiveTurn {
    const turn: ActiveTurn = {
      threadID: handle.sessionID,
      handle,
      directory: handle.cwd,
      busy: true,
      synthetic: identity.kind === 'synthetic',
      interrupted: false,
      sawStart: false,
      endedSteps: new Set(),
      ordinals: new Map(),
      nextOrdinal: 0,
      completed: new Set(),
      tools: new Set(),
      toolByIndex: new Map(),
      pending: [identity],
      queue: [],
      compactionCommand: false,
    }
    this.turns.set(handle.sessionID, turn)
    this.manager.markBusy(handle, true)
    return turn
  }

  private async runPrompt(
    turn: ActiveTurn,
    message: string,
    images: PiImage[],
    item?: ClaraThreadInboxInfo
  ): Promise<void> {
    const command = {
      type: 'prompt',
      message,
      ...(images.length > 0 ? { images } : {}),
    }
    try {
      let result: { disposition?: string } | undefined
      try {
        result = await turn.handle.client.request<{ disposition?: string }>(
          command,
          PROMPT_TIMEOUT_MS
        )
      } catch (cause) {
        // A run may have started outside this turn (for example from an
        // extension). Pi requires an explicit streaming behavior then.
        if (!(cause instanceof Error) || !/streaming/i.test(cause.message)) throw cause
        result = await turn.handle.client.request<{ disposition?: string }>(
          { ...command, streamingBehavior: 'steer' },
          PROMPT_TIMEOUT_MS
        )
      }
      if (result?.disposition === 'handled') {
        // An extension command may start its own run with pi.sendMessage().
        // Give agent_start a moment to arrive before declaring the prompt done.
        const timer = setTimeout(() => {
          if (!turn.sawStart) this.settle(turn, false)
        }, 750)
        timer.unref?.()
      } else if (item) {
        this.emit('thread.inbox.delivered', {
          threadID: turn.threadID,
          inboxID: item.id,
          item,
        })
      }
    } catch (cause) {
      this.fail(turn, cause)
    }
  }

  private async compactNow(threadID: string, customInstructions?: string): Promise<void> {
    if (this.closed) return
    const target = await this.threads.target(threadID)
    const handle = await this.manager.open(target)
    const turn =
      this.turns.get(threadID) ?? this.startTurn(handle, { id: randomUUID(), kind: 'user' })
    turn.busy = true
    turn.compactionCommand = true
    this.manager.markBusy(handle, true)
    this.emit('thread.execution.started', { threadID })
    this.emit('thread.status', { threadID, status: { type: 'busy' } })
    this.emit('thread.compaction.started', { threadID, reason: 'manual' })
    try {
      const result = await handle.client.request<{
        summary?: string
        usage?: Record<string, unknown>
      }>(
        {
          type: 'compact',
          ...(customInstructions ? { customInstructions } : {}),
        },
        5 * 60_000
      )
      this.emit('thread.compaction.ended', {
        threadID,
        reason: 'manual',
        text: result?.summary ?? 'Context compacted',
        cost: usageCost(result?.usage),
        tokens: usageTokens(result?.usage),
      })
      this.settle(turn, false)
    } catch (cause) {
      this.emit('thread.compaction.failed', {
        threadID,
        reason: 'manual',
        error: {
          type: 'pi_error',
          message: cause instanceof Error ? cause.message : String(cause),
        },
      })
      this.fail(turn, cause)
    }
  }

  private handleFor(threadID: string): PiSessionHandle | undefined {
    return this.manager.get(threadID) ?? this.turns.get(threadID)?.handle
  }

  private onEvent(handle: PiSessionHandle, event: PiRpcRecord): void {
    let turn = this.turns.get(handle.sessionID)
    if (!turn && event.type === 'agent_start') {
      turn = this.startTurn(handle, { id: `pi-auto-${Date.now()}`, kind: 'user' })
      this.emit('thread.execution.started', { threadID: turn.threadID })
      this.emit('thread.status', { threadID: turn.threadID, status: { type: 'busy' } })
    }
    if (!turn) return
    switch (event.type) {
      case 'agent_start':
        turn.busy = true
        turn.sawStart = true
        this.emit('thread.status', { threadID: turn.threadID, status: { type: 'busy' } })
        return
      case 'message_start':
        this.onMessageStart(turn, event)
        return
      case 'message_update':
        this.onMessageUpdate(turn, event)
        return
      case 'message_end':
        this.onMessageEnd(turn, event)
        return
      case 'tool_execution_start':
        this.onToolStart(turn, event)
        return
      case 'tool_execution_update':
        this.onToolUpdate(turn, event)
        return
      case 'tool_execution_end':
        this.onToolEnd(turn, event)
        this.worktrees.check(turn.threadID, handle.cwd)
        return
      case 'compaction_start':
        if (turn.compactionCommand) return
        this.emit('thread.compaction.started', {
          threadID: turn.threadID,
          reason: event.reason === 'manual' ? 'manual' : 'auto',
        })
        return
      case 'compaction_end':
        if (turn.compactionCommand) return
        this.onCompactionEnd(turn, event)
        return
      case 'auto_retry_start':
        this.onRetryStart(turn, event)
        return
      case 'auto_retry_end':
        this.emit('thread.status', { threadID: turn.threadID, status: { type: 'busy' } })
        return
      case 'agent_settled':
        this.settle(turn, event.aborted === true)
        return
      case 'session_info_changed':
        if (typeof event.name === 'string' && event.name.trim()) {
          this.emit('thread.renamed', { threadID: turn.threadID, title: event.name })
          this.threads.invalidateProjects()
        }
        return
      case 'extension_error':
        this.logger.error(
          `extension error (${String(event.event ?? 'unknown')}): ${String(event.error ?? '')}`
        )
        return
      default:
        return
    }
  }

  private onMessageStart(turn: ActiveTurn, event: PiRpcRecord): void {
    const message = event.message
    if (!isRecord(message)) return
    if (message.role === 'user') {
      const timestamp = typeof message.timestamp === 'number' ? message.timestamp : undefined
      const identity = turn.pending.shift()
      if (identity && timestamp !== undefined) {
        this.threads.rememberPrompt(turn.threadID, identity, timestamp)
        const queued = turn.queue.findIndex((entry) => entry.identity.id === identity.id)
        if (queued >= 0) {
          const [entry] = turn.queue.splice(queued, 1)
          if (entry) {
            this.emit('thread.inbox.delivered', {
              threadID: turn.threadID,
              inboxID: entry.item.id,
              item: entry.item,
            })
          }
        }
      }
      return
    }
    if (message.role !== 'assistant') return
    const assistantMessageID = assistantID(message)
    if (!assistantMessageID) return
    this.startStep(turn, assistantMessageID, modelOf(message, turn.handle.state.model))
  }

  private onMessageUpdate(turn: ActiveTurn, event: PiRpcRecord): void {
    const update = event.assistantMessageEvent
    if (!isRecord(update) || !turn.assistantMessageID) return
    const index = typeof update.contentIndex === 'number' ? update.contentIndex : 0
    const ordinal = this.ordinalFor(turn, index)
    switch (update.type) {
      case 'text_start':
        this.emit('thread.text.started', {
          threadID: turn.threadID,
          assistantMessageID: turn.assistantMessageID,
          ordinal,
        })
        return
      case 'text_delta':
        if (typeof update.delta !== 'string') return
        this.emit('thread.text.delta', {
          threadID: turn.threadID,
          assistantMessageID: turn.assistantMessageID,
          ordinal,
          delta: update.delta,
        })
        return
      case 'text_end':
        turn.completed.add(partKey(turn.assistantMessageID, index, 'text'))
        this.emit('thread.text.ended', {
          threadID: turn.threadID,
          assistantMessageID: turn.assistantMessageID,
          ordinal,
          text: typeof update.content === 'string' ? update.content : '',
        })
        return
      case 'thinking_start':
        this.emit('thread.reasoning.started', {
          threadID: turn.threadID,
          assistantMessageID: turn.assistantMessageID,
          ordinal,
        })
        return
      case 'thinking_delta':
        if (typeof update.delta !== 'string') return
        this.emit('thread.reasoning.delta', {
          threadID: turn.threadID,
          assistantMessageID: turn.assistantMessageID,
          ordinal,
          delta: update.delta,
        })
        return
      case 'thinking_end':
        turn.completed.add(partKey(turn.assistantMessageID, index, 'thinking'))
        this.emit('thread.reasoning.ended', {
          threadID: turn.threadID,
          assistantMessageID: turn.assistantMessageID,
          ordinal,
          text: typeof update.content === 'string' ? update.content : '',
        })
        return
      case 'toolcall_start': {
        const id = typeof update.id === 'string' ? update.id : undefined
        const name = typeof update.toolName === 'string' ? update.toolName : 'tool'
        if (!id) return
        turn.tools.add(id)
        turn.toolByIndex.set(index, id)
        this.emit('thread.tool.input.started', {
          threadID: turn.threadID,
          assistantMessageID: turn.assistantMessageID,
          id,
          name,
        })
        return
      }
      case 'toolcall_delta': {
        const id = turn.toolByIndex.get(index)
        if (!id || typeof update.delta !== 'string') return
        this.emit('thread.tool.input.delta', {
          threadID: turn.threadID,
          assistantMessageID: turn.assistantMessageID,
          id,
          delta: update.delta,
        })
        return
      }
      case 'toolcall_end': {
        const tool = isRecord(update.toolCall) ? update.toolCall : undefined
        const id = typeof tool?.id === 'string' ? tool.id : turn.toolByIndex.get(index)
        if (!id) return
        this.emit('thread.tool.input.ended', {
          threadID: turn.threadID,
          assistantMessageID: turn.assistantMessageID,
          id,
          text: JSON.stringify(isRecord(tool?.arguments) ? tool.arguments : {}),
        })
        return
      }
      default:
        return
    }
  }

  private onMessageEnd(turn: ActiveTurn, event: PiRpcRecord): void {
    const message = event.message
    if (!isRecord(message) || message.role !== 'assistant') return
    const assistantMessageID = assistantID(message)
    if (!assistantMessageID) return
    this.startStep(turn, assistantMessageID, modelOf(message, turn.handle.state.model))
    const blocks = Array.isArray(message.content) ? message.content : []
    blocks.forEach((block, index) => {
      if (!isRecord(block)) return
      const ordinal = this.ordinalFor(turn, index)
      if (block.type === 'text' && typeof block.text === 'string') {
        if (turn.completed.has(partKey(assistantMessageID, index, 'text'))) return
        turn.completed.add(partKey(assistantMessageID, index, 'text'))
        this.emit('thread.text.ended', {
          threadID: turn.threadID,
          assistantMessageID,
          ordinal,
          text: block.text,
        })
        return
      }
      if (block.type === 'thinking' && typeof block.thinking === 'string') {
        if (turn.completed.has(partKey(assistantMessageID, index, 'thinking'))) return
        turn.completed.add(partKey(assistantMessageID, index, 'thinking'))
        this.emit('thread.reasoning.ended', {
          threadID: turn.threadID,
          assistantMessageID,
          ordinal,
          text: block.thinking,
        })
        return
      }
      if (block.type === 'toolCall' && typeof block.id === 'string') {
        if (turn.tools.has(block.id)) return
        turn.tools.add(block.id)
        this.emit('thread.tool.input.started', {
          threadID: turn.threadID,
          assistantMessageID,
          id: block.id,
          name: typeof block.name === 'string' ? block.name : 'tool',
        })
        this.emit('thread.tool.input.ended', {
          threadID: turn.threadID,
          assistantMessageID,
          id: block.id,
          text: JSON.stringify(isRecord(block.arguments) ? block.arguments : {}),
        })
      }
    })
    const usage = isRecord(message.usage) ? message.usage : undefined
    const finish = finishOf(typeof message.stopReason === 'string' ? message.stopReason : undefined)
    if (!turn.endedSteps.has(assistantMessageID)) {
      turn.endedSteps.add(assistantMessageID)
      this.emit('thread.step.ended', {
        threadID: turn.threadID,
        assistantMessageID,
        finish,
        ...(typeof message.stopReason === 'string' ? { rawFinish: message.stopReason } : {}),
        cost: usageCost(usage),
        tokens: usageTokens(usage),
      })
    }
    if (message.stopReason === 'error' && typeof message.errorMessage === 'string') {
      turn.failed = message.errorMessage
    }
  }

  private onToolStart(turn: ActiveTurn, event: PiRpcRecord): void {
    const id = typeof event.toolCallId === 'string' ? event.toolCallId : undefined
    if (!id) return
    const assistantMessageID = turn.assistantMessageID ?? this.ensureToolStep(turn)
    const input = isRecord(event.args) ? event.args : {}
    turn.tools.add(id)
    this.emit('thread.tool.called', {
      threadID: turn.threadID,
      assistantMessageID,
      id,
      ...(typeof event.toolName === 'string' ? { name: event.toolName } : {}),
      input: input as Record<string, ClaraJsonValue>,
      executed: true,
    })
  }

  private onToolUpdate(turn: ActiveTurn, event: PiRpcRecord): void {
    const id = typeof event.toolCallId === 'string' ? event.toolCallId : undefined
    if (!id || !turn.assistantMessageID) return
    const output = toolOutput(event.partialResult)
    if (!output) return
    this.emit('thread.tool.progress', {
      threadID: turn.threadID,
      assistantMessageID: turn.assistantMessageID,
      id,
      metadata: { output },
    })
  }

  private onToolEnd(turn: ActiveTurn, event: PiRpcRecord): void {
    const id = typeof event.toolCallId === 'string' ? event.toolCallId : undefined
    if (!id) return
    const assistantMessageID = turn.assistantMessageID ?? this.ensureToolStep(turn)
    const result = isRecord(event.result) ? event.result : undefined
    const content = toolContentOf(result?.content as PiMessage['content'])
    if (event.isError === true) {
      this.emit('thread.tool.failed', {
        threadID: turn.threadID,
        assistantMessageID,
        id,
        error: {
          type: 'tool_error',
          message: messageText(result?.content as PiMessage['content']),
        },
        content,
        executed: true,
      })
      return
    }
    const plan = planOf(
      typeof event.toolName === 'string' ? event.toolName : undefined,
      result?.details
    )
    this.emit('thread.tool.success', {
      threadID: turn.threadID,
      assistantMessageID,
      id,
      content,
      ...(plan ? { metadata: planMetadata(plan) } : {}),
      executed: true,
    })
  }

  private onCompactionEnd(turn: ActiveTurn, event: PiRpcRecord): void {
    const result = isRecord(event.result) ? event.result : undefined
    const reason = event.reason === 'manual' ? 'manual' : 'auto'
    if (!result) {
      this.emit('thread.compaction.failed', {
        threadID: turn.threadID,
        reason,
        error: {
          type: 'pi_error',
          message:
            typeof event.errorMessage === 'string' ? event.errorMessage : 'Compaction failed',
        },
      })
      return
    }
    const usage = isRecord(result.usage) ? result.usage : undefined
    this.emit('thread.compaction.ended', {
      threadID: turn.threadID,
      reason,
      text: typeof result.summary === 'string' ? result.summary : 'Context compacted',
      cost: usageCost(usage),
      tokens: usageTokens(usage),
    })
  }

  private onRetryStart(turn: ActiveTurn, event: PiRpcRecord): void {
    const attempt = typeof event.attempt === 'number' ? event.attempt : 1
    const message = typeof event.errorMessage === 'string' ? event.errorMessage : 'Retrying'
    const delay = typeof event.delayMs === 'number' ? event.delayMs : 1_000
    const assistantMessageID = turn.assistantMessageID ?? `pi-retry-${Date.now()}`
    this.emit('thread.retry.scheduled', {
      threadID: turn.threadID,
      assistantMessageID,
      attempt,
      at: Date.now() + delay,
      error: { type: 'pi_retry', message },
    })
    this.emit('thread.status', {
      threadID: turn.threadID,
      status: {
        type: 'retry',
        attempt,
        message,
        next: Date.now() + delay,
      },
    })
  }

  private onUiRequest(handle: PiSessionHandle, request: PiUiRequest): void {
    const turn = this.turns.get(handle.sessionID)
    if (!turn || this.closed) return
    const method = request.method
    if (method === 'confirm') {
      const title = typeof request.title === 'string' ? request.title : 'Confirm'
      const message = typeof request.message === 'string' ? request.message : ''
      // Pi has no native "don't ask again", so the adapter remembers an always
      // reply for the same confirmation within the thread.
      const approvalKey = `${title}\n${message}`
      if (this.alwaysApproved.get(handle.sessionID)?.has(approvalKey)) {
        handle.client.respond({ id: request.id, confirmed: true })
        return
      }
      const requestID = `pi-ui-${request.id}`
      const permission: ClaraPermissionRequest = {
        id: requestID,
        threadID: handle.sessionID,
        action: 'extension',
        resources: [title],
        message: [title, message].filter(Boolean).join('\n\n'),
        metadata: { method: 'confirm', extensionRequestID: request.id },
      }
      const timer = setTimeout(() => {
        this.pendingPermissions.delete(requestID)
        handle.client.respond({ id: request.id, cancelled: true })
        this.emit('permission.replied', {
          threadID: handle.sessionID,
          requestID,
          reply: 'reject',
        })
      }, uiTimeout(request.timeout))
      timer.unref?.()
      this.pendingPermissions.set(requestID, {
        request: permission,
        threadID: handle.sessionID,
        directory: handle.cwd,
        requestID: request.id,
        approvalKey,
        timer,
      })
      this.emit('permission.asked', permission)
      return
    }
    if (method !== 'select' && method !== 'input' && method !== 'editor') return
    const form = uiForm(handle.sessionID, request)
    if (!form) return
    const timer = setTimeout(() => {
      this.pendingForms.delete(form.id)
      handle.client.respond({ id: request.id, cancelled: true })
      this.emit('form.cancelled', { id: form.id, threadID: handle.sessionID })
    }, uiTimeout(request.timeout))
    timer.unref?.()
    this.pendingForms.set(form.id, {
      form,
      threadID: handle.sessionID,
      directory: handle.cwd,
      requestID: request.id,
      timer,
    })
    this.emit('form.created', { form })
  }

  private onExit(handle: PiSessionHandle): void {
    const turn = this.turns.get(handle.sessionID)
    if (!turn) return
    this.fail(turn, new Error('The Pi process exited'))
  }

  private settle(turn: ActiveTurn, aborted: boolean): void {
    if (!this.turns.has(turn.threadID)) return
    const queuedCompact = turn.queue.find((entry) => entry.action === 'compact')
    this.turns.delete(turn.threadID)
    this.manager.markBusy(turn.handle, false)
    this.cancelUiRequests(turn.threadID, 'The run finished')
    this.worktrees.check(turn.threadID, turn.handle.cwd)
    if (turn.assistantMessageID && !turn.endedSteps.has(turn.assistantMessageID)) {
      turn.endedSteps.add(turn.assistantMessageID)
      this.emit('thread.step.ended', {
        threadID: turn.threadID,
        assistantMessageID: turn.assistantMessageID,
        finish: 'stop',
        cost: 0,
        tokens: emptyTokens(),
      })
    }
    if (turn.interrupted || aborted) {
      this.emit('thread.execution.interrupted', { threadID: turn.threadID, reason: 'user' })
    } else if (turn.failed) {
      this.emit('thread.execution.failed', {
        threadID: turn.threadID,
        error: { type: 'pi_error', message: turn.failed },
      })
    } else {
      this.emit('thread.execution.succeeded', { threadID: turn.threadID })
    }
    this.emit('thread.status', { threadID: turn.threadID, status: { type: 'idle' } })
    this.emit('thread.idle', { threadID: turn.threadID })
    void this.emitUsage(turn.threadID)
    if (queuedCompact && !turn.failed && !turn.interrupted && !aborted) {
      this.emit('thread.inbox.delivered', {
        threadID: turn.threadID,
        inboxID: queuedCompact.item.id,
        item: queuedCompact.item,
      })
      this.afterSettle(() => this.compactNow(turn.threadID, undefined))
    } else if (queuedCompact) {
      this.emit('thread.inbox.cancelled', {
        threadID: turn.threadID,
        inboxID: queuedCompact.item.id,
      })
    }
  }

  private fail(turn: ActiveTurn, cause: unknown): void {
    if (!this.turns.has(turn.threadID)) return
    const message = cause instanceof Error ? cause.message : String(cause)
    this.turns.delete(turn.threadID)
    this.manager.markBusy(turn.handle, false)
    this.cancelUiRequests(turn.threadID, 'The run failed')
    this.worktrees.check(turn.threadID, turn.handle.cwd)
    if (turn.assistantMessageID && !turn.endedSteps.has(turn.assistantMessageID)) {
      turn.endedSteps.add(turn.assistantMessageID)
      this.emit('thread.step.failed', {
        threadID: turn.threadID,
        assistantMessageID: turn.assistantMessageID,
        error: { type: 'pi_error', message },
      })
    }
    this.emit('thread.execution.failed', {
      threadID: turn.threadID,
      error: { type: 'pi_error', message },
    })
    this.emit('thread.status', { threadID: turn.threadID, status: { type: 'idle' } })
    this.emit('thread.idle', { threadID: turn.threadID })
    void this.emitUsage(turn.threadID)
  }

  private async emitUsage(threadID: string): Promise<void> {
    try {
      const { session } = await this.threads.read(threadID)
      const usage = sessionUsage(session.entries)
      this.emit('thread.usage.updated', {
        threadID,
        cost: usage.cost,
        tokens: usage.tokens,
      })
    } catch {
      // Usage is best-effort; the next session read will refresh it.
    }
  }

  private startStep(
    turn: ActiveTurn,
    assistantMessageID: string,
    model: { id: string; providerID: string }
  ): void {
    if (turn.assistantMessageID === assistantMessageID) {
      turn.assistantModel = model
      return
    }
    if (turn.assistantMessageID && !turn.endedSteps.has(turn.assistantMessageID)) {
      turn.endedSteps.add(turn.assistantMessageID)
      this.emit('thread.step.ended', {
        threadID: turn.threadID,
        assistantMessageID: turn.assistantMessageID,
        finish: 'tool-calls',
        cost: 0,
        tokens: emptyTokens(),
      })
    }
    turn.assistantMessageID = assistantMessageID
    turn.assistantModel = model
    turn.ordinals.clear()
    turn.nextOrdinal = 0
    turn.completed.clear()
    turn.tools.clear()
    turn.toolByIndex.clear()
    this.emit('thread.step.started', {
      threadID: turn.threadID,
      assistantMessageID,
      agent: 'pi',
      model,
      started: Date.now(),
    })
  }

  private ensureToolStep(turn: ActiveTurn): string {
    const id = `pi-tools-${Date.now()}`
    this.startStep(turn, id, turn.assistantModel ?? modelOf({}, turn.handle.state.model))
    return id
  }

  private ordinalFor(turn: ActiveTurn, index: number): number {
    const existing = turn.ordinals.get(index)
    if (existing !== undefined) return existing
    const ordinal = turn.nextOrdinal++
    turn.ordinals.set(index, ordinal)
    return ordinal
  }

  private cancelUiRequests(threadID: string, reason: string): void {
    for (const [id, pending] of this.pendingPermissions) {
      if (pending.threadID !== threadID) continue
      clearTimeout(pending.timer)
      this.pendingPermissions.delete(id)
      this.handleFor(threadID)?.client.respond({ id: pending.requestID, cancelled: true })
      this.emit('permission.replied', { threadID, requestID: id, reply: 'reject' })
      this.logger.error('cancelled extension confirmation', reason)
    }
    for (const [id, pending] of this.pendingForms) {
      if (pending.threadID !== threadID) continue
      clearTimeout(pending.timer)
      this.pendingForms.delete(id)
      this.emit('form.cancelled', { id, threadID })
      this.handleFor(threadID)?.client.respond({ id: pending.requestID, cancelled: true })
    }
  }

  private afterSettle(action: () => Promise<void>): void {
    const timer = setTimeout(() => {
      void action().catch((cause: unknown) => {
        this.logger.error(
          'deferred compaction failed',
          cause instanceof Error ? cause.message : String(cause)
        )
      })
    }, 0)
    timer.unref?.()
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

function uiTimeout(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return UI_TIMEOUT_MS
  return Math.min(value + 500, UI_TIMEOUT_MS)
}

function assistantID(message: Record<string, unknown>): string | undefined {
  const timestamp = message.timestamp
  if (typeof timestamp !== 'number') return undefined
  return `pi-a-${timestamp}`
}

function modelOf(
  message: Record<string, unknown>,
  fallback?: { id: string; name: string; provider: string }
): { id: string; providerID: string } {
  return {
    id: typeof message.model === 'string' ? message.model : (fallback?.id ?? 'unknown'),
    providerID:
      typeof message.provider === 'string' ? message.provider : (fallback?.provider ?? 'pi'),
  }
}

function partKey(assistantMessageID: string, index: number, kind: string): string {
  return `${assistantMessageID}:${index}:${kind}`
}

function usageCost(usage: Record<string, unknown> | undefined): number {
  const cost = usage?.cost
  if (!isRecord(cost)) return 0
  return typeof cost.total === 'number' ? cost.total : 0
}

function usageTokens(usage: Record<string, unknown> | undefined): ClaraTokenUsage {
  if (!usage) return emptyTokens()
  return {
    input: numberOrZero(usage.input),
    output: numberOrZero(usage.output),
    reasoning: numberOrZero(usage.reasoning),
    cache: {
      read: numberOrZero(usage.cacheRead),
      write: numberOrZero(usage.cacheWrite),
    },
  }
}

function emptyTokens(): ClaraTokenUsage {
  return { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function toolOutput(result: unknown): string | undefined {
  if (!isRecord(result)) return undefined
  const text = messageText(result.content as PiMessage['content'])
  return text.trim() ? text : undefined
}

function uiForm(threadID: string, request: PiUiRequest): ClaraForm | undefined {
  const id = `pi-form-${request.id}`
  const title =
    typeof request.title === 'string'
      ? request.title
      : request.method === 'select'
        ? 'Choose an option'
        : 'Enter a value'
  if (request.method === 'select') {
    const options = Array.isArray(request.options)
      ? request.options.filter((option): option is string => typeof option === 'string')
      : []
    if (options.length === 0) return undefined
    return {
      id,
      threadID,
      title,
      fields: [
        {
          key: 'value',
          type: 'string',
          title,
          ...(typeof request.message === 'string' ? { description: request.message } : {}),
          options: options.map((option) => ({ value: option, label: option })),
        },
      ],
    }
  }
  return {
    id,
    threadID,
    title,
    fields: [
      {
        key: 'value',
        type: 'string',
        title,
        ...(typeof request.message === 'string' ? { description: request.message } : {}),
        ...(typeof request.placeholder === 'string' ? { placeholder: request.placeholder } : {}),
        ...(typeof request.prefill === 'string' ? { default: request.prefill } : {}),
      },
    ],
  }
}

function boundaryIndex(
  branch: ReturnType<typeof activeBranch>,
  messageID: string,
  prompts: Map<number, PromptIdentity>
): number {
  let target: string | undefined
  if (messageID.startsWith('pi-a-')) {
    target = messageID.slice('pi-a-'.length)
  } else if (messageID.startsWith('pi-u-')) {
    target = messageID.slice('pi-u-'.length)
  } else {
    for (const [timestamp, identity] of prompts) {
      if (identity.id === messageID) {
        target = String(timestamp)
        break
      }
    }
  }
  if (target && /^\d+$/.test(target)) {
    const timestamp = Number(target)
    const index = branch.findIndex(
      (entry) => entry.type === 'message' && entry.message?.timestamp === timestamp
    )
    if (index >= 0) return index
  }
  const direct = branch.findIndex((entry) => entry.id === messageID)
  if (direct >= 0) return direct
  return branch.length
}

const MAX_TEXT_LENGTH = 256 * 1024

function composePrompt(
  text: string,
  files: unknown[] | undefined
): { message: string; images: PiImage[] } {
  const images: PiImage[] = []
  const notes: string[] = []
  for (const file of files ?? []) {
    if (!isRecord(file)) continue
    const uri = typeof file.uri === 'string' ? file.uri : undefined
    if (!uri) continue
    const inline = readInlineFile(uri)
    if (inline) {
      const name = typeof file.name === 'string' ? file.name : undefined
      if (inline.kind === 'image') {
        images.push({ type: 'image', data: inline.data, mimeType: inline.mime })
      } else if (inline.kind === 'text') {
        const content = inline.text.slice(0, MAX_TEXT_LENGTH)
        notes.push(`<file name="${name ?? 'attachment'}">\n${content}\n</file>`)
      } else {
        throw new AdapterError(
          400,
          'unsupported',
          `Pi cannot read ${name ?? 'this attachment'} (${inline.mime}). Attach an image or a text file`
        )
      }
      continue
    }
    const path = uri.startsWith('file://') ? fileURLToPath(uri) : uri
    const mime = typeof file.mime === 'string' ? file.mime : ''
    try {
      const stats = statSync(path)
      if (stats.size > 10 * 1024 * 1024) {
        notes.push(`[attached file ${path} is too large to include]`)
        continue
      }
      if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(path)) {
        const data = readFileSync(path).toString('base64')
        images.push({
          type: 'image',
          data,
          mimeType: mime.startsWith('image/') ? mime : 'image/png',
        })
        continue
      }
      if (mime.startsWith('text/') || /\.(md|txt|json|ya?ml|ts|tsx|js|jsx|css|html)$/i.test(path)) {
        const content = readFileSync(path, 'utf8').slice(0, MAX_TEXT_LENGTH)
        notes.push(`<file path="${path}">\n${content}\n</file>`)
        continue
      }
      notes.push(`[attached file: ${path}${mime ? ` (${mime})` : ''}]`)
    } catch {
      notes.push(`[attached file ${uri} could not be read]`)
    }
  }
  return {
    message: [text, ...notes].filter(Boolean).join('\n\n'),
    images,
  }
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

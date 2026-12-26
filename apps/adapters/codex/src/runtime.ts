import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { AdapterError, ThreadWorktreeTracker } from '@clara/adapter-runtime'
import type {
  ClaraForm,
  ClaraFormField,
  ClaraFormValue,
  ClaraModelRef,
  ClaraPermissionRequest,
  ClaraThreadInboxSynthetic,
  ClaraThreadInboxSyntheticPayload,
  ClaraThreadInboxUser,
  ClaraThreadInboxUserPayload,
  ClaraTokenUsage,
} from '@clara/api-contract'
import { AppServer } from './client.ts'
import { Catalog } from './catalog.ts'
import { Events } from './events.ts'
import type { CodexInput, CodexItem, CodexThread, CodexTokens, CodexTurn } from './protocol.ts'
import { Modes, requestedMode, type CodexMode, type ModeSelection } from './modes.ts'
import { PromptProvenance } from './provenance.ts'
import { Telemetry } from './telemetry.ts'
import { Threads } from './threads.ts'
import { codexError, part, replyID, tokens, userItemID } from './transcript.ts'

type Delivery = 'queue' | 'steer'
type Prompt = {
  text: string
  files?: { uri: string; mime?: string; name?: string }[]
  skills?: { id: string }[]
  delivery?: Delivery
  origin?: ClaraThreadInboxUserPayload['origin']
}
type Submission = {
  item: ClaraThreadInboxUser | ClaraThreadInboxSynthetic
  input: CodexInput[]
  mode?: CodexMode
}
type Turn = {
  thread: CodexThread
  value: CodexTurn
  model: ClaraModelRef
  reply?: Reply
  followupID?: string
  itemReplies: Map<string, Reply>
  tokens: ClaraTokenUsage
  compacting: boolean
  mode: CodexMode
}
type Reply = { id: string; ordinals: Map<string, number> }
type ItemEvent = {
  threadId: string
  turnId: string
  item: CodexItem
  startedAtMs?: number
  completedAtMs?: number
}
type DeltaEvent = { threadId: string; turnId: string; itemId: string; delta: string }
type RequestID = string | number
type Permission = { rpcID: RequestID; request: ClaraPermissionRequest }
type Question = {
  id: string
  header: string
  question: string
  isOther: boolean
  isSecret: boolean
  options: { label: string; description: string }[] | null
}
type Form = { rpcID: RequestID; form: ClaraForm }

export class Runtime {
  readonly rpc: AppServer
  readonly catalog: Catalog
  readonly threads: Threads
  readonly events = new Events()
  readonly modes: Modes
  readonly provenance: PromptProvenance
  private readonly running = new Map<string, Turn>()
  private readonly queues = new Map<string, Submission[]>()
  private readonly submissions = new Map<string, Promise<unknown>>()
  private readonly approvals = new Map<string, Permission>()
  private readonly questions = new Map<string, Form>()
  private readonly worktrees = new ThreadWorktreeTracker((threadID, directory) => {
    this.events.emit('thread.worktree.changed', {
      threadID,
      worktree: directory ? { directory } : null,
    })
  })

  constructor(
    binary: string,
    version: string,
    provenanceDir?: string,
    modeDir?: string,
    telemetryDir?: string
  ) {
    this.modes = new Modes(modeDir)
    this.provenance = new PromptProvenance(provenanceDir)
    this.rpc = new AppServer(
      binary,
      version,
      (message) => this.receive(message),
      () => this.disconnected()
    )
    this.catalog = new Catalog(this.rpc)
    this.threads = new Threads(
      this.rpc,
      this.catalog,
      this.events,
      version,
      (id) => this.running.get(id)?.value,
      this.provenance,
      this.modes,
      new Telemetry(telemetryDir)
    )
  }

  close(): void {
    this.rpc.close()
  }

  active() {
    return Object.fromEntries([...this.running.keys()].map((id) => [id, { type: 'running' }]))
  }

  inbox(threadID: string) {
    return this.queues.get(threadID)?.map(({ item }) => item) ?? []
  }

  cancelInbox(threadID: string, id: string): void {
    const queue = this.queues.get(threadID)
    const index = queue?.findIndex(({ item }) => item.id === id) ?? -1
    if (!queue || index < 0)
      throw new AdapterError(404, 'InboxItemNotFoundError', 'Queued prompt was not found')
    queue.splice(index, 1)
    if (!queue.length) this.queues.delete(threadID)
    this.events.emit('thread.inbox.cancelled', { threadID, inboxID: id })
  }

  async prompt(threadID: string, prompt: Prompt): Promise<ClaraThreadInboxUser> {
    const files = prompt.files ?? []
    if (!Array.isArray(files) || files.some((file) => typeof file?.uri !== 'string')) {
      throw new AdapterError(400, 'invalid_request', 'Each attachment needs a file URI')
    }
    if (typeof prompt.text !== 'string' || (!prompt.text.trim() && !files.length)) {
      throw new AdapterError(400, 'invalid_request', 'A prompt or attachment is required')
    }
    const item: ClaraThreadInboxUser = {
      id: randomUUID(),
      threadID,
      type: 'user',
      time: { created: Date.now() },
      delivery: prompt.delivery ?? 'steer',
      payload: {
        text: prompt.text,
        origin: prompt.origin,
        ...(files.length
          ? {
              files: files.map(({ uri, mime, name }) => ({
                data: '',
                mime: mime ?? 'application/octet-stream',
                source: { type: 'uri', uri },
                name,
              })),
            }
          : {}),
      },
    }
    const skills = prompt.skills?.length
      ? (await this.catalog.skills((await this.threads.read(threadID)).cwd)).data.filter(({ id }) =>
          prompt.skills?.some((skill) => skill.id === id)
        )
      : []
    if (skills.length !== (prompt.skills?.length ?? 0)) {
      throw new AdapterError(400, 'invalid_request', 'A selected Codex skill is unavailable')
    }
    const submission = {
      item,
      input: [
        { type: 'text', text: prompt.text, text_elements: [] } satisfies CodexInput,
        ...files.map(attachment),
        ...skills.map(({ name, path }): CodexInput => ({ type: 'skill', name, path })),
      ],
    }
    await this.submit(threadID, submission)
    return item
  }

  async synthetic(
    threadID: string,
    input: ClaraThreadInboxSyntheticPayload & { delivery?: Delivery }
  ) {
    const { text, description, metadata, origin, delivery = 'steer' } = input
    if (typeof text !== 'string' || !text.trim())
      throw new AdapterError(400, 'invalid_request', 'A prompt is required')
    const item: ClaraThreadInboxSynthetic = {
      id: randomUUID(),
      threadID,
      type: 'synthetic',
      time: { created: Date.now() },
      delivery,
      payload: { text, description, metadata, origin },
    }
    await this.submit(threadID, { item, input: [{ type: 'text', text, text_elements: [] }] })
    return item
  }

  private async submit(threadID: string, submission: Submission) {
    const { item } = submission
    if (item.delivery !== 'queue' && item.delivery !== 'steer') {
      throw new AdapterError(400, 'invalid_request', 'Choose queue or steer for Codex prompts')
    }
    await this.serialize(threadID, async () => {
      const active = this.running.get(threadID)
      submission.mode = this.modes.get(threadID)
      if (
        active &&
        (item.delivery === 'queue' ||
          active.compacting ||
          active.mode !== (submission.mode ?? 'default'))
      ) {
        const queue = this.queues.get(threadID) ?? []
        if (item.delivery === 'steer') item.delivery = 'queue'
        queue.push(submission)
        this.queues.set(threadID, queue)
        this.events.emit('thread.inbox.enqueued', { threadID, inboxID: item.id, item })
      } else {
        await this.deliver(threadID, submission, active)
      }
    })
  }

  async setMode(threadID: string, selection: ModeSelection) {
    return this.serialize(threadID, async () => {
      const selected = requestedMode(selection)
      await this.threads.read(threadID)
      const mode = this.modes.set(threadID, selected)
      this.events.emit('thread.mode.selected', { threadID, mode })
      return mode
    })
  }

  async interrupt(threadID: string) {
    return this.serialize(threadID, async () => {
      const turn = this.running.get(threadID)
      if (!turn?.value.id) return { interrupted: false }
      await this.rpc.request('turn/interrupt', { threadId: threadID, turnId: turn.value.id })
      return { interrupted: true }
    })
  }

  async compact(threadID: string) {
    return this.serialize(threadID, async () => {
      if (this.running.has(threadID)) {
        throw new AdapterError(
          409,
          'thread_busy',
          'Wait for the Codex turn to finish before compacting'
        )
      }
      const thread = await this.threads.resume(threadID)
      const item = {
        id: randomUUID(),
        threadID,
        type: 'compaction' as const,
        payload: {},
        delivery: 'steer' as const,
        time: { created: Date.now() },
      }
      const turn = this.begin(thread, true)
      this.events.emit('thread.compaction.started', { threadID, reason: 'manual' })
      try {
        await this.rpc.request('thread/compact/start', { threadId: threadID })
      } catch (error) {
        this.fail(threadID, turn, error)
        throw error
      }
      return item
    })
  }

  permissions(directory?: string) {
    return Array.from(this.approvals.values(), ({ request }) => request).filter(
      (request) => !directory || this.running.get(request.threadID)?.thread.cwd === directory
    )
  }

  replyPermission(threadID: string, id: string, decision: 'once' | 'always' | 'reject') {
    const pending = this.approvals.get(id)
    if (!pending || pending.request.threadID !== threadID) {
      throw new AdapterError(
        404,
        'PermissionNotFoundError',
        'The Codex approval request is no longer pending'
      )
    }
    const decisions = { once: 'accept', always: 'acceptForSession', reject: 'decline' }
    if (!Object.hasOwn(decisions, decision)) {
      throw new AdapterError(400, 'invalid_request', 'A valid approval decision is required')
    }
    this.approvals.delete(id)
    this.rpc.respond(pending.rpcID, { decision: decisions[decision] })
    this.events.emit('permission.replied', { threadID, requestID: id, reply: decision })
  }

  forms(threadID: string) {
    return Array.from(this.questions.values(), ({ form }) => form).filter(
      (form) => form.threadID === threadID
    )
  }

  replyForm(threadID: string, id: string, answer?: Record<string, ClaraFormValue>): void {
    const pending = this.questions.get(id)
    if (!pending || pending.form.threadID !== threadID) {
      throw new AdapterError(404, 'FormNotFoundError', 'The Codex question is no longer pending')
    }
    const answers = Object.fromEntries(
      pending.form.fields.flatMap((field) => {
        const value = answer?.[field.key]
        return typeof value === 'string' ? [[field.key, { answers: [value] }]] : []
      })
    )
    this.questions.delete(id)
    this.rpc.respond(pending.rpcID, { answers })
    if (answer) this.events.emit('form.replied', { threadID, id, answer })
    else this.events.emit('form.cancelled', { threadID, id })
  }

  private serialize<T>(threadID: string, operation: () => Promise<T>): Promise<T> {
    const next = (this.submissions.get(threadID) ?? Promise.resolve()).then(operation, operation)
    this.submissions.set(threadID, next)
    return next.finally(() => {
      if (this.submissions.get(threadID) === next) this.submissions.delete(threadID)
    })
  }

  private async deliver(
    threadID: string,
    { item, input, mode }: Submission,
    active?: Turn
  ): Promise<void> {
    // Record origin before handing the prompt to Codex so a disconnect cannot
    // make automated input appear to be a person's message in native history.
    if (item.type === 'synthetic') {
      this.provenance.record(item.id, { type: item.type, payload: item.payload })
    } else if (item.payload.origin) {
      this.provenance.record(item.id, { type: item.type, origin: item.payload.origin })
    }
    if (active) {
      await this.rpc.request('turn/steer', {
        threadId: threadID,
        expectedTurnId: active.value.id,
        clientUserMessageId: item.id,
        input,
      })
    } else {
      const thread = await this.threads.resume(threadID)
      const model = await this.threads.turnModel(thread)
      if (mode === 'plan' && model.id === 'unknown') {
        throw new AdapterError(
          503,
          'model_unavailable',
          'Codex did not report a model for Plan mode'
        )
      }
      // A queued prompt carries the selection it had when submitted.
      const applyMode = mode !== undefined || this.modes.get(threadID) !== undefined
      const turn = this.begin(thread, false, mode ?? 'default', model)
      try {
        const result = await this.rpc.request<{ turn: CodexTurn }>('turn/start', {
          threadId: threadID,
          clientTurnId: item.id,
          clientUserMessageId: item.id,
          input,
          ...(applyMode && turn.model.id !== 'unknown'
            ? {
                collaborationMode: {
                  mode: turn.mode,
                  settings: {
                    model: turn.model.id,
                    reasoning_effort: turn.model.variant ?? null,
                    developer_instructions: null,
                  },
                },
              }
            : {}),
          ...(turn.model.id !== 'unknown' ? { model: turn.model.id } : {}),
          ...(turn.model.variant ? { effort: turn.model.variant } : {}),
        })
        turn.value.id ||= result.turn.id
        this.threads.delivered(threadID)
      } catch (error) {
        this.fail(threadID, turn, error)
        throw error
      }
      if (thread.name) void this.threads.saveTitle(thread).catch(() => {})
    }
    this.events.emit('thread.inbox.delivered', { threadID, inboxID: item.id, item })
    if (item.type === 'synthetic') {
      const { text, description, metadata } = item.payload
      this.events.emit('thread.synthetic', { threadID, text, description, metadata })
    }
  }

  private begin(
    thread: CodexThread,
    compacting: boolean,
    mode = this.modes.get(thread.id) ?? 'default',
    model = this.threads.model(thread)
  ): Turn {
    const turn: Turn = {
      thread,
      value: {
        id: '',
        status: 'inProgress',
        startedAt: Math.floor(Date.now() / 1000),
        completedAt: null,
        error: null,
        items: [],
      },
      model,
      itemReplies: new Map(),
      tokens: tokens(),
      compacting,
      mode,
    }
    this.running.set(thread.id, turn)
    this.events.emit('thread.execution.started', { threadID: thread.id })
    this.events.emit('thread.status', { threadID: thread.id, status: { type: 'busy' } })
    return turn
  }

  private receive(message: { id?: RequestID; method: string; params?: unknown }): void {
    if (!message.params || typeof message.params !== 'object') {
      if (message.id !== undefined) this.rpc.reject(message.id)
      return
    }
    const { threadId } = message.params as { threadId?: string }
    const turn = threadId ? this.running.get(threadId) : undefined
    if (message.id !== undefined) {
      if (turn) this.serverRequest(message.id, message.method, turn, message.params)
      else this.rpc.reject(message.id)
      return
    }
    if (!threadId) return
    if (message.method === 'thread/name/updated') {
      const { threadName } = message.params as { threadName?: string }
      if (threadName) this.events.emit('thread.renamed', { threadID: threadId, title: threadName })
    }
    if (message.method === 'thread/tokenUsage/updated') {
      const { tokenUsage, turnId } = message.params as {
        tokenUsage: { last: CodexTokens; total: CodexTokens; modelContextWindow: number | null }
        turnId: string
      }
      if (turn && (!turn.value.id || turn.value.id === turnId))
        turn.tokens = tokens(tokenUsage.last)
      this.events.emit('thread.usage.updated', {
        threadID: threadId,
        cost: this.threads.telemetry.read(threadId).cost ?? 0,
        ...this.threads.telemetry.usage(
          threadId,
          tokenUsage.total,
          tokenUsage.last,
          tokenUsage.modelContextWindow
        ),
      })
      return
    }
    if (!turn) return
    const { turnId } = message.params as { turnId?: string }
    if (turnId && turn.value.id && turnId !== turn.value.id) return
    switch (message.method) {
      case 'turn/started': {
        const { turn: started } = message.params as { turn: CodexTurn }
        turn.value.id ||= started.id
        break
      }
      case 'turn/completed': {
        const { turn: completed } = message.params as { turn: CodexTurn }
        if (turn.value.id && turn.value.id !== completed.id) break
        this.finish(threadId, turn, completed.status, completed.error?.message)
        break
      }
      case 'item/started':
      case 'item/completed':
        this.item(turn, message.params as ItemEvent, message.method === 'item/completed')
        break
      case 'item/agentMessage/delta':
      case 'item/plan/delta':
        this.delta(turn, message.params as DeltaEvent, 'text')
        break
      case 'item/reasoning/summaryTextDelta':
        this.delta(turn, message.params as DeltaEvent, 'reasoning')
        break
      case 'serverRequest/resolved':
        this.clearRequests(threadId, (message.params as { requestId: RequestID }).requestId)
        break
    }
  }

  private step(turn: Turn, turnID: string, itemID: string, started: number) {
    turn.value.id ||= turnID
    const known = turn.itemReplies.get(itemID)
    if (known) return known
    if (!turn.reply) {
      turn.reply = { id: replyID(turnID, turn.followupID), ordinals: new Map() }
      this.events.emit('thread.step.started', {
        threadID: turn.thread.id,
        assistantMessageID: turn.reply.id,
        model: turn.model,
        agent: 'Codex',
        started,
      })
    }
    turn.itemReplies.set(itemID, turn.reply)
    return turn.reply
  }

  private ordinal(turn: Turn, reply: Reply, id: string, kind: 'text' | 'reasoning') {
    const existing = reply.ordinals.get(id)
    if (existing !== undefined) return existing
    const ordinal = reply.ordinals.size
    reply.ordinals.set(id, ordinal)
    this.events.emit(kind === 'text' ? 'thread.text.started' : 'thread.reasoning.started', {
      threadID: turn.thread.id,
      assistantMessageID: reply.id,
      ordinal,
    })
    return ordinal
  }

  private delta(turn: Turn, event: DeltaEvent, kind: 'text' | 'reasoning') {
    const reply = this.step(turn, event.turnId, event.itemId, Date.now())
    const ordinal = this.ordinal(turn, reply, event.itemId, kind)
    this.events.emit(kind === 'text' ? 'thread.text.delta' : 'thread.reasoning.delta', {
      threadID: turn.thread.id,
      assistantMessageID: reply.id,
      ordinal,
      delta: event.delta,
    })
  }

  private item(turn: Turn, event: ItemEvent, complete: boolean) {
    const { item, turnId } = event
    if (item.type === 'commandExecution') {
      const observed = this.threads.telemetry.observeDirectory(
        turn.thread.id,
        turn.thread.cwd,
        item.cwd
      )
      if (observed !== undefined) {
        this.events.emit('thread.worktree.changed', {
          threadID: turn.thread.id,
          worktree: observed ? { directory: observed } : null,
        })
      }
    }
    const time = complete ? event.completedAtMs : event.startedAtMs
    const index = turn.value.items.findIndex(({ id }) => id === item.id)
    const previous = turn.value.items[index]
    const current = {
      ...item,
      startedAtMs: previous?.startedAtMs ?? item.startedAtMs ?? event.startedAtMs ?? time,
      ...(complete ? { completedAtMs: time ?? Date.now() } : {}),
    }
    if (index < 0) turn.value.items.push(current)
    else turn.value.items[index] = current
    if (item.type === 'userMessage') {
      if (!previous && turn.reply) {
        this.events.emit('thread.step.ended', {
          threadID: turn.thread.id,
          assistantMessageID: turn.reply.id,
          finish: 'tool-calls',
          cost: 0,
          tokens: turn.tokens,
        })
        turn.reply = undefined
        turn.followupID = userItemID(item)
      } else if (!previous && turn.followupID) {
        turn.followupID = userItemID(item)
      }
      return
    }
    if (item.type === 'contextCompaction' && complete && !turn.compacting) {
      this.events.emit('thread.compaction.ended', {
        threadID: turn.thread.id,
        reason: 'auto',
        text: 'Context compacted',
      })
      return
    }
    const content = part(current, time ?? Date.now(), complete)
    if (!content) return
    const reply = this.step(turn, turnId, item.id, current.startedAtMs ?? Date.now())
    const base = { threadID: turn.thread.id, assistantMessageID: reply.id }
    if (content.type !== 'tool') {
      const ordinal = this.ordinal(turn, reply, item.id, content.type)
      if (complete) {
        this.events.emit(content.type === 'text' ? 'thread.text.ended' : 'thread.reasoning.ended', {
          ...base,
          ordinal,
          text: content.text,
        })
      }
      return
    }
    const { id, name, state, executed = true } = content
    const input = state.status === 'streaming' ? {} : state.input
    if (!reply.ordinals.has(id)) {
      reply.ordinals.set(id, reply.ordinals.size)
      this.events.emit('thread.tool.input.started', { ...base, id, name })
      this.events.emit('thread.tool.input.ended', { ...base, id, text: JSON.stringify(input) })
      this.events.emit('thread.tool.called', { ...base, id, name, input, executed })
    }
    if (state.status === 'completed') {
      this.events.emit('thread.tool.success', {
        ...base,
        id,
        content: state.content,
        metadata: state.metadata,
        executed,
      })
    } else if (state.status === 'error') {
      this.events.emit('thread.tool.failed', {
        ...base,
        id,
        error: state.error,
        content: state.content,
        metadata: state.metadata,
        executed,
      })
    }
    if (complete) this.worktrees.check(turn.thread.id, turn.thread.cwd)
  }

  private serverRequest(id: RequestID, method: string, turn: Turn, raw: object) {
    const threadID = turn.thread.id
    if (
      method === 'item/commandExecution/requestApproval' ||
      method === 'item/fileChange/requestApproval'
    ) {
      const params = raw as {
        itemId: string
        command?: string
        grantRoot?: string
        reason?: string
        turnId: string
      }
      const action = method === 'item/commandExecution/requestApproval' ? 'bash' : 'apply_patch'
      const request: ClaraPermissionRequest = {
        id: randomUUID(),
        threadID,
        action,
        message: params.reason,
        resources: [params.command ?? params.grantRoot ?? action],
        source: {
          type: 'tool',
          messageID:
            turn.itemReplies.get(params.itemId)?.id ??
            turn.reply?.id ??
            replyID(params.turnId, turn.followupID),
          id: params.itemId,
        },
        metadata: {},
      }
      this.approvals.set(request.id, { rpcID: id, request })
      this.events.emit('permission.asked', request)
      return
    }
    if (method === 'item/tool/requestUserInput') {
      const { questions } = raw as { questions: Question[] }
      if (questions.some((question) => question.isSecret)) {
        this.rpc.reject(id)
        return
      }
      const fields = questions.map((question): ClaraFormField => ({
        type: 'string',
        key: question.id,
        title: question.header,
        description: question.question,
        required: true,
        custom: question.isOther,
        ...(question.options?.length
          ? {
              options: question.options.map(({ label, description }) => ({
                value: label,
                label,
                description,
              })),
            }
          : {}),
      }))
      const [first, ...rest] = fields
      if (!first) {
        this.rpc.reject(id)
        return
      }
      const form: ClaraForm = {
        id: randomUUID(),
        threadID,
        title: 'Codex needs input',
        fields: [first, ...rest],
      }
      this.questions.set(form.id, { rpcID: id, form })
      this.events.emit('form.created', { form })
      return
    }
    this.rpc.reject(id)
  }

  private clearRequests(threadID: string, rpcID?: RequestID) {
    for (const [id, pending] of this.approvals) {
      if (pending.request.threadID !== threadID || (rpcID !== undefined && pending.rpcID !== rpcID))
        continue
      this.approvals.delete(id)
      this.events.emit('permission.replied', { threadID, requestID: id, reply: 'reject' })
    }
    for (const [id, pending] of this.questions) {
      if (pending.form.threadID !== threadID || (rpcID !== undefined && pending.rpcID !== rpcID))
        continue
      this.questions.delete(id)
      this.events.emit('form.cancelled', { threadID, id })
    }
  }

  private fail(threadID: string, turn: Turn, error: unknown) {
    this.finish(threadID, turn, 'failed', error instanceof Error ? error.message : String(error))
  }

  private finish(threadID: string, turn: Turn, status: CodexTurn['status'], message?: string) {
    if (this.running.get(threadID) !== turn) return
    this.running.delete(threadID)
    this.clearRequests(threadID)
    const error = codexError(
      message ?? (status === 'interrupted' ? 'Codex was interrupted' : 'Codex turn failed')
    )
    if (turn.compacting) {
      if (status === 'completed')
        this.events.emit('thread.compaction.ended', {
          threadID,
          reason: 'manual',
          text: 'Context compacted',
        })
      else this.events.emit('thread.compaction.failed', { threadID, reason: 'manual', error })
    }
    if (turn.reply) {
      const base = { threadID, assistantMessageID: turn.reply.id, tokens: turn.tokens, cost: 0 }
      if (status === 'failed') this.events.emit('thread.step.failed', { ...base, error })
      else
        this.events.emit('thread.step.ended', {
          ...base,
          finish: status === 'completed' ? 'stop' : 'unknown',
        })
    }
    if (status === 'failed') this.events.emit('thread.execution.failed', { threadID, error })
    else if (status === 'interrupted')
      this.events.emit('thread.execution.interrupted', { threadID, reason: 'user' })
    else this.events.emit('thread.execution.succeeded', { threadID })
    this.events.emit('thread.status', { threadID, status: { type: 'idle' } })
    this.events.emit('thread.idle', { threadID })
    this.worktrees.check(threadID, turn.thread.cwd)
    this.drain(threadID)
  }

  private drain(threadID: string) {
    if (!this.queues.has(threadID)) return
    void this.serialize(threadID, async () => {
      if (this.running.has(threadID)) return
      const queue = this.queues.get(threadID)
      const submission = queue?.shift()
      if (!queue?.length) this.queues.delete(threadID)
      if (!submission) return
      try {
        await this.deliver(threadID, submission)
      } catch (error) {
        this.events.emit('thread.inbox.cancelled', { threadID, inboxID: submission.item.id })
        this.events.emit('thread.execution.failed', { threadID, error: codexError(String(error)) })
        this.drain(threadID)
      }
    })
  }

  private disconnected() {
    for (const [threadID, queue] of this.queues) {
      for (const { item } of queue)
        this.events.emit('thread.inbox.cancelled', { threadID, inboxID: item.id })
    }
    this.queues.clear()
    for (const [threadID, turn] of this.running)
      this.finish(threadID, turn, 'failed', 'Codex App Server disconnected')
    this.threads.reset()
  }
}

function attachment(file: NonNullable<Prompt['files']>[number]): CodexInput {
  if (file.uri.startsWith('data:') && file.mime?.startsWith('image/'))
    return { type: 'image', url: file.uri }
  if (file.uri.startsWith('file:') && file.mime?.startsWith('image/'))
    return { type: 'localImage', path: fileURLToPath(file.uri) }
  const inline = /^data:(text\/[^;,]+)(?:;[^,]*)?;base64,(.*)$/s.exec(file.uri)
  if (inline) {
    const maxTextBytes = 256 * 1024
    if (inline[2].length > Math.ceil(maxTextBytes / 3) * 4) {
      throw new AdapterError(400, 'invalid_request', 'A Codex text attachment exceeds 256 KiB')
    }
    return {
      type: 'text',
      text: `Attachment: ${file.name ?? inline[1]}\n${Buffer.from(inline[2], 'base64').toString('utf8')}`,
      text_elements: [],
    }
  }
  if (file.uri.startsWith('data:')) {
    throw new AdapterError(400, 'unsupported', 'Codex accepts inline text and image attachments')
  }
  const path = file.uri.startsWith('file:') ? fileURLToPath(file.uri) : file.uri
  return { type: 'text', text: `Attachment: ${file.name ?? path} (${path})`, text_elements: [] }
}

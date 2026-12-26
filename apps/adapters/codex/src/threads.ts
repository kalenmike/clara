import { realpathSync, statSync } from 'node:fs'
import { basename, isAbsolute, relative, sep } from 'node:path'
import type {
  ClaraHarnessProject,
  ClaraModelRef,
  ClaraThread,
  ClaraThreadMessage,
} from '@clara/api-contract'
import { AdapterError } from '@clara/adapter-runtime'
import type { AppServer } from './client.ts'
import type { Catalog } from './catalog.ts'
import type { Events } from './events.ts'
import type { CodexThread, CodexTurn } from './protocol.ts'
import { requestedMode, type Modes, type ModeSelection } from './modes.ts'
import type { Telemetry } from './telemetry.ts'
import type { PromptProvenance } from './provenance.ts'
import { modelRef, replyID, tokens, turnMessages, userItemID } from './transcript.ts'

export function canonical(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

export function requireDirectory(directory: string | undefined): string {
  if (!directory || !isAbsolute(directory)) {
    throw new AdapterError(400, 'invalid_request', 'An absolute directory is required')
  }
  const path = canonical(directory)
  if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
    throw new AdapterError(
      404,
      'LocationNotFoundError',
      'The directory does not exist on the Codex machine'
    )
  }
  return path
}

export class Threads {
  // App Server materializes a rollout when the first prompt arrives.
  private readonly empty = new Map<string, { thread: CodexThread; archived: boolean }>()
  private readonly models = new Map<string, ClaraModelRef>()

  readonly rpc: AppServer
  private readonly catalog: Catalog
  private readonly events: Events
  private readonly version: string
  readonly telemetry: Telemetry
  private readonly modes: Modes
  private readonly provenance: PromptProvenance
  private readonly running: (threadID: string) => CodexTurn | undefined

  constructor(
    rpc: AppServer,
    catalog: Catalog,
    events: Events,
    version: string,
    running: Threads['running'],
    provenance: PromptProvenance,
    modes: Modes,
    telemetry: Telemetry
  ) {
    this.modes = modes
    this.telemetry = telemetry
    this.provenance = provenance
    this.rpc = rpc
    this.catalog = catalog
    this.events = events
    this.version = version
    this.running = running
  }

  async create(input: {
    location?: { directory?: string }
    title?: string
    model?: ClaraModelRef
    mode?: ModeSelection['mode']
    modeID?: string
  }) {
    const mode =
      input.mode || input.modeID
        ? requestedMode({ mode: input.mode, optionID: input.modeID })
        : undefined
    const cwd = requireDirectory(input.location?.directory)
    const selected = input.model
    const effort = selected && (await this.resolveEffort(selected))
    const { thread, model, reasoningEffort } = await this.rpc.request<{
      thread: CodexThread
      model: string
      reasoningEffort: string | null
    }>('thread/start', {
      cwd,
      model: input.model?.id,
      ...(effort ? { config: { model_reasoning_effort: effort } } : {}),
    })
    thread.model ??= model
    thread.reasoningEffort ??= reasoningEffort
    this.empty.set(thread.id, { thread, archived: false })
    if (mode) this.modes.set(thread.id, mode)
    if (input.title?.trim()) await this.update(thread.id, { title: input.title })
    return this.created(thread)
  }

  async get(threadID: string): Promise<ClaraThread> {
    const thread = await this.read(threadID)
    if (!this.empty.has(threadID) && !this.running(threadID)) {
      await this.telemetry.refreshBilling(this.rpc, threadID)
    }
    return this.dto(thread)
  }

  async read(threadID: string, includeTurns = false): Promise<CodexThread> {
    const empty = this.empty.get(threadID)
    if (empty) return empty.thread
    const { thread } = await this.rpc.request<{ thread: CodexThread }>('thread/read', {
      threadId: threadID,
      includeTurns,
    })
    return thread
  }

  model(thread: CodexThread): ClaraModelRef {
    return this.models.get(thread.id) ?? modelRef(thread.model ?? 'unknown', thread.reasoningEffort)
  }

  async turnModel(thread: CodexThread): Promise<ClaraModelRef> {
    const model = this.model(thread)
    if (model.id === 'unknown') return modelRef(model.id)
    const effort = await this.resolveEffort(model)
    if (!effort && (model.variant === 'default' || thread.reasoningEffort === 'default')) {
      throw new AdapterError(
        409,
        'model_unavailable',
        'Codex did not report a usable reasoning effort for this model'
      )
    }
    return modelRef(model.id, effort)
  }

  private async resolveEffort(model: ClaraModelRef): Promise<string | undefined> {
    return model.variant && model.variant !== 'default'
      ? model.variant
      : this.catalog.defaultEffort(model.id)
  }

  select(threadID: string, model: ClaraModelRef): void {
    this.models.set(threadID, model)
    this.events.emit('thread.model.selected', { threadID, model })
  }

  async resume(threadID: string): Promise<CodexThread> {
    const empty = this.empty.get(threadID)
    if (empty) return empty.thread
    const { thread, model, reasoningEffort } = await this.rpc.request<{
      thread: CodexThread
      model: string
      reasoningEffort: string | null
    }>('thread/resume', { threadId: threadID, excludeTurns: true })
    thread.model ??= model
    thread.reasoningEffort ??= reasoningEffort
    return thread
  }

  delivered(threadID: string): void {
    this.empty.delete(threadID)
    this.models.delete(threadID)
  }

  reset(): void {
    this.empty.clear()
  }

  async update(threadID: string, input: { title?: string; archived?: boolean }) {
    const empty = this.empty.get(threadID)
    const title = input.title?.trim()
    if (title) {
      if (empty) empty.thread.name = title
      else await this.rpc.request('thread/name/set', { threadId: threadID, name: title })
      this.events.emit('thread.renamed', { threadID, title })
    }
    if (typeof input.archived === 'boolean') {
      if (this.running(threadID))
        throw new AdapterError(409, 'thread_busy', 'Interrupt Codex before changing archive state')
      if (empty) empty.archived = input.archived
      else
        await this.rpc.request(input.archived ? 'thread/archive' : 'thread/unarchive', {
          threadId: threadID,
        })
      this.events.emit(input.archived ? 'thread.archived' : 'thread.unarchived', { threadID })
    }
  }

  async remove(threadID: string): Promise<void> {
    if (this.running(threadID)) {
      throw new AdapterError(409, 'thread_busy', 'Interrupt Codex before deleting this thread')
    }
    try {
      await this.rpc.request('thread/delete', { threadId: threadID })
    } catch (error) {
      if (!missingThread(error)) throw error
    }
    this.empty.delete(threadID)
    this.models.delete(threadID)
    this.events.emit('thread.deleted', { threadID })
  }

  async saveTitle(thread: CodexThread) {
    if (thread.name)
      await this.rpc.request('thread/name/set', { threadId: thread.id, name: thread.name })
  }

  async fork(threadID: string, before?: string) {
    let lastTurnId: string | undefined
    if (before) {
      const { turns } = await this.read(threadID, true)
      const index = turns.findIndex(
        (turn) =>
          turn.id === before ||
          before.startsWith(`${turn.id}/reply/`) ||
          turn.items.some(
            (item) =>
              item.id === before ||
              (item.type === 'userMessage' &&
                (item.clientId === before || replyID(turn.id, userItemID(item)) === before))
          )
      )
      if (index < 0)
        throw new AdapterError(
          404,
          'MessageNotFoundError',
          'The message does not belong to this Codex thread'
        )
      if (index === 0)
        throw new AdapterError(
          400,
          'unsupported',
          'Forking before the first Codex turn requires a new thread'
        )
      lastTurnId = turns[index - 1]?.id
    }
    const { thread } = await this.rpc.request<{ thread: CodexThread }>('thread/fork', {
      threadId: threadID,
      lastTurnId,
      excludeTurns: true,
    })
    return this.created(thread)
  }

  async list(query: Record<string, string>) {
    const directory = query.project ?? query.directory
    const order = query.order === 'asc' ? 'asc' : 'desc'
    const archived = query.archived === 'true'
    const limit = pageSize(query.limit)
    const searchTerm = query.search?.trim()
    const parentID = query.parentID
    let cursor: string | null | undefined = query.cursor
    const data: ClaraThread[] = []
    if (!cursor) {
      for (const entry of this.empty.values()) {
        if (entry.archived !== archived || parentID) continue
        if (directory && canonical(entry.thread.cwd) !== canonical(directory)) continue
        if (searchTerm && !entry.thread.name?.toLowerCase().includes(searchTerm.toLowerCase()))
          continue
        data.push(this.dto(entry.thread, archived))
      }
    }
    do {
      const page: { data: CodexThread[]; nextCursor: string | null } = await this.rpc.request(
        'thread/list',
        {
          cwd: directory ? canonical(directory) : undefined,
          archived,
          cursor,
          searchTerm,
          sortKey: 'updated_at',
          sortDirection: order,
          limit: Math.max(1, limit - data.length),
          ...(parentID
            ? {
                sourceKinds: [
                  'subAgent',
                  'subAgentThreadSpawn',
                  'subAgentReview',
                  'subAgentCompact',
                  'subAgentOther',
                ],
              }
            : {}),
        }
      )
      data.push(
        ...page.data
          .filter(
            (thread) =>
              !this.empty.has(thread.id) && (!parentID || thread.parentThreadId === parentID)
          )
          .map((thread) => this.dto(thread, archived))
      )
      cursor = page.nextCursor
    } while (cursor && data.length < limit)
    data.sort((a, b) =>
      order === 'asc' ? a.time.updated - b.time.updated : b.time.updated - a.time.updated
    )
    return { data, cursor: { previous: null, next: cursor ?? null } }
  }

  async projects(archived: boolean): Promise<ClaraHarnessProject[]> {
    const projects = new Map<string, ClaraHarnessProject>()
    let cursor: string | undefined
    do {
      const page = await this.list({
        limit: '100',
        archived: String(archived),
        ...(cursor ? { cursor } : {}),
      })
      for (const thread of page.data) {
        const directory = thread.location.directory
        const project = projects.get(directory)
        const { created, updated } = thread.time
        if (project) {
          project.time.created = Math.min(project.time.created, created)
          project.time.updated = Math.max(project.time.updated, updated)
          project.time.active = project.time.updated
        } else {
          projects.set(directory, {
            id: directory,
            canonical: directory,
            name: basename(directory),
            time: { created, updated, active: updated },
            sandboxes: [],
          })
        }
      }
      cursor = page.cursor.next ?? undefined
    } while (cursor)
    return [...projects.values()]
  }

  async transcript(threadID: string): Promise<ClaraThreadMessage[]> {
    const thread = await this.read(threadID, true)
    const turns = [...thread.turns]
    const live = this.running(threadID)
    if (live) {
      const index = turns.findIndex(({ id }) => id === live.id)
      if (index < 0) turns.push(live)
      else {
        const saved = turns[index]
        const items = new Map(saved.items.map((item) => [item.id, item]))
        for (const item of live.items) items.set(item.id, item)
        turns[index] = { ...live, items: [...items.values()] }
      }
    }
    const messages: ClaraThreadMessage[] = []
    let previous = thread.createdAt * 1000 - 1
    const guardian =
      thread.threadSource === 'guardian_review' ||
      (typeof thread.source === 'object' &&
        typeof thread.source.subAgent === 'object' &&
        thread.source.subAgent.other === 'guardian')
    for (const turn of turns) {
      for (const message of turnMessages(
        turn,
        this.model(thread),
        previous + 1,
        this.provenance,
        guardian
      )) {
        // Clara merges history and live messages by time. Rollouts may omit timestamps or
        // record several items in the same tick, so preserve their native order on ties.
        message.time.created = Math.max(message.time.created, previous + 1)
        previous = message.time.created
        messages.push(message)
      }
    }
    return messages
  }

  async context(threadID: string) {
    return (await this.transcript(threadID)).flatMap((message): ClaraThreadMessage[] => {
      if (message.type === 'user') {
        return [
          {
            id: message.id,
            type: message.type,
            time: message.time,
            origin: message.origin,
            text: '',
          },
        ]
      }
      if (message.type !== 'assistant') return []
      const content = message.content.flatMap((part) =>
        part.type === 'tool'
          ? [
              {
                id: part.id,
                name: part.name,
                type: part.type,
                time: part.time,
                state: { status: 'running' as const, input: {}, metadata: {} },
              },
            ]
          : []
      )
      return [
        {
          id: message.id,
          type: message.type,
          time: message.time,
          agent: message.agent,
          model: message.model,
          content,
        },
      ]
    })
  }

  async messages(threadID: string, query: Record<string, string>) {
    let data = await this.transcript(threadID)
    if (query.type) data = data.filter((message) => message.type === query.type)
    if (query.order !== 'asc') data.reverse()
    const index = query.cursor ? data.findIndex((message) => message.id === query.cursor) + 1 : 0
    const page = data.slice(index, index + pageSize(query.limit))
    return {
      data: page,
      cursor: {
        previous: null,
        next: index + page.length < data.length ? (page.at(-1)?.id ?? null) : null,
      },
    }
  }

  dto(thread: CodexThread, archived = this.empty.get(thread.id)?.archived ?? false): ClaraThread {
    const directory = canonical(thread.cwd)
    const worktree = this.telemetry.worktree(thread.id, directory)
    const usage = this.telemetry.read(thread.id)
    const parentID = thread.parentThreadId ?? thread.forkedFromId
    const subpath = relative(directory, thread.cwd).split(sep).join('/')
    return {
      id: thread.id,
      harnessProjectID: directory,
      ...(parentID ? { parentID } : {}),
      title: thread.name || thread.preview || undefined,
      location: { directory },
      ...(subpath && !subpath.startsWith('..') ? { subpath } : {}),
      ...(worktree ? { worktree: { directory: worktree } } : {}),
      model: this.model(thread),
      mode: this.modes.current(thread.id),
      cost: usage.cost ?? 0,
      costReported: usage.cost !== undefined,
      estimatedCost: usage.estimatedCost,
      tokens: usage.tokens ?? tokens(),
      contextUsage: usage.contextUsage,
      time: {
        created: thread.createdAt * 1000,
        updated: thread.updatedAt * 1000,
        ...(archived ? { archived: thread.updatedAt * 1000 } : {}),
      },
      todoTool: false,
    }
  }

  private created(thread: CodexThread) {
    const dto = this.dto(thread)
    this.events.emit('thread.created', {
      ...dto,
      threadID: dto.id,
      slug: dto.id,
      version: this.version,
    })
    return dto
  }
}

function pageSize(value = '50'): number {
  const size = Number(value)
  return Number.isSafeInteger(size) ? Math.max(1, Math.min(100, size)) : 50
}

function missingThread(error: unknown): boolean {
  if (!(error instanceof AdapterError) || error.code !== 'codex_error') return false
  const message = error.message.toLowerCase()
  if (message.includes('method not found')) return false
  return (
    message.includes('not found') ||
    message.includes('does not exist') ||
    message.includes('no such thread') ||
    message.includes('unknown thread')
  )
}

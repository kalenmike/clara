import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, sep } from 'node:path'
import { realpathSync } from 'node:fs'
import { threadWorktree, type ArtifactSource } from '@clara/adapter-runtime'
import type {
  ClaraEvent,
  ClaraHarnessProject,
  ClaraModelRef,
  ClaraThread,
  ClaraThreadMessage,
  ClaraThreadsResponse,
} from '@clara/api-contract'
import type { ClaudeConfig, ClaudePermissionMode } from './config.ts'
import { AdapterError } from './errors.ts'
import { permissionModeFor, threadModeFor } from './mode.ts'
import type { ClaudeGateway, ClaudeSessionInfo, ClaudeSessionMessage } from './sdk.ts'
import {
  SubagentTranscripts,
  parseSubagentThreadID,
  subagentThreadID,
  type SubagentInfo,
  type SubagentRun,
} from './subagents.ts'
import { TaskList } from './task-list.ts'
import { ThreadStore, emptyTokens, type StoredThread, type SyntheticRecord } from './store.ts'
import {
  claudeProjectsDirectory,
  findTranscript,
  mapTranscript,
  readTranscript,
  transcriptUsage,
  type TranscriptEntry,
} from './transcript.ts'

const MAX_PAGE = 100
const MAX_SYNTHETICS = 200
const PROJECT_CACHE_MS = 5_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type ThreadListInput = {
  project?: string
  directory?: string
  search?: string
  limit?: number
  order?: 'asc' | 'desc'
  cursor?: string
  parentID?: string
  archived?: boolean
  subpath?: string
}

export type MessageListInput = {
  order?: 'asc' | 'desc'
  limit?: number
  cursor?: string
  type?: string
}

export type CreateThreadInput = {
  id?: string
  parentID?: string
  title?: string
  agent?: string
  mode?: 'plan' | 'act'
  modeID?: string
  model?: unknown
  location?: { directory?: string }
  metadata?: Record<string, unknown>
  permissions?: unknown
}

export type UpdateThreadInput = {
  title?: string
  metadata?: Record<string, unknown>
  permissions?: unknown
  archived?: boolean
}

export class ThreadService {
  private projectCache?: { at: number; value: ClaraHarnessProject[] }
  private readonly claude: ClaudeGateway
  private readonly store: ThreadStore
  private readonly version: string
  private readonly publish: (event: ClaraEvent) => void
  private readonly config: ClaudeConfig
  /** Whether each thread's last session offered a to-do tool. */
  private readonly todoTools = new Map<string, boolean>()
  private readonly subagentFiles = new SubagentTranscripts()
  /** Subagent runs seen by this process, by thread ID; ended runs keep their outcome. */
  private readonly subagentRuns = new Map<string, SubagentRun>()

  constructor(
    claude: ClaudeGateway,
    store: ThreadStore,
    version: string,
    publish: (event: ClaraEvent) => void,
    config: ClaudeConfig = {}
  ) {
    this.claude = claude
    this.store = store
    this.version = version
    this.publish = publish
    this.config = config
  }

  /** Claude Code decides per session, by model and settings, and says so at init. */
  noteTools(threadId: string, tools: readonly string[]): void {
    this.todoTools.set(
      threadId,
      tools.some((tool) => tool === 'TodoWrite' || tool === 'TaskCreate')
    )
  }

  /** The thread's task list so far, for a session that continues it. */
  async taskList(threadId: string, directory: string): Promise<TaskList> {
    const tasks = new TaskList()
    const entries = await this.transcriptEntries(threadId, directory).catch(() => [])
    mapTranscript(entries, 0, '', {}, tasks)
    return tasks
  }

  private withLiveState(thread: ClaraThread): ClaraThread {
    const todoTool = this.todoTools.get(thread.id)
    return { ...withWorktree(thread), ...(todoTool === undefined ? {} : { todoTool }) }
  }

  private modeOf(stored: StoredThread | undefined) {
    return threadModeFor(stored?.permissionMode, this.config)
  }

  async list(input: ThreadListInput): Promise<ClaraThreadsResponse> {
    if (input.parentID) return this.listSubagents(input.parentID, input)

    const directory = input.project
      ? canonical(input.project)
      : input.directory
        ? canonical(input.directory)
        : undefined

    const [remote, stored] = await Promise.all([
      directory
        ? this.claude
            .listSessions({ directory, includeWorktrees: false })
            .catch(() => [] as ClaudeSessionInfo[])
        : this.claude.listSessions({}).catch(() => [] as ClaudeSessionInfo[]),
      Promise.resolve(directory ? this.store.byDirectory(directory) : this.store.list()),
    ])

    const byID = new Map<string, { info?: ClaudeSessionInfo; stored?: StoredThread }>()
    for (const info of remote) byID.set(info.sessionId, { info })
    for (const thread of stored) {
      const current = byID.get(thread.id) ?? {}
      byID.set(thread.id, { ...current, stored: thread })
    }
    // A session that moved into a worktree leaves the project's listing, and
    // with it the only copy of a title Claude Code generated.
    await Promise.all(
      [...byID.values()].map(async (record) => {
        const { stored } = record
        if (record.info || !stored || !stored.started || stored.title) return
        const info = await this.claude
          .getSessionInfo(stored.id, stored.directory)
          .catch(() => undefined)
        if (info) record.info = info
      })
    )

    const providerID = this.claude.provider().id
    let threads = [...byID.values()].map(({ info, stored }) =>
      toClaraThread(info, stored, undefined, providerID, this.modeOf(stored))
    )
    if (directory) {
      threads = threads.filter(
        (thread) =>
          canonical(thread.location.directory) === directory ||
          thread.harnessProjectID === directory
      )
    }
    if (input.search?.trim()) {
      const search = input.search.trim().toLowerCase()
      threads = threads.filter((thread) => (thread.title ?? '').toLowerCase().includes(search))
    }

    threads.sort((a, b) => b.time.updated - a.time.updated)
    if (input.order === 'asc') threads.reverse()

    const limit = pageLimit(input.limit)
    const offset = cursorOffset(input.cursor)
    const page = threads.slice(offset, offset + limit)
    const next = offset + limit < threads.length ? `offset:${offset + limit}` : null
    return {
      data: page.map((thread) => this.withLiveState(thread)),
      cursor: { previous: null, next },
    }
  }

  /** The stored (canonical) directory for a thread, if it has a record. */
  directoryFor(threadId: string): string | undefined {
    return this.store.get(threadId)?.directory
  }

  subagentRun(threadId: string): SubagentRun | undefined {
    return this.subagentRuns.get(threadId)
  }

  /** Record a subagent run, and announce its thread the first time it is seen. */
  startSubagent(run: SubagentRun, directory: string): string {
    const threadId = subagentThreadID(run.sessionId, run.agentID)
    const known = this.subagentRuns.get(threadId)
    this.subagentRuns.set(threadId, { ...run, createdAt: known?.createdAt ?? run.createdAt })
    if (known) return threadId
    const harnessProjectID = this.store.get(run.sessionId)?.canonical ?? canonical(directory)
    this.publish({
      id: `thread-created-${threadId}`,
      type: 'thread.created',
      created: run.createdAt,
      data: {
        threadID: threadId,
        parentID: this.subagentParent(run.sessionId, run),
        harnessProjectID,
        location: { directory },
        slug: threadId,
        version: this.version,
        ...(run.title ? { title: run.title } : {}),
        ...(run.agent ? { agent: run.agent } : {}),
      },
    })
    return threadId
  }

  private subagentParent(sessionId: string, info: SubagentInfo): string {
    return info.parentAgentID ? subagentThreadID(sessionId, info.parentAgentID) : sessionId
  }

  /** Every subagent of a session: its transcripts, overlaid with live runs. */
  private async subagents(
    sessionId: string,
    directory: string
  ): Promise<Map<string, SubagentInfo & { outcome?: SubagentRun['outcome'] }>> {
    const byID = new Map<string, SubagentInfo & { outcome?: SubagentRun['outcome'] }>()
    const path = await this.sessionTranscript(sessionId, directory)
    for (const info of path ? this.subagentFiles.list(path) : []) byID.set(info.agentID, info)
    for (const run of this.subagentRuns.values()) {
      if (run.sessionId !== sessionId) continue
      const info = byID.get(run.agentID)
      byID.set(run.agentID, {
        ...run,
        ...info,
        updatedAt: Math.max(run.updatedAt, info?.updatedAt ?? 0),
      })
    }
    // A parent Claude Code no longer tracks leaves its child under the session.
    for (const [agentID, info] of byID) {
      if (!info.parentAgentID || byID.has(info.parentAgentID)) continue
      byID.set(agentID, { ...info, parentAgentID: undefined })
    }
    return byID
  }

  private async listSubagents(
    parentID: string,
    input: ThreadListInput
  ): Promise<ClaraThreadsResponse> {
    const parent = parseSubagentThreadID(parentID)
    const sessionId = parent?.sessionId ?? parentID
    const session = await this.lookup(sessionId)
    if (!session) return { data: [], cursor: { previous: null, next: null } }
    const directory = session.stored?.directory ?? session.info?.cwd ?? ''
    const search = input.search?.trim().toLowerCase()
    const threads = [...(await this.subagents(sessionId, directory)).values()]
      .filter((info) => info.parentAgentID === parent?.agentID)
      .map((info) => this.subagentThread(sessionId, info, session))
      .filter((thread) => !search || (thread.title ?? '').toLowerCase().includes(search))
      .sort((a, b) => b.time.updated - a.time.updated)
    if (input.order === 'asc') threads.reverse()
    const limit = pageLimit(input.limit)
    const offset = cursorOffset(input.cursor)
    return {
      data: threads.slice(offset, offset + limit),
      cursor: {
        previous: null,
        next: offset + limit < threads.length ? `offset:${offset + limit}` : null,
      },
    }
  }

  private async findSubagent(threadId: string) {
    const target = parseSubagentThreadID(threadId)
    if (!target) return undefined
    const session = await this.lookup(target.sessionId)
    const directory = session?.stored?.directory ?? session?.info?.cwd ?? ''
    const info = session
      ? (await this.subagents(target.sessionId, directory)).get(target.agentID)
      : undefined
    if (!session || !info) throw notFound(threadId)
    return { ...target, session, directory, info }
  }

  private subagentThread(
    sessionId: string,
    info: SubagentInfo & { outcome?: SubagentRun['outcome'] },
    session: { info?: ClaudeSessionInfo; stored?: StoredThread }
  ): ClaraThread {
    const providerID = this.claude.provider().id
    const parent = this.withLiveState(
      toClaraThread(session.info, session.stored, undefined, providerID, undefined)
    )
    return {
      id: subagentThreadID(sessionId, info.agentID),
      parentID: this.subagentParent(sessionId, info),
      readOnly: true,
      harnessProjectID: parent.harnessProjectID,
      location: parent.location,
      ...(parent.worktree ? { worktree: parent.worktree } : {}),
      ...(info.title ? { title: info.title } : {}),
      ...(info.agent ? { agent: info.agent } : {}),
      ...(info.usage?.model ? { model: { id: info.usage.model, providerID } } : {}),
      ...(info.outcome ? { outcome: info.outcome } : {}),
      cost: 0,
      // The session's cost already covers its subagents.
      costReported: false,
      tokens: info.usage?.tokens ?? emptyTokens(),
      time: {
        created: info.createdAt,
        updated: info.updatedAt,
        ...(parent.time.archived ? { archived: parent.time.archived } : {}),
      },
    }
  }

  async get(threadId: string, directory?: string): Promise<ClaraThread> {
    const subagent = await this.findSubagent(threadId)
    if (subagent) return this.subagentThread(subagent.sessionId, subagent.info, subagent.session)
    const record = await this.lookup(threadId, directory)
    if (!record) throw notFound(threadId)
    const usage = await this.transcriptUsage(record.info, record.stored)
    return this.withLiveState(
      toClaraThread(
        record.info,
        record.stored,
        usage,
        this.claude.provider().id,
        this.modeOf(record.stored)
      )
    )
  }

  async create(input: CreateThreadInput): Promise<ClaraThread> {
    const requested = input.location?.directory
    if (!requested) throw new AdapterError(400, 'invalid_request', 'A thread directory is required')
    const canonicalDirectory = requireDirectory(requested)
    const now = Date.now()
    const id = input.id && UUID.test(input.id) ? input.id : randomUUID()
    const model = modelRef(input.model) ?? defaultModelRef(this.claude)
    const permissionMode =
      input.mode || input.modeID
        ? permissionModeFor(
            {
              ...(input.mode ? { mode: input.mode } : {}),
              ...(input.modeID ? { optionID: input.modeID } : {}),
            },
            this.config
          )
        : undefined
    const thread: StoredThread = {
      id,
      directory: canonicalDirectory,
      canonical: canonicalDirectory,
      ...(input.title ? { title: input.title } : {}),
      ...(input.agent ? { agent: input.agent } : {}),
      ...(permissionMode ? { permissionMode } : {}),
      ...(model ? { model } : {}),
      createdAt: now,
      updatedAt: now,
      cost: 0,
      tokens: emptyTokens(),
      started: false,
    }
    this.store.put(thread)
    this.invalidateProjects()
    this.publish({
      id: `thread-created-${id}`,
      type: 'thread.created',
      created: now,
      data: {
        threadID: id,
        harnessProjectID: canonicalDirectory,
        location: { directory: canonicalDirectory },
        slug: id,
        version: this.version,
        ...(thread.title ? { title: thread.title } : {}),
        ...(thread.agent ? { agent: thread.agent } : {}),
        mode: this.modeOf(thread),
        ...(thread.model ? { model: thread.model } : {}),
      },
    })
    return toClaraThread(
      undefined,
      thread,
      undefined,
      this.claude.provider().id,
      this.modeOf(thread)
    )
  }

  async update(threadId: string, input: UpdateThreadInput): Promise<void> {
    if (parseSubagentThreadID(threadId)) {
      // The hub mirrors an archive onto every child; the parent already holds it.
      if (typeof input.title === 'string') throw subagentReadOnly()
      return
    }
    const record = await this.lookup(threadId)
    if (!record) throw notFound(threadId)
    const directory = record.stored?.directory ?? record.info?.cwd
    const patch: Partial<StoredThread> = { updatedAt: Date.now() }
    if (typeof input.title === 'string') {
      patch.title = input.title
      if (record.info) {
        await this.claude.renameSession(threadId, input.title, directory).catch(() => {})
      }
    }
    if (typeof input.archived === 'boolean') patch.archived = input.archived
    const stored = this.store.get(threadId) ?? this.storeFromInfo(threadId, record.info, directory)
    if (stored) this.store.put({ ...stored, ...patch })
    if (typeof input.title === 'string') {
      this.publish({
        id: `thread-renamed-${threadId}-${Date.now()}`,
        type: 'thread.renamed',
        created: Date.now(),
        data: { threadID: threadId, title: input.title },
      })
    }
    if (typeof input.archived === 'boolean') {
      this.publish({
        id: `thread-archive-${threadId}-${Date.now()}`,
        type: input.archived ? 'thread.archived' : 'thread.unarchived',
        created: Date.now(),
        data: { threadID: threadId },
      })
    }
  }

  async remove(threadId: string): Promise<void> {
    const stored = this.store.get(threadId)
    try {
      await this.claude.deleteSession(threadId, stored?.directory)
    } catch (cause) {
      if (stored?.directory) {
        await this.claude.deleteSession(threadId).catch(() => {})
      } else {
        throw cause
      }
    }
    this.store.delete(threadId)
    for (const [id, run] of this.subagentRuns) {
      if (run.sessionId === threadId) this.subagentRuns.delete(id)
    }
    this.invalidateProjects()
    this.publish({
      id: `thread-deleted-${threadId}-${Date.now()}`,
      type: 'thread.deleted',
      created: Date.now(),
      data: { threadID: threadId },
    })
  }

  async fork(threadId: string, before?: string): Promise<ClaraThread> {
    const record = await this.lookup(threadId)
    if (!record) throw notFound(threadId)
    const directory = record.stored?.directory ?? record.info?.cwd
    const messages = await this.messages(threadId, { limit: MAX_PAGE * 4 })
    const boundary = before ? forkBoundary(messages.data, before) : undefined
    const forkedId = await this.claude.forkSession(threadId, {
      ...(directory ? { directory } : {}),
      ...(boundary ? { upToMessageId: boundary } : {}),
      ...(record.stored?.title ? { title: `${record.stored.title} (fork)` } : {}),
    })
    const now = Date.now()
    const stored: StoredThread = {
      id: forkedId,
      directory: directory ?? '',
      canonical: record.stored?.canonical ?? (directory ? canonical(directory) : ''),
      createdAt: now,
      updatedAt: now,
      cost: 0,
      tokens: emptyTokens(),
      started: true,
      forkedFrom: threadId,
      ...(record.stored?.title ? { title: `${record.stored.title} (fork)` } : {}),
      ...(record.stored?.agent ? { agent: record.stored.agent } : {}),
      ...(record.stored?.permissionMode ? { permissionMode: record.stored.permissionMode } : {}),
      ...(record.stored?.model ? { model: record.stored.model } : {}),
    }
    this.store.put(stored)
    this.invalidateProjects()
    this.publish({
      id: `thread-forked-${forkedId}`,
      type: 'thread.forked',
      created: now,
      data: {
        threadID: forkedId,
        parentID: threadId,
        boundary: { type: 'before', messageID: before ?? '' },
      },
    })
    return toClaraThread(
      undefined,
      stored,
      undefined,
      this.claude.provider().id,
      this.modeOf(stored)
    )
  }

  async move(threadId: string, requestedDirectory: string): Promise<void> {
    const record = await this.lookup(threadId)
    if (!record) throw notFound(threadId)
    const canonicalDirectory = requireDirectory(requestedDirectory)
    const stored =
      this.store.get(threadId) ??
      this.storeFromInfo(threadId, record.info, record.stored?.directory ?? record.info?.cwd)
    if (!stored) throw notFound(threadId)
    this.store.put({
      ...stored,
      directory: canonicalDirectory,
      canonical: canonicalDirectory,
      updatedAt: Date.now(),
    })
    this.invalidateProjects()
    this.publish({
      id: `thread-moved-${threadId}-${Date.now()}`,
      type: 'thread.moved',
      created: Date.now(),
      data: {
        threadID: threadId,
        location: { directory: canonicalDirectory },
        harnessProjectID: canonicalDirectory,
      },
    })
  }

  async messages(
    threadId: string,
    input: MessageListInput
  ): Promise<{ data: ClaraThreadMessage[]; cursor: { previous: null; next: string | null } }> {
    const messages = (await this.transcript(threadId)).messages
    const limit = pageLimit(input.limit)
    const offset = cursorOffset(input.cursor)

    if (input.order === 'asc') {
      const page = messages.slice(offset, offset + limit)
      return {
        data: page,
        cursor: {
          previous: null,
          next: offset + limit < messages.length ? `offset:${offset + limit}` : null,
        },
      }
    }

    const end = Math.max(0, messages.length - offset)
    const from = Math.max(0, end - limit)
    return {
      data: messages.slice(from, end).reverse(),
      cursor: { previous: null, next: from > 0 ? `offset:${offset + limit}` : null },
    }
  }

  /** What the shared artifact search needs from a thread. */
  async artifacts(threadId: string): Promise<ArtifactSource> {
    const { directory, messages } = await this.transcript(threadId)
    const worktree = threadWorktree(
      directory,
      parseSubagentThreadID(threadId)?.sessionId ?? threadId
    )
    const auth = await this.claude.auth()
    const projects = claudeProjectsDirectory(auth?.projectsDirectory)
    const state = join(homedir(), '.claude.json')
    return {
      messages,
      directory,
      ...(worktree ? { worktree } : {}),
      // Transcripts, cached tool results, background task logs, and live state.
      ignore: (path) =>
        path === state ||
        path.startsWith(projects + sep) ||
        /[\\/]tasks[\\/][^\\/]+\.output$/.test(path),
    }
  }

  private async transcript(
    threadId: string
  ): Promise<{ directory: string; messages: ClaraThreadMessage[] }> {
    const subagent = await this.findSubagent(threadId)
    if (subagent) {
      const { sessionId, agentID, directory, info } = subagent
      const path = await this.sessionTranscript(sessionId, directory)
      const messages = mapTranscript(
        path ? this.subagentFiles.read(path, agentID) : [],
        info.createdAt,
        this.claude.provider().id
      )
      return { directory, messages: messages.map((message) => fromSubagent(message, info.agent)) }
    }
    const record = await this.lookup(threadId)
    if (!record) throw notFound(threadId)
    const directory = record.stored?.directory ?? record.info?.cwd ?? ''
    if (record.stored?.started === false && !record.info) return { directory, messages: [] }
    const start = record.info?.createdAt ?? record.info?.lastModified ?? Date.now()
    const entries = await this.transcriptEntries(threadId, directory)
    const messages = mapTranscript(
      entries,
      start,
      this.claude.provider().id,
      record.stored?.synthetics
    )
    return { directory, messages }
  }

  setSelection(
    threadId: string,
    input: {
      directory: string
      model?: ClaraModelRef
      agent?: string
      permissionMode?: ClaudePermissionMode
    }
  ): void {
    const existing = this.store.get(threadId) ?? {
      id: threadId,
      directory: input.directory,
      canonical: canonical(input.directory),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      cost: 0,
      tokens: emptyTokens(),
      started: false,
    }
    this.store.put({
      ...existing,
      ...(input.model ? { model: input.model } : {}),
      ...(input.agent ? { agent: input.agent } : {}),
      ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
      updatedAt: Date.now(),
    })
  }

  /** Keep the labels of a synthetic input so history can restore them. */
  recordSynthetic(
    threadId: string,
    input: { id: string; directory: string; record: SyntheticRecord }
  ): void {
    const existing = this.store.get(threadId) ?? {
      id: threadId,
      directory: input.directory,
      canonical: canonical(input.directory),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      cost: 0,
      tokens: emptyTokens(),
      started: false,
    }
    const synthetics = { ...existing.synthetics, [input.id]: input.record }
    this.store.put({
      ...existing,
      synthetics: Object.fromEntries(Object.entries(synthetics).slice(-MAX_SYNTHETICS)),
    })
  }

  /** Claude Code has the first prompt, so its transcript can be read mid-turn. */
  /** The title Claude Code gave a session, unless a title set in Clara wins. */
  async generatedTitle(threadId: string): Promise<string | undefined> {
    const stored = this.store.get(threadId)
    if (!stored || stored.title) return undefined
    const info = await this.claude.getSessionInfo(threadId, stored.directory)
    // The person may have renamed or deleted the thread during the read.
    const current = this.store.get(threadId)
    if (!current || current.title) return undefined
    return info?.customTitle ?? info?.summary
  }

  markStarted(threadId: string): void {
    if (this.store.get(threadId)?.started !== false) return
    this.store.patch(threadId, { started: true })
  }

  recordTurn(
    threadId: string,
    input: {
      directory: string
      costUsd: number
      tokens: ReturnType<typeof emptyTokens>
      outcome: 'succeeded' | 'failed' | 'interrupted'
      started: boolean
      model?: string
      providerID?: string
      agent?: string
      error?: string
    }
  ): { cost: number; tokens: ReturnType<typeof emptyTokens> } {
    const existing = this.store.get(threadId) ?? {
      id: threadId,
      directory: input.directory,
      canonical: canonical(input.directory),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      cost: 0,
      tokens: emptyTokens(),
      started: false,
    }
    const tokens = maxTokens(existing.tokens, input.tokens)
    const cost = Math.max(existing.cost, input.costUsd)
    this.store.put({
      ...existing,
      cost,
      tokens,
      started: existing.started || input.started,
      outcome: input.outcome,
      updatedAt: Date.now(),
      ...(input.model
        ? { model: { id: input.model, providerID: input.providerID ?? this.claude.provider().id } }
        : {}),
      ...(input.agent ? { agent: input.agent } : {}),
      ...(input.error ? { lastError: input.error } : {}),
    })
    this.invalidateProjects()
    return { cost, tokens }
  }

  async projects(archived: boolean): Promise<ClaraHarnessProject[]> {
    if (archived) return []
    const now = Date.now()
    if (this.projectCache && now - this.projectCache.at < PROJECT_CACHE_MS) {
      return this.projectCache.value
    }

    const groups = new Map<string, { created: number; updated: number }>()
    const add = (directory: string | undefined, created: number, updated: number) => {
      if (!directory) return
      const canonicalDirectory = canonical(directory)
      const current = groups.get(canonicalDirectory)
      groups.set(canonicalDirectory, {
        created: Math.min(current?.created ?? created, created),
        updated: Math.max(current?.updated ?? updated, updated),
      })
    }

    for (const stored of this.store.list()) {
      add(stored.canonical || stored.directory, stored.createdAt, stored.updatedAt)
    }
    const remote = await this.claude.listSessions({}).catch(() => [] as ClaudeSessionInfo[])
    for (const info of remote) {
      add(info.cwd, info.createdAt ?? info.lastModified, info.lastModified)
    }

    const value = [...groups.entries()].map(([directory, times]) => ({
      id: directory,
      canonical: directory,
      name: basename(directory),
      time: { created: times.created, updated: times.updated, active: times.updated },
      ...(existsSync(`${directory}/.git`) ? { vcs: 'git' } : {}),
      sandboxes: [],
    }))
    this.projectCache = { at: now, value }
    return value
  }

  invalidateProjects(): void {
    this.projectCache = undefined
  }

  private async lookup(
    threadId: string,
    directory?: string
  ): Promise<{ info?: ClaudeSessionInfo; stored?: StoredThread } | undefined> {
    const stored = this.store.get(threadId)
    let info: ClaudeSessionInfo | undefined
    if (!stored || stored.started) {
      info = await this.claude
        .getSessionInfo(threadId, directory ?? stored?.directory)
        .catch(() => undefined)
      if (!info && (directory || stored?.directory)) {
        info = await this.claude.getSessionInfo(threadId).catch(() => undefined)
      }
    }
    if (!info && !stored) return undefined
    return { ...(info ? { info } : {}), ...(stored ? { stored } : {}) }
  }

  private async sessionTranscript(
    sessionId: string,
    directory: string
  ): Promise<string | undefined> {
    const auth = await this.claude.auth()
    return findTranscript(claudeProjectsDirectory(auth?.projectsDirectory), directory, sessionId)
  }

  private async transcriptEntries(threadId: string, directory: string): Promise<TranscriptEntry[]> {
    const path = await this.sessionTranscript(threadId, directory)
    if (path) return readTranscript(path)

    const messages = await this.claude
      .getSessionMessages(threadId, { includeSystemMessages: true })
      .catch(() => [] as ClaudeSessionMessage[])
    return messages.map(toTranscriptEntry)
  }

  private async transcriptUsage(
    info: ClaudeSessionInfo | undefined,
    stored: StoredThread | undefined
  ): Promise<{ cost: number; tokens: ReturnType<typeof emptyTokens>; model?: string } | undefined> {
    if (!info && !stored) return undefined
    if (stored && stored.cost > 0) return { cost: stored.cost, tokens: stored.tokens }
    const directory = stored?.directory ?? info?.cwd
    if (!directory) return undefined
    const auth = await this.claude.auth()
    const projectsDirectory = claudeProjectsDirectory(auth?.projectsDirectory)
    const path = findTranscript(projectsDirectory, directory, stored?.id ?? info?.sessionId ?? '')
    if (!path) return undefined
    return transcriptUsage(readTranscript(path))
  }

  private storeFromInfo(
    threadId: string,
    info: ClaudeSessionInfo | undefined,
    directory: string | undefined
  ): StoredThread | undefined {
    if (!info || !directory) return undefined
    return {
      id: threadId,
      directory,
      canonical: canonical(directory),
      createdAt: info.createdAt ?? info.lastModified,
      updatedAt: info.lastModified,
      cost: 0,
      tokens: emptyTokens(),
      started: true,
      ...((info.customTitle ?? info.summary) ? { title: info.customTitle ?? info.summary } : {}),
    }
  }
}

function toClaraThread(
  info: ClaudeSessionInfo | undefined,
  stored: StoredThread | undefined,
  usage: { cost: number; tokens: ReturnType<typeof emptyTokens>; model?: string } | undefined,
  providerID: string,
  mode: ClaraThread['mode']
): ClaraThread {
  const directory = stored?.directory ?? info?.cwd ?? ''
  const canonicalDirectory = stored?.canonical ?? (directory ? canonical(directory) : '')
  const created = stored?.createdAt ?? info?.createdAt ?? info?.lastModified ?? Date.now()
  const updated = Math.max(stored?.updatedAt ?? 0, info?.lastModified ?? 0, created)
  const title = stored?.title ?? info?.customTitle ?? info?.summary
  const model = stored?.model ?? (usage?.model ? { id: usage.model, providerID } : undefined)
  const archived = stored?.archived === true || info?.archived === true

  return {
    id: stored?.id ?? info?.sessionId ?? '',
    harnessProjectID: canonicalDirectory,
    cost: usage?.cost ?? stored?.cost ?? 0,
    tokens: usage?.tokens ?? stored?.tokens ?? emptyTokens(),
    ...(stored?.outcome ? { outcome: stored.outcome } : {}),
    time: {
      created,
      updated,
      ...(archived ? { archived: updated } : {}),
    },
    ...(title ? { title } : {}),
    ...(stored?.agent ? { agent: stored.agent } : {}),
    ...(mode ? { mode } : {}),
    ...(model ? { model } : {}),
    location: { directory },
  }
}

/** Claude Code stays in its own directory, so report the worktree it works in. */
function withWorktree(thread: ClaraThread): ClaraThread {
  const directory = threadWorktree(thread.location.directory, thread.id)
  return directory ? { ...thread, worktree: { directory } } : thread
}

/** A subagent is prompted by its parent agent, never by the person. */
function fromSubagent(message: ClaraThreadMessage, agent: string | undefined): ClaraThreadMessage {
  if (message.type === 'user' && !message.origin) {
    return { ...message, origin: { kind: 'agent' } }
  }
  return message.type === 'assistant' && agent ? { ...message, agent } : message
}

function toTranscriptEntry(message: ClaudeSessionMessage): TranscriptEntry {
  return {
    type: message.type,
    uuid: message.uuid,
    message: message.message,
  }
}

function modelRef(value: unknown): ClaraModelRef | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.providerID !== 'string') return undefined
  return {
    id: record.id,
    providerID: record.providerID,
    ...(typeof record.variant === 'string' ? { variant: record.variant } : {}),
  }
}

/** A new thread starts on the configured or SDK default when one is known. */
function defaultModelRef(claude: ClaudeGateway): ClaraModelRef | undefined {
  const id = claude.defaultModel()?.trim()
  return id ? { id, providerID: claude.provider().id } : undefined
}

/**
 * The server's `before` is exclusive: it names the next message, while
 * `forkSession` slices inclusively. `messages()` returns newest first, so the
 * selected message is the older neighbour. Assistant Clara IDs are API message
 * IDs, so pass the transcript UUID that applies to the selected step.
 */
function forkBoundary(messages: ClaraThreadMessage[], before: string): string | undefined {
  const index = messages.findIndex((message) => message.id === before)
  if (index < 0) return undefined
  const selected = messages[index + 1]
  if (!selected) return undefined
  if (selected.type === 'assistant') {
    const transcriptID = selected.native?.transcriptID
    if (typeof transcriptID === 'string') return transcriptID
  }
  return selected.id
}

function canonical(directory: string): string {
  try {
    return realpathSync(directory)
  } catch {
    return directory
  }
}

function requireDirectory(directory: string): string {
  try {
    return realpathSync(directory)
  } catch {
    throw new AdapterError(
      404,
      'LocationNotFoundError',
      `The directory ${directory} does not exist on the harness machine`,
      { directory }
    )
  }
}

function pageLimit(value: number | undefined): number {
  if (value === undefined) return MAX_PAGE
  return Math.min(Math.max(Math.trunc(value), 1), MAX_PAGE)
}

function cursorOffset(cursor: string | undefined): number {
  if (!cursor) return 0
  const value = cursor.startsWith('offset:')
    ? Number(cursor.slice('offset:'.length))
    : Number(cursor)
  return Number.isInteger(value) && value >= 0 ? value : 0
}

function maxTokens(
  current: ReturnType<typeof emptyTokens>,
  next: ReturnType<typeof emptyTokens>
): ReturnType<typeof emptyTokens> {
  return {
    input: Math.max(current.input, next.input),
    output: Math.max(current.output, next.output),
    reasoning: Math.max(current.reasoning, next.reasoning),
    cache: {
      read: Math.max(current.cache.read, next.cache.read),
      write: Math.max(current.cache.write, next.cache.write),
    },
  }
}

export function subagentReadOnly(): AdapterError {
  return new AdapterError(
    409,
    'subagent_read_only',
    'Claude Code sub-agents are read-only. Continue in the parent thread.'
  )
}

function notFound(threadId: string): AdapterError {
  return new AdapterError(404, 'ThreadNotFoundError', `Thread ${threadId} was not found`)
}

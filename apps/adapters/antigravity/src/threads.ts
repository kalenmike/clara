import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, relative, sep } from 'node:path'
import type {
  ClaraEvent,
  ClaraHarnessProject,
  ClaraModelRef,
  ClaraThread,
  ClaraThreadMessage,
  ClaraThreadsResponse,
} from '@clara/api-contract'
import { AdapterError, threadWorktree, type ArtifactSource } from '@clara/adapter-runtime'
import { closeSession, type AcpControl } from './acp/control.ts'
import { Transcript } from './acp/transcript.ts'
import type { AcpSessionInfo } from './acp/types.ts'
import type { AntigravityConfig } from './config.ts'
import { deleteConversation } from './discover.ts'
import { modelRef, optionValue } from './models.ts'
import { actMode, modeIDs, threadMode } from './mode.ts'
import type { ThreadRecord, ThreadStore } from './store.ts'
import { emptyTokens } from './usage.ts'

const MAX_PAGE = 100
const LIST_CACHE_MS = 1_000
const MAX_TRANSCRIPTS = 20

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
  title?: string
  model?: ClaraModelRef
  location?: { directory?: string }
}

export type UpdateThreadInput = { title?: string }

type Summary = {
  id: string
  cwd: string
  title?: string
  created: number
  updated: number
  record?: ThreadRecord
}

/** What the runtime knows about conversations it has open. */
export type LiveThreads = {
  busy(threadID: string): boolean
  transcript(threadID: string): Transcript | undefined
  /** Whether another program changed the conversation since its last run here. */
  changed(threadID: string, updated: number): boolean
  close(threadID: string): Promise<void>
}

export class ThreadService {
  live?: LiveThreads
  /** Modes from the newest session, for accounts that offer fewer. */
  modes: string[] = modeIDs(undefined)
  private readonly config: AntigravityConfig
  private readonly binary: string
  private readonly control: AcpControl
  private readonly store: ThreadStore
  private readonly version: string
  private readonly publish: (event: ClaraEvent) => void
  private readonly transcripts = new Map<string, { updated: number; transcript: Transcript }>()
  private listed?: { at: number; value: Promise<AcpSessionInfo[]> }

  constructor(options: {
    config: AntigravityConfig
    binary: string
    control: AcpControl
    store: ThreadStore
    version: string
    publish: (event: ClaraEvent) => void
  }) {
    this.config = options.config
    this.binary = options.binary
    this.control = options.control
    this.store = options.store
    this.version = options.version
    this.publish = options.publish
  }

  async list(input: ThreadListInput): Promise<ClaraThreadsResponse> {
    const requested = input.project ?? input.directory
    const directory = requested ? canonical(requested) : undefined
    const search = input.search?.trim().toLowerCase()
    const summaries = (await this.summaries())
      .filter((item) => !directory || canonical(item.cwd) === directory)
      .filter((item) => !input.parentID || item.record?.parentID === input.parentID)
      .filter((item) => !search || (item.title ?? '').toLowerCase().includes(search))
      .sort((a, b) => b.updated - a.updated)
    if (input.order === 'asc') summaries.reverse()
    const limit = pageLimit(input.limit)
    const offset = cursorOffset(input.cursor)
    return {
      data: summaries.slice(offset, offset + limit).map((item) => this.toThread(item)),
      cursor: { previous: null, next: nextCursor(offset + limit, summaries.length) },
    }
  }

  async get(threadID: string): Promise<ClaraThread> {
    return this.toThread(await this.require(threadID))
  }

  async messages(
    threadID: string,
    input: MessageListInput
  ): Promise<{ data: ClaraThreadMessage[]; cursor: { previous: null; next: string | null } }> {
    const transcript = await this.transcript(threadID)
    const messages = input.type
      ? transcript.messages.filter((message) => message.type === input.type)
      : [...transcript.messages]
    if (input.order !== 'asc') messages.reverse()
    const limit = pageLimit(input.limit)
    const offset = cursorOffset(input.cursor)
    return {
      data: messages.slice(offset, offset + limit),
      cursor: { previous: null, next: nextCursor(offset + limit, messages.length) },
    }
  }

  /** What the shared artifact search needs from a thread. */
  async artifacts(threadID: string): Promise<ArtifactSource> {
    const { cwd } = await this.require(threadID)
    const { messages } = await this.transcript(threadID)
    const worktree = threadWorktree(cwd, threadID)
    return { messages, directory: cwd, ...(worktree ? { worktree } : {}), ignore: isHarnessState }
  }

  /**
   * The conversation's history. A running thread answers from memory: loading
   * it again would cancel its prompt.
   */
  async transcript(threadID: string): Promise<Transcript> {
    const live = this.live?.transcript(threadID)
    if (live && this.live?.busy(threadID)) return live
    const summary = await this.require(threadID)
    if (live && !this.live?.changed(threadID, summary.updated)) return live
    const cached = this.transcripts.get(threadID)
    if (cached?.updated === summary.updated) return cached.transcript
    const transcript = await this.control.run(async (client) => {
      const { state, updates } = await client.loadSession(threadID, summary.cwd)
      await closeSession(client, threadID)
      const model = modelRef(summary.record?.model ?? optionValue(state, 'model') ?? 'unknown')
      return Transcript.replay(updates, model, summary.record, summary.updated)
    })
    this.transcripts.delete(threadID)
    this.transcripts.set(threadID, { updated: summary.updated, transcript })
    for (const oldest of this.transcripts.keys()) {
      if (this.transcripts.size <= MAX_TRANSCRIPTS) break
      this.transcripts.delete(oldest)
    }
    return transcript
  }

  async create(input: CreateThreadInput): Promise<ClaraThread> {
    const requested = input.location?.directory
    if (!requested) {
      throw new AdapterError(400, 'invalid_request', 'A thread directory is required')
    }
    const cwd = requireDirectory(requested)
    const state = await this.control.runIn(cwd, (client) => client.newSession(cwd))
    this.modes = modeIDs(state.configOptions)
    const id = state.sessionId
    const title = input.title?.trim()
    const model = input.model?.id ?? this.config.model ?? optionValue(state, 'model')
    const effort = input.model?.variant ?? this.config.effort
    const record = this.store.update(id, { cwd }, (item) => {
      item.empty = true
      item.mode = actMode(this.modes)
      if (title) item.title = title
      if (model) item.model = model
      if (effort) item.effort = effort
    })
    this.publish({
      id: `thread-created-${id}`,
      type: 'thread.created',
      created: record.created,
      data: {
        threadID: id,
        harnessProjectID: canonical(cwd),
        location: { directory: cwd },
        slug: id,
        version: this.version,
        ...(title ? { title } : {}),
        ...(model ? { model: modelRef(model, effort) } : {}),
      },
    })
    return this.get(id)
  }

  /** Antigravity's protocol cannot rename, so the title lives in Clara's adapter. */
  async update(threadID: string, input: UpdateThreadInput): Promise<void> {
    const summary = await this.require(threadID)
    const title = input.title?.trim()
    if (!title) return
    this.store.update(threadID, summary, (record) => {
      record.title = title
    })
    this.renamed(threadID, title)
  }

  /** Antigravity titled a conversation. A title chosen in Clara wins. */
  titled(threadID: string, title: string): void {
    this.invalidate()
    if (!this.store.get(threadID)?.title) this.renamed(threadID, title)
  }

  async remove(threadID: string): Promise<void> {
    await this.require(threadID)
    await this.live?.close(threadID)
    await deleteConversation(this.binary, threadID)
    await this.control.reset()
    this.store.remove(threadID)
    this.transcripts.delete(threadID)
    this.invalidate()
    this.publish({
      id: `thread-deleted-${threadID}-${Date.now()}`,
      type: 'thread.deleted',
      created: Date.now(),
      data: { threadID },
    })
  }

  async fork(threadID: string, before?: string): Promise<ClaraThread> {
    if (this.live?.busy(threadID)) {
      throw new AdapterError(409, 'thread_busy', 'Interrupt the run before forking this thread')
    }
    const parent = await this.require(threadID)
    let step: string | undefined
    if (before) {
      const transcript = await this.transcript(threadID)
      if (!transcript.has(before)) {
        throw new AdapterError(404, 'MessageNotFoundError', 'That message was not found')
      }
      step = transcript.forkStep(before)
      if (!step) {
        throw new AdapterError(
          400,
          'unsupported',
          'Antigravity can only fork after a finished reply. Fork from a reply instead.'
        )
      }
    }
    const state = await this.control.runIn(requireDirectory(parent.cwd), (client) =>
      client.request<{ sessionId: string }>('session/fork', {
        sessionId: threadID,
        cwd: parent.cwd,
        mcpServers: [],
        ...(step ? { _meta: { jetbrains: { air: { fork: { messageId: step } } } } } : {}),
      })
    )
    this.invalidate()
    const { record } = parent
    this.store.update(state.sessionId, { cwd: parent.cwd }, (item) => {
      item.parentID = threadID
      item.mode = record?.mode ?? actMode(this.modes)
      if (parent.title) item.title = `${parent.title} (fork)`
      if (record?.model) item.model = record.model
      if (record?.effort) item.effort = record.effort
      // Copied messages keep their identities and times.
      item.prompts = [...(record?.prompts ?? [])]
      item.replies = { ...record?.replies }
    })
    this.publish({
      id: `thread-forked-${state.sessionId}`,
      type: 'thread.forked',
      created: Date.now(),
      data: {
        threadID: state.sessionId,
        parentID: threadID,
        boundary: { type: 'before', messageID: before ?? '' },
      },
    })
    return this.get(state.sessionId)
  }

  async projects(archived: boolean): Promise<ClaraHarnessProject[]> {
    if (archived) return []
    const groups = new Map<string, { created: number; updated: number }>()
    for (const { cwd, created, updated } of await this.summaries()) {
      const directory = canonical(cwd)
      const current = groups.get(directory)
      groups.set(directory, {
        created: Math.min(current?.created ?? created, created),
        updated: Math.max(current?.updated ?? updated, updated),
      })
    }
    return [...groups].map(([directory, time]) => ({
      id: directory,
      canonical: directory,
      name: basename(directory),
      time: { ...time, active: time.updated },
      ...(existsSync(join(directory, '.git')) ? { vcs: 'git' } : {}),
      sandboxes: [],
    }))
  }

  async require(threadID: string): Promise<Summary> {
    const summary = (await this.summaries()).find((item) => item.id === threadID)
    if (!summary) {
      throw new AdapterError(404, 'ThreadNotFoundError', `Thread ${threadID} was not found`)
    }
    return summary
  }

  invalidate(): void {
    this.listed = undefined
  }

  private async summaries(): Promise<Summary[]> {
    if (!this.listed || Date.now() - this.listed.at > LIST_CACHE_MS) {
      const value = this.control.run((client) => client.listSessions())
      this.listed = { at: Date.now(), value }
      value.catch(() => this.invalidate())
    }
    const result = new Map<string, Summary>()
    for (const session of await this.listed.value) {
      if (this.store.isCatalogSession(session.sessionId)) continue
      const record = this.store.get(session.sessionId)
      const listed = session.updatedAt ? Date.parse(session.updatedAt) : NaN
      const updated = Number.isFinite(listed) ? listed : (record?.updated ?? 0)
      if (record?.empty) {
        this.store.update(session.sessionId, record, (item) => {
          delete item.empty
        })
      }
      const title = record?.title ?? session.title
      result.set(session.sessionId, {
        id: session.sessionId,
        cwd: session.cwd,
        created: record?.created ?? updated,
        updated,
        ...(title ? { title } : {}),
        ...(record ? { record } : {}),
      })
    }
    // Antigravity does not list a conversation before its first prompt.
    for (const [id, record] of this.store.entries()) {
      if (result.has(id)) continue
      if (!record.empty && !this.live?.busy(id)) continue
      result.set(id, {
        id,
        cwd: record.cwd,
        created: record.created,
        updated: record.updated,
        ...(record.title ? { title: record.title } : {}),
        record,
      })
    }
    return [...result.values()]
  }

  private toThread({ id, cwd, title, created, updated, record }: Summary): ClaraThread {
    // Antigravity stays in its own directory, so report the worktree it works in.
    const worktree = threadWorktree(cwd, id)
    return {
      id,
      harnessProjectID: canonical(cwd),
      mode: threadMode(record?.mode, this.modes),
      cost: 0,
      tokens: record?.tokens ?? emptyTokens(),
      time: { created, updated },
      ...(record?.parentID ? { parentID: record.parentID } : {}),
      ...(title ? { title } : {}),
      ...(record?.model ? { model: modelRef(record.model, record.effort) } : {}),
      location: { directory: cwd },
      ...(worktree ? { worktree: { directory: worktree } } : {}),
    }
  }

  private renamed(threadID: string, title: string): void {
    this.publish({
      id: `thread-renamed-${threadID}-${Date.now()}`,
      type: 'thread.renamed',
      created: Date.now(),
      data: { threadID, title },
    })
  }
}

/**
 * Antigravity keeps its own state under `~/.gemini`. The documents it writes for
 * the person, such as a plan, sit there too, in the conversation's `brain`
 * folder beside dot folders and metadata files.
 */
export function isHarnessState(path: string): boolean {
  const parts = relative(join(homedir(), '.gemini'), path).split(sep)
  if (parts[0] === '..') return false
  const [app, folder, conversation, ...rest] = parts
  return !(
    app === 'antigravity-cli' &&
    folder === 'brain' &&
    conversation &&
    rest.length > 0 &&
    !rest.some((part) => part.startsWith('.')) &&
    !path.endsWith('.metadata.json')
  )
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
  return value === undefined ? MAX_PAGE : Math.min(Math.max(Math.trunc(value), 1), MAX_PAGE)
}

function cursorOffset(cursor: string | undefined): number {
  const value = Number(cursor?.replace(/^offset:/, '') ?? 0)
  return Number.isInteger(value) && value >= 0 ? value : 0
}

function nextCursor(next: number, total: number): string | null {
  return next < total ? `offset:${next}` : null
}

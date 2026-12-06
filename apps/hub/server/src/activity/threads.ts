import {
  findPlanTodos,
  type ClaraActivityHarness,
  type ClaraActivityThread,
  type ClaraActivityThreadsResponse,
  type ClaraPermissionRequest,
  type ClaraPlanTodo,
  type ClaraThread,
  type ClaraThreadActiveOutput,
  type ClaraThreadMessagesResponse,
} from '@clara/api-contract'
import { resolveThreadMailbox, type ThreadMailboxSignals } from '@clara/shared-types'
import { ApiRequestError, type ApiDependencies } from '../api/context.ts'
import {
  forwardDtoTo,
  parseClaraPermissionRequests,
  parseClaraThreads,
  parseClaraThreadActive,
  parseClaraThreadMessages,
  parseClaraThreadMessagesResponse,
} from '../api/dto.ts'
import { query } from '../api/harness.ts'
import type { HarnessConnection } from '../harness/types.ts'
import type { ThreadSignalsService } from './thread-signals.ts'

const HARNESS_TIMEOUT_MS = 30_000
const THREAD_PAGE_LIMIT = 100
const MAX_THREADS_PER_HARNESS = 1_000
const THREAD_WORKERS = 4
const TODO_CACHE_MS = 5_000
const IDLE_TODO_CACHE_MS = 5 * 60_000
const PLAN_PAGE_SIZE = 50
const PLAN_BUDGET_PER_HARNESS = 50

type TodoCacheEntry = {
  at: number
  updated: number
  todos?: ClaraPlanTodo[]
  unavailable?: boolean
}

type HarnessResult = {
  status: ClaraActivityHarness
  data: ClaraActivityThread[]
}

type ActivityOptions = {
  refresh?: boolean
  runningOnly?: boolean
  /** Restrict the fan-out and results to one Clara space. */
  spaceID?: string
}

/**
 * Read Inbox and Outbox threads from paired harnesses. The hub API is normally
 * scoped to every paired harness; this service is the deliberate exception for
 * the read-only activity view. Callers can scope the fan-out to one space,
 * across every project, location, and harness that space uses.
 */
export class ActivityThreadsService {
  private readonly deps: ApiDependencies
  private readonly signals: ThreadSignalsService
  private readonly todoCache = new Map<string, TodoCacheEntry>()

  constructor(deps: ApiDependencies, signals: ThreadSignalsService) {
    this.deps = deps
    this.signals = signals
  }

  async load(
    signal: AbortSignal,
    options: ActivityOptions = {}
  ): Promise<ClaraActivityThreadsResponse> {
    if (!this.deps.canAccess()) {
      throw new ApiRequestError(403, 'disabled', 'Harness access is disabled by an admin setting')
    }

    let connections = [...this.deps.harness.list()].sort(
      (left, right) =>
        left.createdAt - right.createdAt || left.harnessId.localeCompare(right.harnessId)
    )
    if (options.spaceID) {
      const space = this.deps.harness.spaces.get(options.spaceID)
      if (!space) {
        throw new ApiRequestError(404, 'not_found', 'That space no longer exists')
      }
      const spaceHarnessIDs = new Set(
        space.projects.flatMap((project) => project.locations.map((location) => location.harnessID))
      )
      connections = connections.filter((connection) => spaceHarnessIDs.has(connection.harnessId))
    }

    const results = await Promise.all(
      connections.map((connection) =>
        this.loadHarness(connection, withTimeout(signal, HARNESS_TIMEOUT_MS), options)
      )
    )

    return {
      data: results.flatMap((result) => result.data),
      harnesses: results.map((result) => result.status),
    }
  }

  private async loadHarness(
    connection: HarnessConnection,
    signal: AbortSignal,
    options: ActivityOptions = {}
  ): Promise<HarnessResult> {
    const status: ClaraActivityHarness = {
      harnessID: connection.harnessId,
      kind: connection.kind,
      label: connection.label,
      online: connection.online,
      ok: true,
      createdAt: connection.createdAt,
    }

    if (!connection.online) {
      return {
        data: [],
        status: {
          ...status,
          ok: false,
          code: 'offline',
          message: 'The harness adapter is offline',
        },
      }
    }

    let active: ClaraThreadActiveOutput
    let permissions: ClaraPermissionRequest[]
    let threads: ClaraThread[]
    try {
      const permissionsRequest = forwardDtoTo(
        this.deps,
        connection.harnessId,
        { method: 'GET', path: '/permissions' },
        signal,
        parseClaraPermissionRequests
      ).then(
        (result) => result.data,
        () => []
      )
      const threadsRequest = this.listThreads(connection, signal)
      ;[active, permissions, threads] = await Promise.all([
        forwardDtoTo(
          this.deps,
          connection.harnessId,
          { method: 'GET', path: '/threads/active' },
          signal,
          parseClaraThreadActive,
          true
        ),
        permissionsRequest,
        threadsRequest,
      ])
    } catch (cause) {
      return {
        data: [],
        status: {
          ...status,
          ok: false,
          ...errorStatus(cause),
        },
      }
    }

    const running = new Set(
      Object.entries(active)
        .filter(([, state]) => state.type === 'running')
        .map(([threadID]) => threadID)
    )
    const awaitingInput = new Set(permissions.map((request) => request.threadID))
    const scope = options.spaceID ? { spaceID: options.spaceID } : undefined
    const visible = threads
      .map((thread) => this.deps.harness.overlayThread(connection.harnessId, thread, scope))
      .filter((thread) => thread.time.archived == null && thread.metadata?.snoozed !== true)
    if (!options.runningOnly) this.pruneCaches(connection.harnessId, visible)
    const scoped = options.spaceID
      ? visible.filter((thread) => thread.spaceID === options.spaceID)
      : visible
    const candidates = scoped.filter((thread) => !options.runningOnly || running.has(thread.id))

    let failures = 0
    let firstFailure: unknown
    const items = await mapLimit(candidates, THREAD_WORKERS, async (thread) => {
      const isRunning = running.has(thread.id)
      let signals: ThreadMailboxSignals | undefined
      try {
        signals = await this.loadSignals(connection, thread, options)
      } catch (cause) {
        failures += 1
        if (firstFailure === undefined) firstFailure = cause
      }
      const mailbox = resolveThreadMailbox(signals, {
        running: isRunning,
        awaitingInput: awaitingInput.has(thread.id),
      })
      if (mailbox === 'draft') return null

      return {
        harnessID: connection.harnessId,
        thread,
        mailbox,
      } satisfies Pick<ClaraActivityThread, 'harnessID' | 'thread' | 'mailbox'>
    })

    const classified = items.filter(
      (item): item is Pick<ClaraActivityThread, 'harnessID' | 'thread' | 'mailbox'> => item !== null
    )
    // Plans are the expensive part of the fan-out. Load them for Outbox first,
    // then for the most recently updated Inbox threads, and leave the rest
    // marked as skipped so large histories stay responsive.
    const planOrder = [...classified].sort(
      (left, right) =>
        Number(right.mailbox === 'outbox') - Number(left.mailbox === 'outbox') ||
        right.thread.time.updated - left.thread.time.updated
    )
    const planIDs = new Set(
      planOrder.slice(0, PLAN_BUDGET_PER_HARNESS).map((item) => item.thread.id)
    )
    const data = await mapLimit(classified, THREAD_WORKERS, async (item) => {
      if (!planIDs.has(item.thread.id)) return { ...item, todosSkipped: true }
      return {
        ...item,
        ...(await this.loadTodos(
          connection,
          item.thread,
          running.has(item.thread.id),
          signal,
          options
        )),
      }
    })
    data.sort(compareActivityThreads)
    if (firstFailure !== undefined) {
      this.deps.log(
        `${failures} activity ${failures === 1 ? 'thread' : 'threads'} could not be classified`,
        firstFailure
      )
    }

    return {
      data,
      status:
        failures === 0
          ? status
          : {
              ...status,
              ok: false,
              code: 'partial',
              message: `${failures} ${failures === 1 ? 'thread' : 'threads'} could not be classified`,
            },
    }
  }

  private pruneCaches(harnessID: string, threads: readonly ClaraThread[]): void {
    const prefix = `${harnessID}:`
    const seen = new Set(threads.map((thread) => `${prefix}${thread.id}`))
    this.signals.prune(
      harnessID,
      threads.map((thread) => thread.id)
    )
    for (const key of this.todoCache.keys()) {
      if (key.startsWith(prefix) && !seen.has(key)) this.todoCache.delete(key)
    }
  }

  private async listThreads(
    connection: HarnessConnection,
    signal: AbortSignal
  ): Promise<ClaraThread[]> {
    const threads: ClaraThread[] = []
    const seen = new Set<string>()
    let cursor: string | undefined

    while (threads.length < MAX_THREADS_PER_HARNESS) {
      const page = await forwardDtoTo(
        this.deps,
        connection.harnessId,
        {
          method: 'GET',
          path: '/threads',
          search: query({
            archived: false,
            order: 'desc',
            limit: THREAD_PAGE_LIMIT,
            ...(cursor ? { cursor } : {}),
          }),
        },
        signal,
        parseClaraThreads
      )

      for (const thread of page.data) {
        if (seen.has(thread.id)) continue
        seen.add(thread.id)
        threads.push(thread)
        if (threads.length >= MAX_THREADS_PER_HARNESS) break
      }

      const next = page.cursor.next ?? undefined
      if (!next || next === cursor || page.data.length === 0) break
      cursor = next
    }

    return threads
  }

  private loadSignals(
    connection: HarnessConnection,
    thread: ClaraThread,
    options: { refresh?: boolean }
  ): Promise<ThreadMailboxSignals> {
    return this.signals.forThread(connection.harnessId, thread.id, thread.time.updated, options)
  }

  private async loadTodos(
    connection: HarnessConnection,
    thread: ClaraThread,
    running: boolean,
    signal: AbortSignal,
    options: { refresh?: boolean }
  ): Promise<Pick<ClaraActivityThread, 'todos' | 'todosUnavailable'>> {
    const key = `${connection.harnessId}:${thread.id}`
    const cached = options.refresh ? undefined : this.todoCache.get(key)
    const ttl = running ? TODO_CACHE_MS : IDLE_TODO_CACHE_MS
    if (cached && cached.updated === thread.time.updated && Date.now() - cached.at < ttl) {
      return {
        ...(cached.todos ? { todos: cached.todos } : {}),
        ...(cached.unavailable ? { todosUnavailable: true } : {}),
      }
    }

    const planOptions = thread.fork ? { forkedAt: thread.time.created } : {}
    let page: ClaraThreadMessagesResponse
    try {
      page = await forwardDtoTo(
        this.deps,
        connection.harnessId,
        {
          method: 'GET',
          path: `/threads/${encodeURIComponent(thread.id)}/messages`,
          search: query({ order: 'desc', limit: PLAN_PAGE_SIZE, type: 'assistant' }),
        },
        signal,
        parseClaraThreadMessagesResponse
      )
    } catch {
      this.todoCache.set(key, {
        at: Date.now(),
        updated: thread.time.updated,
        unavailable: true,
      })
      return { todosUnavailable: true }
    }

    // The page is newest first; findPlanTodos scans from the end.
    const todos = findPlanTodos([...page.data].reverse(), planOptions)
    if (todos !== undefined) {
      this.cacheTodos(key, thread, todos)
      return { todos }
    }

    // Mirror the thread panel: when the message page is not the whole history,
    // the newest plan may live in the harness context. A short page proves
    // there is no older transcript to read.
    const hasOlder = Boolean(page.cursor.next) || page.data.length >= PLAN_PAGE_SIZE
    if (hasOlder) {
      try {
        const context = await forwardDtoTo(
          this.deps,
          connection.harnessId,
          {
            method: 'GET',
            path: `/threads/${encodeURIComponent(thread.id)}/context`,
          },
          signal,
          parseClaraThreadMessages
        )
        const fromContext = findPlanTodos(context, planOptions)
        if (fromContext !== undefined) {
          this.cacheTodos(key, thread, fromContext)
          return { todos: fromContext }
        }
      } catch {
        // Context only adds a fallback plan. The transcript was readable, so
        // report no plan instead of marking the whole thread unavailable.
      }
    }

    this.cacheTodos(key, thread, undefined)
    return {}
  }

  private cacheTodos(key: string, thread: ClaraThread, todos: ClaraPlanTodo[] | undefined): void {
    this.todoCache.set(key, {
      at: Date.now(),
      updated: thread.time.updated,
      ...(todos ? { todos } : {}),
    })
  }
}

function compareActivityThreads(left: ClaraActivityThread, right: ClaraActivityThread): number {
  return (
    left.thread.time.created - right.thread.time.created ||
    left.thread.id.localeCompare(right.thread.id)
  )
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next
      next += 1
      if (index >= items.length) return
      results[index] = await run(items[index]!)
    }
  })
  await Promise.all(workers)
  return results
}

function withTimeout(signal: AbortSignal, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  return AbortSignal.any([signal, timeout])
}

function errorStatus(cause: unknown): { code: string; message: string } {
  if (cause instanceof ApiRequestError) {
    return { code: cause.code, message: cause.message }
  }
  return {
    code: cause instanceof Error && cause.name === 'TimeoutError' ? 'timeout' : 'upstream_error',
    message: errorMessage(cause),
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

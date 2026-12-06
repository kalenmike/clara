import { findPlanTodos, type ClaraPlanTodo, type ClaraThread } from '@clara/api-contract'
import type { ApiDependencies } from '../api/context.ts'
import { forwardDtoTo, parseClaraThreadMessagesResponse } from '../api/dto.ts'
import { query } from '../api/harness.ts'
import type { HarnessConnection } from '../harness/types.ts'

/** Match the activity view: plans of running threads change more often. */
const TODO_CACHE_MS = 5_000
const IDLE_TODO_CACHE_MS = 5 * 60_000
const PLAN_PAGE_SIZE = 50

type CacheEntry = {
  at: number
  updated: number
  todos?: ClaraPlanTodo[]
  unavailable?: boolean
}

export type ThreadPlanSnapshot = {
  todos?: ClaraPlanTodo[]
  todosUnavailable?: boolean
}

export type ThreadPlanOptions = {
  /** Ignore every cached entry, as the activity view's manual refresh does. */
  refresh?: boolean
}

export type PlanCompletion = {
  completed: number
  total: number
  rate?: number
}

/**
 * Read the latest plan from a thread transcript. The harness does not expose
 * todos, so the newest completed `todowrite` call is the source of truth. This
 * service owns the read, cache, and pruned lifecycle so Activity and Cases
 * share one parser instead of growing separate copies.
 */
export class ThreadPlanService {
  private readonly deps: ApiDependencies
  private readonly cache = new Map<string, CacheEntry>()

  constructor(deps: ApiDependencies) {
    this.deps = deps
  }

  async load(
    connection: HarnessConnection,
    thread: ClaraThread,
    running: boolean,
    signal: AbortSignal,
    options: ThreadPlanOptions = {}
  ): Promise<ThreadPlanSnapshot> {
    const key = `${connection.harnessId}:${thread.id}`
    const cached = options.refresh ? undefined : this.cache.get(key)
    const ttl = running ? TODO_CACHE_MS : IDLE_TODO_CACHE_MS
    if (cached && cached.updated === thread.time.updated && Date.now() - cached.at < ttl) {
      return {
        ...(cached.todos ? { todos: cached.todos } : {}),
        ...(cached.unavailable ? { todosUnavailable: true } : {}),
      }
    }

    try {
      const page = await forwardDtoTo(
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
      // The page is newest first; findPlanTodos scans from the end.
      const todos = findPlanTodos([...page.data].reverse(), {
        ...(thread.fork ? { forkedAt: thread.time.created } : {}),
      })
      this.cache.set(key, {
        at: Date.now(),
        updated: thread.time.updated,
        ...(todos ? { todos } : {}),
      })
      return todos ? { todos } : {}
    } catch {
      this.cache.set(key, {
        at: Date.now(),
        updated: thread.time.updated,
        unavailable: true,
      })
      return { todosUnavailable: true }
    }
  }

  prune(harnessID: string, threadIDs: Iterable<string>): void {
    const prefix = `${harnessID}:`
    const seen = new Set([...threadIDs].map((threadID) => `${prefix}${threadID}`))
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix) && !seen.has(key)) this.cache.delete(key)
    }
  }

  clear(): void {
    this.cache.clear()
  }
}

/**
 * Completion excludes cancelled plan items from the denominator. A missing or
 * empty plan is "No plan": total 0 and no rate, never 0%.
 */
export function planCompletion(todos: ClaraPlanTodo[] | undefined): PlanCompletion {
  if (!todos) return { completed: 0, total: 0 }

  let completed = 0
  let total = 0
  for (const todo of todos) {
    if (todo.status === 'cancelled') continue
    total += 1
    if (todo.status === 'completed') completed += 1
  }
  return total > 0 ? { completed, total, rate: completed / total } : { completed: 0, total: 0 }
}

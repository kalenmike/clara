import {
  claraPermissionRequestListOutputSchema,
  claraThreadActiveOutputSchema,
  claraThreadSchema,
  claraThreadsResponseSchema,
  type ClaraThread,
  type ClaraThreadActiveOutput,
} from '@clara/api-contract'
import type { z } from 'zod'
import type {
  PanelThread,
  PanelThreadHarness,
  PanelThreadState,
  PanelThreadsQuery,
  PanelThreadsResponse,
} from '@clara/shared-types'
import { HarnessOfflineError, type HarnessConnection } from '../harness/types.ts'
import type { HarnessManager } from '../harness/manager.ts'
import { isAutomationThread } from '../threads/automation.ts'
import {
  normalizeHarnessThread,
  normalizeHarnessThreadsResponse,
} from '../harness/payload-compat.ts'
import { query } from '../api/harness.ts'
import { isHarnessThreadDeletionPending } from './pending-deletion.ts'

const HARNESS_TIMEOUT_MS = 30_000
const REQUEST_TIMEOUT_MS = 8_000
const LIST_PAGE_SIZE = 100
const DEFAULT_LIMIT = 200
const MAX_LIMIT = 500
const MAX_ACTIVE_LOOKUPS = 25
const WORKERS = 4

type ThreadMonitorOptions = {
  harness: HarnessManager
  canAccess: () => boolean
  log?: (message: string, detail?: unknown) => void
}

type HarnessRows = {
  status: PanelThreadHarness
  rows: PanelThread[]
  truncated: boolean
}

type ActiveLookup = {
  threads: ClaraThread[]
  truncated: boolean
}

/**
 * Read every paired harness for the panel's read-only Threads view. The hub
 * normally scopes a request to one harness; this fan-out is the deliberate
 * exception, so a host can find runaway or forgotten work across all of them.
 */
export class ThreadMonitor {
  private readonly options: ThreadMonitorOptions

  constructor(options: ThreadMonitorOptions) {
    this.options = options
  }

  async load(
    request: PanelThreadsQuery = {},
    signal: AbortSignal = new AbortController().signal
  ): Promise<PanelThreadsResponse> {
    const limit = clampLimit(request.limit)
    const connections = this.options.harness
      .list()
      .filter((connection) => !request.harnessID || connection.harnessId === request.harnessID)
      .sort(
        (left, right) =>
          left.createdAt - right.createdAt || left.harnessId.localeCompare(right.harnessId)
      )

    if (!this.options.canAccess()) {
      return {
        generatedAt: new Date().toISOString(),
        threads: [],
        harnesses: connections.map((connection) => disabledStatus(connection)),
        truncated: false,
      }
    }

    const results = await Promise.all(
      connections.map((connection) =>
        this.loadHarness(connection, withTimeout(signal, HARNESS_TIMEOUT_MS), limit, request)
      )
    )

    const threads = results
      .flatMap((result) => result.rows)
      .sort(compareThreads)
      .slice(0, limit * Math.max(1, connections.length))

    return {
      generatedAt: new Date().toISOString(),
      threads,
      harnesses: results.map((result) => result.status),
      truncated: results.some((result) => result.truncated),
    }
  }

  private async loadHarness(
    connection: HarnessConnection,
    signal: AbortSignal,
    limit: number,
    request: PanelThreadsQuery
  ): Promise<HarnessRows> {
    const base = baseStatus(connection)

    if (!connection.online) {
      return {
        rows: [],
        truncated: false,
        status: {
          ...base,
          ok: false,
          code: 'offline',
          message: 'The harness adapter is offline',
        },
      }
    }

    const [listed, active, permissions] = await Promise.allSettled([
      this.listThreads(connection, signal, limit, request.includeArchived === true),
      this.activeThreads(connection, signal),
      this.permissionThreads(connection, signal),
    ])

    if (listed.status === 'rejected') {
      return {
        rows: [],
        truncated: false,
        status: {
          ...base,
          ok: false,
          ...errorStatus(listed.reason),
        },
      }
    }

    const activeIDs =
      active.status === 'fulfilled'
        ? new Set(
            Object.entries(active.value)
              .filter(([, state]) => state.type === 'running')
              .map(([threadID]) => threadID)
          )
        : new Set<string>()
    const awaiting = permissions.status === 'fulfilled' ? permissions.value : new Set<string>()

    const details = new Map<string, ClaraThread>()
    for (const thread of listed.value.threads) details.set(thread.id, thread)
    const lookup = await this.lookupActive(connection, signal, activeIDs, details)
    for (const thread of lookup.threads) details.set(thread.id, thread)

    const rows: PanelThread[] = []
    for (const thread of details.values()) {
      if (
        isHarnessThreadDeletionPending(
          this.options.harness.metadata,
          connection.harnessId,
          thread.id
        )
      ) {
        continue
      }
      const overlaid = this.options.harness.overlayThread(connection.harnessId, thread)
      if (!request.includeArchived && overlaid.time.archived != null) continue
      if (request.runningOnly && !activeIDs.has(overlaid.id)) continue
      const publicThread = this.options.harness.publicThread(connection.harnessId, overlaid)
      if (request.search && !matches(publicThread, request.search)) continue
      const state: PanelThreadState = awaiting.has(overlaid.id)
        ? 'awaiting-input'
        : activeIDs.has(overlaid.id)
          ? 'running'
          : 'idle'
      const parentID = publicThread.parentID
      rows.push(toRow(connection, publicThread, state, parentID))
    }

    const activeFailed = active.status === 'rejected'
    return {
      rows,
      truncated: listed.value.truncated || lookup.truncated,
      status: {
        ...base,
        ok: !activeFailed,
        ...(activeFailed ? { code: 'partial', message: 'The active thread lookup failed' } : {}),
        threadCount: rows.length,
        runningCount: rows.filter((row) => row.state === 'running').length,
      },
    }
  }

  private async listThreads(
    connection: HarnessConnection,
    signal: AbortSignal,
    limit: number,
    includeArchived: boolean
  ): Promise<ActiveLookup> {
    const threads: ClaraThread[] = []
    const seen = new Set<string>()
    let cursor: string | undefined
    let truncated = false

    while (threads.length < limit) {
      const page = await this.request(
        connection,
        {
          method: 'GET',
          path: '/threads',
          search: query({
            ...(includeArchived ? {} : { archived: false }),
            order: 'desc',
            limit: Math.min(LIST_PAGE_SIZE, limit - threads.length),
            ...(cursor ? { cursor } : {}),
          }),
        },
        signal,
        (value) =>
          parse(claraThreadsResponseSchema, normalizeHarnessThreadsResponse(value), 'thread list')
      )

      for (const thread of page.data) {
        if (seen.has(thread.id)) continue
        seen.add(thread.id)
        threads.push(thread)
        if (threads.length >= limit) break
      }

      const next = page.cursor.next ?? undefined
      if (next && next !== cursor && page.data.length > 0 && threads.length < limit) {
        cursor = next
        continue
      }
      truncated = Boolean(next && next !== cursor)
      break
    }

    return { threads, truncated }
  }

  private async activeThreads(
    connection: HarnessConnection,
    signal: AbortSignal
  ): Promise<ClaraThreadActiveOutput> {
    return this.request(
      connection,
      { method: 'GET', path: '/threads/active' },
      signal,
      (value) => parse(claraThreadActiveOutputSchema, value, 'active thread map'),
      true
    )
  }

  private async permissionThreads(
    connection: HarnessConnection,
    signal: AbortSignal
  ): Promise<Set<string>> {
    const result = await this.request(
      connection,
      { method: 'GET', path: '/permissions' },
      signal,
      (value) => parse(claraPermissionRequestListOutputSchema, value, 'permission requests')
    )
    return new Set(result.data.map((request) => request.threadID))
  }

  private async lookupActive(
    connection: HarnessConnection,
    signal: AbortSignal,
    activeIDs: ReadonlySet<string>,
    details: ReadonlyMap<string, ClaraThread>
  ): Promise<ActiveLookup> {
    const missing = [...activeIDs].filter((threadID) => !details.has(threadID))
    const truncated = missing.length > MAX_ACTIVE_LOOKUPS
    const selected = missing.slice(0, MAX_ACTIVE_LOOKUPS)
    const threads = await mapLimit(selected, WORKERS, async (threadID) => {
      try {
        return await this.request(
          connection,
          { method: 'GET', path: `/threads/${encodeURIComponent(threadID)}` },
          signal,
          (value) => parse(claraThreadSchema, normalizeHarnessThread(value), 'thread'),
          true
        )
      } catch {
        // A thread can disappear between the active lookup and this request.
        return undefined
      }
    })
    return {
      threads: threads.filter((thread): thread is ClaraThread => thread !== undefined),
      truncated,
    }
  }

  private async request<T>(
    connection: HarnessConnection,
    input: { method: 'GET'; path: string; search?: string },
    signal: AbortSignal,
    parseValue: (value: unknown) => T,
    unwrapData = false
  ): Promise<T> {
    const response = await this.options.harness.requestFor(
      connection.harnessId,
      input,
      AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
    )
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw new Error(text.trim() || `The harness responded with ${response.status}`)
    }
    const value = (await response.json()) as unknown
    const parsed = unwrapData && isRecord(value) && 'data' in value ? value.data : value
    return parseValue(parsed)
  }
}

function toRow(
  connection: HarnessConnection,
  thread: ClaraThread,
  state: PanelThreadState,
  parentID: string | undefined
): PanelThread {
  return {
    id: thread.id,
    harnessID: connection.harnessId,
    harnessLabel: connection.label,
    harnessKind: connection.kind,
    ...(thread.title ? { title: thread.title } : {}),
    ...(thread.agent ? { agent: thread.agent } : {}),
    ...(thread.model ? { model: modelLabel(thread) } : {}),
    directory: thread.location.directory,
    ...(thread.spaceID ? { spaceID: thread.spaceID } : {}),
    ...(thread.projectID ? { projectID: thread.projectID } : {}),
    ...(parentID ? { parentID } : {}),
    state,
    archived: thread.time.archived != null,
    snoozed: thread.metadata?.snoozed === true,
    automation: isAutomationThread(thread),
    createdAt: new Date(thread.time.created).toISOString(),
    updatedAt: new Date(thread.time.updated).toISOString(),
  }
}

function baseStatus(connection: HarnessConnection): PanelThreadHarness {
  return {
    harnessID: connection.harnessId,
    label: connection.label,
    kind: connection.kind,
    online: connection.online,
    ok: true,
    threadCount: 0,
    runningCount: 0,
  }
}

function disabledStatus(connection: HarnessConnection): PanelThreadHarness {
  return {
    ...baseStatus(connection),
    ok: false,
    code: 'disabled',
    message: 'Harness access is disabled by an admin setting',
  }
}

function compareThreads(left: PanelThread, right: PanelThread): number {
  const rank = (thread: PanelThread) =>
    thread.state === 'running' ? 0 : thread.state === 'awaiting-input' ? 1 : 2
  return (
    rank(left) - rank(right) ||
    right.updatedAt.localeCompare(left.updatedAt) ||
    left.harnessID.localeCompare(right.harnessID) ||
    left.id.localeCompare(right.id)
  )
}

function matches(thread: ClaraThread, search: string): boolean {
  const text = search.trim().toLowerCase()
  if (!text) return true
  return [thread.title, thread.agent, thread.id, thread.location.directory, modelLabel(thread)]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(text)
}

function modelLabel(thread: ClaraThread): string | undefined {
  return thread.model ? `${thread.model.providerID}/${thread.model.id}` : undefined
}

function clampLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_LIMIT
  return Math.max(1, Math.min(MAX_LIMIT, Math.trunc(value)))
}

function parse<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new Error(`The harness returned an invalid ${label}`)
  return result.data
}

function errorStatus(cause: unknown): { code: string; message: string } {
  if (cause instanceof HarnessOfflineError) {
    return { code: 'offline', message: cause.message }
  }
  return {
    code: cause instanceof Error && cause.name === 'TimeoutError' ? 'timeout' : 'upstream_error',
    message: cause instanceof Error ? cause.message : String(cause),
  }
}

function withTimeout(signal: AbortSignal, timeoutMs: number): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

import { hostname } from 'node:os'
import type {
  ClaraBackgroundWork,
  ClaraEvent,
  ClaraJsonValue,
  ClaraPermissionRequest,
  ClaraRunningHarness,
  ClaraRunningThread,
  ClaraRunningTool,
  ClaraRunningToolKind,
  ClaraRunningToolsResponse,
  ClaraThread,
  ClaraThreadMessage,
  ClaraThreadWaitingOutput,
} from '@clara/api-contract'
import { harnessHostSummary, type HostResourceMetrics } from '@clara/shared-types'
import { ApiRequestError, type ApiDependencies } from '../api/context.ts'
import {
  forwardDtoTo,
  parseClaraPermissionRequests,
  parseClaraThread,
  parseClaraThreadBackground,
  parseClaraThreadActive,
  parseClaraThreadMessagesResponse,
} from '../api/dto.ts'
import { query } from '../api/harness.ts'
import type { HarnessEvent } from '../harness/events.ts'
import { HostMetricsCache } from '../harness/host-metrics.ts'
import type { HarnessConnection } from '../harness/types.ts'
import { isAutomationThread } from '../threads/automation.ts'
import { pendingEvent, pendingHarness, withoutPending } from './pending.ts'

/** The snapshot catches missed events; live tool events keep the view current between syncs. */
const SNAPSHOT_TTL_MS = 10_000
const HARNESS_TIMEOUT_MS = 10_000
const MESSAGE_PAGE_SIZE = 20
const MAX_SUMMARY_LENGTH = 180
const SHELL_TOOLS = new Set(['bash', 'shell', 'terminal'])
const SUMMARY_KEYS = ['path', 'filePath', 'pattern', 'query', 'url', 'description', 'command']

type StoredTool = {
  key: string
  harnessID: string
  threadID: string
  assistantMessageID: string
  id: string
  name: string
  kind: ClaraRunningToolKind
  command?: string
  summary?: string
  inputKnown: boolean
  startedAt: number
  updatedAt: number
}

type StoredBackground = {
  key: string
  harnessID: string
  threadID: string
  work: ClaraBackgroundWork
  /** Hub receive time, used to keep live events newer than a snapshot. */
  receivedAt: number
}

type SnapshotTool = {
  assistantMessageID: string
  id: string
  name: string
  kind: ClaraRunningToolKind
  command?: string
  summary?: string
  inputKnown: boolean
  startedAt: number
}

type ThreadSnapshot = {
  threadKey: string
  tools?: SnapshotTool[]
  /** The harness confirmed this thread is hub-owned automation. */
  excluded?: boolean
}

type ThreadState = {
  harnessID: string
  threadID: string
  running: boolean
  revision: number
}

type PermissionState = {
  harnessID: string
  threadID: string
  requestID: string
  active: boolean
  toolKey?: string
  revision: number
}

type FormState = {
  harnessID: string
  threadID: string
  active: boolean
}

export type RunningToolsOptions = {
  /** Clara spaces to include. Omit to include every paired harness. */
  spaceIDs?: readonly string[]
  /** Reconcile with harnesses now instead of using the snapshot cache. */
  refresh?: boolean
}

/**
 * In-memory view of in-flight harness tool calls. The hub event stream supplies
 * live changes; a bounded snapshot per harness reconciles calls that started
 * before the hub subscribed and repairs gaps after a reconnect. Nothing here is
 * persisted or retained after a call finishes.
 */
export class RunningActivityService {
  private readonly deps: ApiDependencies
  private readonly tools = new Map<string, StoredTool>()
  /** Background work outlives its turn, so Thread lifecycle events never clear it. */
  private readonly background = new Map<string, StoredBackground>()
  private readonly threads = new Map<string, ClaraThread>()
  private readonly threadStates = new Map<string, ThreadState>()
  private readonly permissions = new Map<string, PermissionState>()
  private readonly forms = new Map<string, FormState>()
  private readonly syncAt = new Map<string, number>()
  private readonly syncStatus = new Map<string, { ok: boolean; code?: string; message?: string }>()
  private readonly syncing = new Map<string, Promise<void>>()
  private revision = 0
  private hostMetrics?: HostMetricsCache
  private unsubscribe?: () => void

  constructor(deps: ApiDependencies) {
    this.deps = deps
    this.hostMetrics = deps.hostMetrics
  }

  /** Subscribe once the shared harness event hub exists. */
  start(): void {
    if (this.unsubscribe) return
    const events = this.deps.events?.()
    if (!events) return
    this.unsubscribe = events.subscribe((frame) => this.handleEvent(frame))
  }

  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }

  async load(
    options: RunningToolsOptions = {},
    signal?: AbortSignal
  ): Promise<ClaraRunningToolsResponse> {
    this.start()
    if (!this.deps.canAccess()) {
      throw new ApiRequestError(403, 'disabled', 'Harness access is disabled by an admin setting')
    }

    const spaceIDs = options.spaceIDs?.length ? new Set(options.spaceIDs) : undefined
    const connections = this.connectionsFor(spaceIDs)
    const online = connections.filter((connection) => connection.online)
    const onlineHarnessIDs = new Set(online.map((connection) => connection.harnessId))
    const now = Date.now()
    const [, resources] = await Promise.all([
      Promise.all(
        online.map((connection) => this.ensureSnapshot(connection, options.refresh === true))
      ),
      this.hostMetricsCache().snapshot(now, onlineHarnessIDs),
    ])

    const candidates = [...this.tools.values()].filter((tool) =>
      onlineHarnessIDs.has(tool.harnessID)
    )
    const backgroundCandidates = [...this.background.values()].filter((entry) =>
      onlineHarnessIDs.has(entry.harnessID)
    )
    const runningThreadStates = [...this.threadStates.values()].filter(
      (state) => state.running && onlineHarnessIDs.has(state.harnessID)
    )
    await this.resolveMissingThreads(
      [
        ...candidates.map((tool) => ({
          harnessID: tool.harnessID,
          threadID: tool.threadID,
        })),
        ...backgroundCandidates.map((entry) => ({
          harnessID: entry.harnessID,
          threadID: entry.threadID,
        })),
        ...runningThreadStates.map((state) => ({
          harnessID: state.harnessID,
          threadID: state.threadID,
        })),
      ],
      signal
    )

    const waitingToolKeys = this.waitingToolKeys()
    const blockedThreadKeys = this.blockedThreadKeys()
    const data: ClaraRunningTool[] = []
    for (const tool of candidates) {
      const thread = this.threads.get(threadKey(tool.harnessID, tool.threadID))
      if (!thread) continue
      if (spaceIDs && (!thread.spaceID || !spaceIDs.has(thread.spaceID))) continue
      const waiting = waitingToolKeys.has(tool.key)
      data.push({
        id: tool.id,
        harnessID: tool.harnessID,
        thread,
        name: tool.name || (tool.kind === 'command' ? 'shell' : 'tool'),
        kind: tool.kind,
        status: waiting ? 'waiting' : tool.inputKnown ? 'running' : 'starting',
        ...(tool.command ? { command: tool.command } : {}),
        ...(tool.summary ? { summary: tool.summary } : {}),
        startedAt: tool.startedAt,
        updatedAt: tool.updatedAt,
      })
    }
    for (const entry of backgroundCandidates) {
      const thread = this.threads.get(threadKey(entry.harnessID, entry.threadID))
      if (!thread) continue
      if (spaceIDs && (!thread.spaceID || !spaceIDs.has(thread.spaceID))) continue
      data.push(backgroundRow(entry, thread))
    }
    data.sort(compareRunningTools)

    const harnessOrder = new Map(
      connections.map((connection, index) => [connection.harnessId, index])
    )
    const threads: ClaraRunningThread[] = []
    for (const state of this.threadStates.values()) {
      if (!state.running || !onlineHarnessIDs.has(state.harnessID)) continue
      const key = threadKey(state.harnessID, state.threadID)
      if (blockedThreadKeys.has(key)) continue
      const thread = this.threads.get(key)
      if (!thread || isAutomationThread(thread) || thread.signals?.awaitingInput) continue
      if (spaceIDs && (!thread.spaceID || !spaceIDs.has(thread.spaceID))) continue
      threads.push({ harnessID: state.harnessID, thread })
    }
    threads.sort((left, right) => compareRunningThreads(left, right, harnessOrder))

    const harnesses = connections.map((connection) =>
      this.harnessStatus(connection, resources.get(connection.harnessId))
    )
    return { data, threads, harnesses, hubMachine: hubMachineInfo() }
  }

  /**
   * Threads still waiting on background work after their turn settles. This is
   * deliberately separate from the running map so clients can keep the
   * thread's mailbox state without making it an interruptible run.
   */
  async waiting(
    options: { refresh?: boolean } = {},
    signal?: AbortSignal
  ): Promise<ClaraThreadWaitingOutput> {
    this.start()
    if (!this.deps.canAccess()) {
      throw new ApiRequestError(403, 'disabled', 'Harness access is disabled by an admin setting')
    }

    const connections = this.connectionsFor(undefined).filter(supportsBackground)
    const online = connections.filter((connection) => connection.online)
    const onlineHarnessIDs = new Set(online.map((connection) => connection.harnessId))
    await Promise.all(
      online.map((connection) => this.ensureSnapshot(connection, options.refresh === true))
    )

    const entries = [...this.background.values()].filter((entry) =>
      onlineHarnessIDs.has(entry.harnessID)
    )
    await this.resolveMissingThreads(
      entries.map((entry) => ({ harnessID: entry.harnessID, threadID: entry.threadID })),
      signal
    )

    const waiting: ClaraThreadWaitingOutput = {}
    for (const entry of entries) {
      const thread = this.threads.get(threadKey(entry.harnessID, entry.threadID))
      if (!thread || isAutomationThread(thread)) continue
      const current = waiting[thread.id]
      waiting[thread.id] = {
        type: 'background',
        count: (current?.type === 'background' ? current.count : 0) + 1,
      }
    }
    return waiting
  }

  private hostMetricsCache(): HostMetricsCache {
    this.hostMetrics ??= new HostMetricsCache(this.deps.harness)
    return this.hostMetrics
  }

  /** Apply one harness event to the live tool map. Exposed for deterministic tests. */
  handleEvent(frame: HarnessEvent): void {
    try {
      this.applyEvent(frame.harnessID, frame.event)
    } catch (cause) {
      this.deps.log('running activity event failed', cause)
    }
  }

  private applyEvent(harnessID: string, event: ClaraEvent): void {
    if (pendingEvent(this.deps.harness.metadata, harnessID, event)) return
    switch (event.type) {
      case 'thread.tool.input.started': {
        const data = event.data
        const key = toolKey(harnessID, data.threadID, data.assistantMessageID, data.id)
        const existing = this.tools.get(key)
        const input = existing && existing.inputKnown ? this.inputFromTool(existing) : undefined
        const described = describeTool(data.name, input)
        const receivedAt = Date.now()
        this.tools.set(key, {
          key,
          harnessID,
          threadID: data.threadID,
          assistantMessageID: data.assistantMessageID,
          id: data.id,
          ...described,
          name: data.name,
          inputKnown: existing?.inputKnown ?? false,
          startedAt: existing?.startedAt ?? event.created,
          updatedAt: receivedAt,
        })
        return
      }

      case 'thread.tool.called': {
        const data = event.data
        const key = toolKey(harnessID, data.threadID, data.assistantMessageID, data.id)
        const existing = this.tools.get(key)
        const described = describeTool(existing?.name || data.name || '', data.input)
        const receivedAt = Date.now()
        this.tools.set(key, {
          key,
          harnessID,
          threadID: data.threadID,
          assistantMessageID: data.assistantMessageID,
          id: data.id,
          ...described,
          name: existing?.name || data.name || described.name || '',
          inputKnown: true,
          startedAt: existing?.startedAt ?? event.created,
          updatedAt: receivedAt,
        })
        return
      }

      case 'thread.tool.progress': {
        const data = event.data
        const tool = this.tools.get(
          toolKey(harnessID, data.threadID, data.assistantMessageID, data.id)
        )
        if (tool) tool.updatedAt = Date.now()
        return
      }

      case 'thread.tool.success':
      case 'thread.tool.failed': {
        const data = event.data
        this.removeTool(toolKey(harnessID, data.threadID, data.assistantMessageID, data.id))
        return
      }

      case 'thread.shell.started': {
        const shell = event.data.shell
        const key = toolKey(harnessID, event.data.threadID, `shell:${shell.id}`, shell.id)
        this.tools.set(key, {
          key,
          harnessID,
          threadID: event.data.threadID,
          assistantMessageID: `shell:${shell.id}`,
          id: shell.id,
          name: 'shell',
          kind: 'command',
          command: shell.command,
          inputKnown: true,
          startedAt: shell.time.started,
          updatedAt: Date.now(),
        })
        return
      }

      case 'thread.shell.ended': {
        const shell = event.data.shell
        this.removeTool(toolKey(harnessID, event.data.threadID, `shell:${shell.id}`, shell.id))
        return
      }

      case 'thread.background.started':
      case 'thread.background.updated': {
        const { threadID, work } = event.data
        if (work.status !== 'running') {
          this.background.delete(backgroundKey(harnessID, threadID, work.id))
          return
        }
        this.setBackground(harnessID, threadID, work, Date.now())
        return
      }

      case 'thread.background.ended': {
        const { threadID, work } = event.data
        this.background.delete(backgroundKey(harnessID, threadID, work.id))
        return
      }

      case 'thread.execution.started': {
        this.setThreadRunning(harnessID, event.data.threadID, true, ++this.revision)
        return
      }

      case 'thread.idle':
      case 'thread.execution.succeeded':
      case 'thread.execution.failed':
      case 'thread.execution.interrupted': {
        this.clearThread(harnessID, event.data.threadID)
        return
      }

      case 'thread.deleted': {
        this.clearThread(harnessID, event.data.threadID)
        this.clearBackground(harnessID, event.data.threadID)
        this.threads.delete(threadKey(harnessID, event.data.threadID))
        return
      }

      case 'permission.asked': {
        const request = event.data
        const revision = ++this.revision
        const key = permissionKey(harnessID, request.id)
        const existing = this.permissions.get(key)
        const sourceKey = request.source
          ? toolKey(harnessID, request.threadID, request.source.messageID, request.source.id)
          : existing?.active
            ? existing.toolKey
            : undefined
        this.permissions.set(key, {
          harnessID,
          threadID: request.threadID,
          requestID: request.id,
          active: true,
          ...(sourceKey ? { toolKey: sourceKey } : {}),
          revision,
        })
        return
      }

      case 'permission.replied': {
        const data = event.data
        const key = permissionKey(harnessID, data.requestID)
        const existing = this.permissions.get(key)
        const sourceKey = existing?.toolKey
        this.permissions.set(key, {
          harnessID,
          threadID: existing?.threadID ?? data.threadID,
          requestID: data.requestID,
          active: false,
          ...(sourceKey ? { toolKey: sourceKey } : {}),
          revision: ++this.revision,
        })
        if (data.reply === 'reject' && sourceKey) this.removeTool(sourceKey)
        return
      }

      case 'form.created': {
        const form = event.data.form
        this.forms.set(formKey(harnessID, form.id), {
          harnessID,
          threadID: form.threadID,
          active: true,
        })
        return
      }

      case 'form.replied':
      case 'form.cancelled': {
        const data = event.data
        const key = formKey(harnessID, data.id)
        const existing = this.forms.get(key)
        this.forms.set(key, {
          harnessID,
          threadID: existing?.threadID ?? data.threadID,
          active: false,
        })
        return
      }

      default:
        return
    }
  }

  private inputFromTool(tool: StoredTool): Record<string, ClaraJsonValue> {
    return {
      ...(tool.command ? { command: tool.command } : {}),
      ...(tool.summary ? { description: tool.summary } : {}),
    }
  }

  private setBackground(
    harnessID: string,
    threadID: string,
    work: ClaraBackgroundWork,
    receivedAt: number
  ): void {
    const key = backgroundKey(harnessID, threadID, work.id)
    this.background.set(key, { key, harnessID, threadID, work, receivedAt })
  }

  private clearBackground(harnessID: string, threadID: string): void {
    for (const [key, entry] of this.background) {
      if (entry.harnessID === harnessID && entry.threadID === threadID) {
        this.background.delete(key)
      }
    }
  }

  private removeTool(key: string): void {
    this.tools.delete(key)
    for (const [permissionKeyValue, state] of this.permissions) {
      if (state.toolKey !== key) continue
      const next = { ...state }
      delete next.toolKey
      this.permissions.set(permissionKeyValue, next)
    }
  }

  private setThreadRunning(
    harnessID: string,
    threadID: string,
    running: boolean,
    revision: number
  ): void {
    const key = threadKey(harnessID, threadID)
    const existing = this.threadStates.get(key)
    if (existing && existing.revision > revision) return
    this.threadStates.set(key, { harnessID, threadID, running, revision })
  }

  private clearThread(harnessID: string, threadID: string): void {
    const revision = ++this.revision
    this.setThreadRunning(harnessID, threadID, false, revision)
    for (const [key, tool] of this.tools) {
      if (tool.harnessID === harnessID && tool.threadID === threadID) this.removeTool(key)
    }
    for (const [key, state] of this.permissions) {
      if (!state.active || state.harnessID !== harnessID || state.threadID !== threadID) continue
      this.permissions.set(key, { ...state, active: false, revision })
    }
    for (const [key, state] of this.forms) {
      if (!state.active || state.harnessID !== harnessID || state.threadID !== threadID) continue
      this.forms.set(key, { ...state, active: false })
    }
  }

  private waitingToolKeys(): Set<string> {
    const keys = new Set<string>()
    for (const state of this.permissions.values()) {
      if (state.active && state.toolKey) keys.add(state.toolKey)
    }
    return keys
  }

  private blockedThreadKeys(): Set<string> {
    const keys = new Set<string>()
    for (const state of this.permissions.values()) {
      if (state.active) keys.add(threadKey(state.harnessID, state.threadID))
    }
    for (const state of this.forms.values()) {
      if (state.active) keys.add(threadKey(state.harnessID, state.threadID))
    }
    return keys
  }

  private connectionsFor(spaceIDs: Set<string> | undefined): HarnessConnection[] {
    const connections = [...this.deps.harness.list()].sort(
      (left, right) =>
        left.createdAt - right.createdAt || left.harnessId.localeCompare(right.harnessId)
    )
    if (!spaceIDs) return connections

    const harnessIDs = new Set<string>()
    for (const spaceID of spaceIDs) {
      const space = this.deps.harness.spaces.get(spaceID)
      if (!space) continue
      for (const project of space.projects) {
        for (const location of project.locations) harnessIDs.add(location.harnessID)
      }
    }
    return connections.filter((connection) => harnessIDs.has(connection.harnessId))
  }

  private harnessStatus(
    connection: HarnessConnection,
    resources?: HostResourceMetrics
  ): ClaraRunningHarness {
    const status = this.syncStatus.get(connection.harnessId)
    const host = harnessHostSummary(connection.host)
    const hostInfo = connection.host
    if (!connection.online) {
      return {
        harnessID: connection.harnessId,
        kind: connection.kind,
        label: connection.label,
        ...(host ? { host } : {}),
        ...(hostInfo ? { hostInfo } : {}),
        online: false,
        ok: false,
        code: 'offline',
        message: 'The harness adapter is offline',
        createdAt: connection.createdAt,
      }
    }
    return {
      harnessID: connection.harnessId,
      kind: connection.kind,
      label: connection.label,
      ...(host ? { host } : {}),
      ...(hostInfo ? { hostInfo } : {}),
      ...(resources ? { resources } : {}),
      online: true,
      ok: status?.ok ?? false,
      ...(status?.code ? { code: status.code } : {}),
      ...(status?.message ? { message: status.message } : {}),
      createdAt: connection.createdAt,
    }
  }

  private ensureSnapshot(connection: HarnessConnection, refresh: boolean): Promise<void> {
    if (!refresh && Date.now() - (this.syncAt.get(connection.harnessId) ?? 0) < SNAPSHOT_TTL_MS) {
      return Promise.resolve()
    }
    const existing = this.syncing.get(connection.harnessId)
    if (existing) return existing
    if (connection.harnessReachable === false) {
      this.syncAt.set(connection.harnessId, Date.now())
      this.syncStatus.set(connection.harnessId, {
        ok: false,
        code: 'unreachable',
        message: connection.harnessError ?? 'The harness is not reachable',
      })
      return Promise.resolve()
    }
    const task = this.snapshotHarness(connection)
      .catch((cause) => {
        this.syncStatus.set(connection.harnessId, {
          ok: false,
          code:
            cause instanceof Error && cause.name === 'TimeoutError' ? 'timeout' : 'upstream_error',
          message: cause instanceof Error ? cause.message : String(cause),
        })
      })
      .finally(() => {
        this.syncAt.set(connection.harnessId, Date.now())
        this.syncing.delete(connection.harnessId)
      })
    this.syncing.set(connection.harnessId, task)
    return task
  }

  private async snapshotHarness(connection: HarnessConnection): Promise<void> {
    const harnessID = connection.harnessId
    const snapshotRevision = ++this.revision
    const startedAt = Date.now()
    const signal = AbortSignal.timeout(HARNESS_TIMEOUT_MS)

    const active = await forwardDtoTo(
      this.deps,
      harnessID,
      { method: 'GET', path: '/threads/active' },
      signal,
      parseClaraThreadActive,
      true
    )
    const activeIDs = Object.entries(active)
      .filter(
        ([threadID, state]) =>
          state.type === 'running' &&
          !pendingHarness(this.deps.harness.metadata, harnessID, threadID)
      )
      .map(([threadID]) => threadID)

    const permissionsPromise = forwardDtoTo(
      this.deps,
      harnessID,
      { method: 'GET', path: '/permissions' },
      signal,
      parseClaraPermissionRequests
    ).then(
      (result) => result.data,
      () => undefined
    )

    const backgroundPromise = supportsBackground(connection)
      ? forwardDtoTo(
          this.deps,
          harnessID,
          { method: 'GET', path: '/threads/background' },
          signal,
          parseClaraThreadBackground
        ).then(
          (result) => result.data,
          () => undefined
        )
      : Promise.resolve(undefined)

    const threadSnapshots = await Promise.all(
      activeIDs.map((threadID) => this.snapshotThread(connection, threadID, signal))
    )
    const permissions = await permissionsPromise
    const background = await backgroundPromise

    const activeThreadKeys = new Set(activeIDs.map((threadID) => threadKey(harnessID, threadID)))
    for (const [key, tool] of this.tools) {
      if (tool.harnessID !== harnessID) continue
      if (
        !activeThreadKeys.has(threadKey(harnessID, tool.threadID)) &&
        tool.updatedAt <= startedAt
      ) {
        this.removeTool(key)
      }
    }

    let partial = false
    const excludedThreadKeys = new Set<string>()
    for (const snapshot of threadSnapshots) {
      if (snapshot.excluded) {
        excludedThreadKeys.add(snapshot.threadKey)
        continue
      }
      if (!snapshot.tools) {
        partial = true
        continue
      }
      this.reconcileThread(harnessID, snapshot, startedAt)
    }

    const keep = <T extends { threadID: string }>(items: readonly T[]): T[] =>
      withoutPending(this.deps.harness.metadata, harnessID, items)
    if (permissions) this.reconcilePermissions(harnessID, keep(permissions), snapshotRevision)
    if (background) this.reconcileBackground(harnessID, keep(background), startedAt)
    else if (!supportsBackground(connection)) this.dropHarnessBackground(harnessID)
    this.reconcileRunningThreads(harnessID, activeThreadKeys, excludedThreadKeys, snapshotRevision)

    this.syncStatus.set(harnessID, {
      ok: !partial,
      ...(partial
        ? {
            code: 'partial',
            message: 'Some running threads could not be read; live events still apply',
          }
        : {}),
    })
  }

  private async snapshotThread(
    connection: HarnessConnection,
    threadID: string,
    signal: AbortSignal
  ): Promise<ThreadSnapshot> {
    const harnessID = connection.harnessId
    if (pendingHarness(this.deps.harness.metadata, harnessID, threadID)) {
      return { threadKey: threadKey(harnessID, threadID), excluded: true }
    }
    let raw: ClaraThread
    try {
      raw = await forwardDtoTo(
        this.deps,
        harnessID,
        { method: 'GET', path: `/threads/${encodeURIComponent(threadID)}` },
        signal,
        parseClaraThread
      )
    } catch {
      return { threadKey: threadKey(harnessID, threadID) }
    }
    const overlaid = this.deps.harness.overlayThread(harnessID, raw)
    if (isAutomationThread(overlaid)) {
      return { threadKey: threadKey(harnessID, threadID), excluded: true }
    }
    const thread = this.deps.harness.publicThread(harnessID, overlaid)
    this.threads.set(threadKey(harnessID, threadID), thread)

    try {
      const page = await forwardDtoTo(
        this.deps,
        harnessID,
        {
          method: 'GET',
          path: `/threads/${encodeURIComponent(threadID)}/messages`,
          search: query({ order: 'desc', limit: MESSAGE_PAGE_SIZE, type: 'assistant' }),
        },
        signal,
        parseClaraThreadMessagesResponse
      )
      return {
        threadKey: threadKey(harnessID, threadID),
        tools: extractRunningTools(page.data),
      }
    } catch {
      return { threadKey: threadKey(harnessID, threadID) }
    }
  }

  private reconcileThread(
    harnessID: string,
    snapshot: ThreadSnapshot,
    snapshotStartedAt: number
  ): void {
    const threadID = threadIdFromKey(snapshot.threadKey)
    const fromSnapshot = new Map<string, StoredTool>()
    for (const item of snapshot.tools ?? []) {
      const key = toolKey(harnessID, threadID, item.assistantMessageID, item.id)
      fromSnapshot.set(key, {
        key,
        harnessID,
        threadID,
        assistantMessageID: item.assistantMessageID,
        id: item.id,
        name: item.name,
        kind: item.kind,
        ...(item.command ? { command: item.command } : {}),
        ...(item.summary ? { summary: item.summary } : {}),
        inputKnown: item.inputKnown,
        startedAt: item.startedAt,
        updatedAt: snapshotStartedAt,
      })
    }

    for (const [key, tool] of this.tools) {
      if (tool.harnessID !== harnessID) continue
      if (threadKey(harnessID, tool.threadID) !== snapshot.threadKey) continue
      if (tool.updatedAt > snapshotStartedAt) continue
      if (!fromSnapshot.has(key)) this.removeTool(key)
    }
    for (const [key, tool] of fromSnapshot) {
      const existing = this.tools.get(key)
      if (!existing || existing.updatedAt <= snapshotStartedAt) this.tools.set(key, tool)
    }
  }

  private reconcileBackground(
    harnessID: string,
    entries: readonly { threadID: string; work: ClaraBackgroundWork }[],
    snapshotStartedAt: number
  ): void {
    const current = new Set<string>()
    for (const { threadID, work } of entries) {
      if (work.status !== 'running') continue
      const key = backgroundKey(harnessID, threadID, work.id)
      current.add(key)
      const existing = this.background.get(key)
      if (existing && existing.receivedAt > snapshotStartedAt) continue
      this.setBackground(harnessID, threadID, work, snapshotStartedAt)
    }
    for (const [key, entry] of this.background) {
      if (entry.harnessID !== harnessID || current.has(key)) continue
      if (entry.receivedAt > snapshotStartedAt) continue
      this.background.delete(key)
    }
  }

  /** An adapter that stops advertising background work cannot leave stale rows. */
  private dropHarnessBackground(harnessID: string): void {
    for (const [key, entry] of this.background) {
      if (entry.harnessID === harnessID) this.background.delete(key)
    }
  }

  private reconcilePermissions(
    harnessID: string,
    permissions: readonly ClaraPermissionRequest[],
    snapshotRevision: number
  ): void {
    const current = new Set<string>()
    for (const request of permissions) {
      const key = permissionKey(harnessID, request.id)
      current.add(key)
      const existing = this.permissions.get(key)
      if (existing && existing.revision > snapshotRevision) continue
      const sourceKey = request.source
        ? toolKey(harnessID, request.threadID, request.source.messageID, request.source.id)
        : undefined
      this.permissions.set(key, {
        harnessID,
        threadID: request.threadID,
        requestID: request.id,
        active: true,
        ...(sourceKey ? { toolKey: sourceKey } : {}),
        revision: snapshotRevision,
      })
    }
    for (const [key, state] of this.permissions) {
      if (state.harnessID !== harnessID) continue
      if (current.has(key)) continue
      if (!state.active) {
        if (state.revision < snapshotRevision) this.permissions.delete(key)
        continue
      }
      if (state.revision > snapshotRevision) continue
      this.permissions.set(key, { ...state, active: false, revision: snapshotRevision })
    }
  }

  private reconcileRunningThreads(
    harnessID: string,
    activeThreadKeys: ReadonlySet<string>,
    excludedThreadKeys: ReadonlySet<string>,
    snapshotRevision: number
  ): void {
    for (const key of activeThreadKeys) {
      if (excludedThreadKeys.has(key)) continue
      const existing = this.threadStates.get(key)
      if (existing && existing.revision > snapshotRevision) continue
      this.threadStates.set(key, {
        harnessID,
        threadID: threadIdFromKey(key),
        running: true,
        revision: snapshotRevision,
      })
    }
    for (const [key, state] of this.threadStates) {
      if (state.harnessID !== harnessID) continue
      if (state.revision > snapshotRevision) continue
      if (activeThreadKeys.has(key) && !excludedThreadKeys.has(key)) continue
      if (!state.running) continue
      this.threadStates.set(key, { ...state, running: false, revision: snapshotRevision })
    }
  }

  private async resolveMissingThreads(
    targets: readonly { harnessID: string; threadID: string }[],
    signal?: AbortSignal
  ): Promise<void> {
    const missing = new Map<string, { harnessID: string; threadID: string }>()
    for (const target of targets) {
      const key = threadKey(target.harnessID, target.threadID)
      if (!this.threads.has(key) && !missing.has(key)) missing.set(key, target)
    }
    if (missing.size === 0) return
    const timeout = AbortSignal.timeout(HARNESS_TIMEOUT_MS)
    const bounded = signal ? AbortSignal.any([signal, timeout]) : timeout
    await Promise.all(
      [...missing].map(async ([key, target]) => {
        try {
          if (pendingHarness(this.deps.harness.metadata, target.harnessID, target.threadID)) return
          const raw = await forwardDtoTo(
            this.deps,
            target.harnessID,
            { method: 'GET', path: `/threads/${encodeURIComponent(target.threadID)}` },
            bounded,
            parseClaraThread
          )
          const overlaid = this.deps.harness.overlayThread(target.harnessID, raw)
          if (isAutomationThread(overlaid)) return
          this.threads.set(key, this.deps.harness.publicThread(target.harnessID, overlaid))
        } catch {
          // The next snapshot or event-driven lookup can retry.
        }
      })
    )
  }
}

/** True when the adapter can list running background work for snapshots. */
function supportsBackground(connection: HarnessConnection): boolean {
  return connection.capabilities.background === true
}

function backgroundRow(entry: StoredBackground, thread: ClaraThread): ClaraRunningTool {
  const work = entry.work
  const command = work.kind === 'command' ? work.command : undefined
  const summary = work.summary ?? work.description
  return {
    id: work.id,
    harnessID: entry.harnessID,
    thread,
    name: work.name || (work.kind === 'command' ? 'shell' : work.kind),
    kind: work.kind === 'command' && command ? 'command' : 'tool',
    status: 'running',
    ...(command ? { command } : {}),
    ...(summary ? { summary: summarize(summary) } : {}),
    startedAt: work.time.started,
    updatedAt: work.time.updated ?? entry.receivedAt,
    background: true,
    ...(work.toolID ? { toolID: work.toolID } : {}),
  }
}

function extractRunningTools(messages: readonly ClaraThreadMessage[]): SnapshotTool[] {
  const result = new Map<string, SnapshotTool>()
  for (const message of messages) {
    if (message.type !== 'assistant') continue
    for (const part of message.content) {
      if (part.type !== 'tool') continue
      if (part.state.status !== 'running' && part.state.status !== 'streaming') continue
      const key = `${message.id}\0${part.id}`
      if (result.has(key)) continue
      const input = part.state.status === 'running' ? part.state.input : undefined
      const described = describeTool(part.name, input)
      result.set(key, {
        assistantMessageID: message.id,
        id: part.id,
        name: described.name ?? part.name,
        kind: described.kind,
        ...(described.command ? { command: described.command } : {}),
        ...(described.summary ? { summary: described.summary } : {}),
        inputKnown: part.state.status === 'running',
        startedAt:
          part.state.status === 'running'
            ? (part.time.ran ?? part.time.created)
            : part.time.created,
      })
    }
  }
  return [...result.values()]
}

function describeTool(
  name: string,
  input: Record<string, ClaraJsonValue> | undefined
): {
  name?: string
  kind: ClaraRunningToolKind
  command?: string
  summary?: string
} {
  const command = inputString(input, 'command')
  const kind: ClaraRunningToolKind =
    SHELL_TOOLS.has(name.toLowerCase()) || command ? 'command' : 'tool'
  if (kind === 'command') {
    return { ...(name ? { name } : {}), kind, ...(command ? { command } : {}) }
  }
  const summary = firstInputSummary(input)
  return {
    ...(name ? { name } : {}),
    kind,
    ...(summary ? { summary } : {}),
  }
}

function inputString(
  input: Record<string, ClaraJsonValue> | undefined,
  key: string
): string | undefined {
  const value = input?.[key]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function firstInputSummary(input: Record<string, ClaraJsonValue> | undefined): string | undefined {
  if (!input) return undefined
  for (const key of SUMMARY_KEYS) {
    const value = inputString(input, key)
    if (value) return summarize(value)
  }
  for (const value of Object.values(input)) {
    if (typeof value === 'string' && value.trim().length > 0) return summarize(value.trim())
  }
  return undefined
}

function summarize(value: string): string {
  const line =
    value
      .split('\n')
      .find((item) => item.trim().length > 0)
      ?.trim() ?? value
  return line.length > MAX_SUMMARY_LENGTH ? `${line.slice(0, MAX_SUMMARY_LENGTH - 1)}…` : line
}

function compareRunningTools(left: ClaraRunningTool, right: ClaraRunningTool): number {
  return (
    Number(right.kind === 'command') - Number(left.kind === 'command') ||
    left.startedAt - right.startedAt ||
    left.id.localeCompare(right.id)
  )
}

function compareRunningThreads(
  left: ClaraRunningThread,
  right: ClaraRunningThread,
  harnessOrder: ReadonlyMap<string, number>
): number {
  return (
    (harnessOrder.get(left.harnessID) ?? Number.MAX_SAFE_INTEGER) -
      (harnessOrder.get(right.harnessID) ?? Number.MAX_SAFE_INTEGER) ||
    left.thread.time.created - right.thread.time.created ||
    left.thread.id.localeCompare(right.thread.id)
  )
}

function toolKey(
  harnessID: string,
  threadID: string,
  assistantMessageID: string,
  id: string
): string {
  return `${harnessID}\0${threadID}\0${assistantMessageID}\0${id}`
}

function backgroundKey(harnessID: string, threadID: string, id: string): string {
  return `${harnessID}\0${threadID}\0background\0${id}`
}

function permissionKey(harnessID: string, requestID: string): string {
  return `${harnessID}\0${requestID}`
}

function formKey(harnessID: string, formID: string): string {
  return `${harnessID}\0${formID}`
}

function threadKey(harnessID: string, threadID: string): string {
  return `${harnessID}\0${threadID}`
}

function threadIdFromKey(key: string): string {
  return key.slice(key.indexOf('\0') + 1)
}

function hubMachineInfo(): { hostname?: string } {
  try {
    const value = hostname().trim()
    return value ? { hostname: value } : {}
  } catch {
    return {}
  }
}

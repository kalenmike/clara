import {
  findPlanTodos,
  type ClaraCaseDetail,
  type ClaraCaseSummary,
  type ClaraCasesResponse,
  type ClaraPlanTodo,
  type ClaraThread,
  type ClaraThreadMessage,
  type ClaraThreadMessageAssistant,
} from '@clara/api-contract'
import { planCompletion } from '../activity/thread-plan.ts'
import type { HarnessEvent } from '../harness/events.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { ClaraDatabase } from '../store/database.ts'
import type { SettingsStore } from '../store/settings.ts'
import { collectArchiveDescendants } from '../threads/archive.ts'
import {
  assistantText,
  deleteThread,
  latestAssistantMessage,
  loadThread,
  loadThreadMessages,
  listThreadPage,
  patchThreadArchived,
  promptSynthetic,
} from './harness.ts'
import { isAutomationThread, isCaseSummaryThread } from './hygiene.ts'
import type { CaseEventSource } from './events.ts'
import {
  CaseStore,
  type CaseRecord,
  type CaseRevisionKind,
  type CaseStatus,
  type CaseThreadRecord,
} from './store.ts'
import { CaseSummarizer, SummaryTargetError } from './summarizer.ts'
import { buildTranscript, type TranscriptThread } from './transcript.ts'
import { toCaseDetail, toCaseSummary } from './views.ts'

const REQUEST_TIMEOUT_MS = 60_000
const LIFECYCLE_TIMEOUT_MS = 60_000

export type CaseScheduler = {
  now: () => number
  setTimeout: (callback: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

const systemScheduler: CaseScheduler = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => {
    const timer = setTimeout(callback, ms)
    timer.unref?.()
    return timer
  },
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export type CaseListOptions = {
  spaceID?: string
  /** `all` lists every status; the API default is active. */
  status?: CaseStatus | 'all'
  limit?: number
}

export type CaseRemoval = {
  removed: boolean
  detail?: ClaraCaseDetail
  code?: string
  error?: string
}

export type PrimaryThreadRemoval = {
  handled: boolean
  removed?: boolean
  code?: string
  error?: string
}

export type CaseServiceOptions = {
  db: ClaraDatabase
  harness: HarnessManager
  settings: SettingsStore
  events: CaseEventSource
  log: (message: string, detail?: unknown) => void
  scheduler?: CaseScheduler
  summaryTimeoutMs?: number
}

type ThreadBundle = {
  thread: ClaraThread
  messages: ClaraThreadMessage[]
  messagesUnavailable: boolean
  todos?: ClaraPlanTodo[]
}

type CaseBundle = {
  root: ThreadBundle
  descendants: ThreadBundle[]
  descendantsAvailable: boolean
}

export class CaseOperationError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'CaseOperationError'
    this.status = status
    this.code = code
    if (details !== undefined) this.details = details
  }
}

type PendingSummary = {
  kind: CaseRevisionKind
  handle: unknown
}

/**
 * Hub-owned Case tracking. The deterministic layer follows the primary
 * thread's lifecycle and plan; the LLM layer writes isolated revisions through
 * a hidden harness thread. Every consumer subscribes to one harness event hub.
 */
export class CaseService {
  private readonly harness: HarnessManager
  private readonly settings: SettingsStore
  private readonly events: CaseEventSource
  private readonly log: (message: string, detail?: unknown) => void
  private readonly scheduler: CaseScheduler
  private readonly store: CaseStore
  private readonly summarizer: CaseSummarizer
  private readonly summaryTimeoutMs: number
  private readonly tasks = new Set<Promise<unknown>>()
  private readonly refreshes = new Map<string, Promise<void>>()
  private readonly summaryRunning = new Set<string>()
  private readonly pendingSummaries = new Map<string, PendingSummary>()
  private readonly summaryKinds = new Map<string, CaseRevisionKind>()
  private readonly lastSummaryAt = new Map<string, number>()
  private readonly lastSummaryHash = new Map<string, string>()
  private readonly assistantBaseline = new Map<string, number>()
  private readonly waiters = new Map<string, Set<() => void>>()
  private readonly suppressed = new Map<string, unknown>()
  private readonly partialClose = new Set<string>()
  private readonly lifecycleBusy = new Set<string>()
  private unsubscribe?: () => void
  private running = false
  private warningValue?: string

  constructor(options: CaseServiceOptions) {
    this.harness = options.harness
    this.settings = options.settings
    this.events = options.events
    this.log = options.log
    this.scheduler = options.scheduler ?? systemScheduler
    this.summaryTimeoutMs = options.summaryTimeoutMs ?? 180_000
    this.store = new CaseStore(options.db)
    this.summarizer = new CaseSummarizer({
      harness: options.harness,
      settings: options.settings,
      log: options.log,
      timeoutMs: this.summaryTimeoutMs,
      waitForOutput: (harnessID, threadID, previousID, signal) =>
        this.waitForOutput(harnessID, threadID, previousID, signal),
    })
  }

  /** The last summarizer target or response failure, for the panel warning. */
  get warning(): string | undefined {
    return this.warningValue
  }

  get active(): boolean {
    return this.running
  }

  start(): void {
    if (this.running) {
      this.sync()
      return
    }
    this.running = true
    this.unsubscribe = this.events.subscribe((frame) => this.handleHarnessEvent(frame))
    this.track(this.cleanupOrphans())
    this.sync()
  }

  stop(): void {
    if (!this.running) return
    this.running = false
    this.unsubscribe?.()
    this.unsubscribe = undefined
    for (const pending of this.pendingSummaries.values()) {
      this.scheduler.clearTimeout(pending.handle)
    }
    this.pendingSummaries.clear()
    for (const handle of this.suppressed.values())
      clearTimeout(handle as ReturnType<typeof setTimeout>)
    this.suppressed.clear()
    this.waiters.clear()
    this.summaryKinds.clear()
  }

  /** Reconcile every open Case with the harnesses that are online now. */
  sync(): void {
    if (!this.running) return
    const online = new Set(
      this.harness
        .list()
        .filter((connection) => connection.online)
        .map((connection) => connection.harnessId)
    )
    for (const record of this.store.list()) {
      if (record.status === 'closed') continue
      if (!online.has(record.harnessID)) continue
      this.track(this.refreshCase(record))
    }
  }

  /** Wait for every asynchronous update started by an event or timer. */
  async flush(): Promise<void> {
    for (let pass = 0; pass < 25; pass += 1) {
      if (this.tasks.size === 0) return
      await Promise.allSettled([...this.tasks])
    }
  }

  list(options: CaseListOptions = {}): ClaraCaseSummary[] {
    const status = options.status ?? 'active'
    return this.store
      .list({
        ...(options.spaceID ? { spaceID: options.spaceID } : {}),
        ...(status === 'all' ? {} : { status }),
        ...(options.limit === undefined ? {} : { limit: options.limit }),
      })
      .map(toCaseSummary)
  }

  listResponse(options: CaseListOptions = {}): ClaraCasesResponse {
    return { data: this.list(options) }
  }

  get(caseID: string): ClaraCaseDetail | undefined {
    return this.detail(caseID)
  }

  updateNotes(caseID: string, notes: string): ClaraCaseDetail | undefined {
    const record = this.store.updateNotes(caseID, notes)
    return record ? this.detail(caseID) : undefined
  }

  async refreshPlans(caseID: string, threadID?: string): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    if (threadID) {
      const link = this.store.getThread(caseID, record.harnessID, threadID)
      if (!link) {
        throw new CaseOperationError(
          404,
          'thread_not_linked',
          'That thread is not linked to the Case.'
        )
      }
      await this.refreshLinkedThread(record, link)
    } else {
      await this.refreshCase(record)
    }
    return this.detail(caseID)
  }

  async requestPlanUpdate(
    caseID: string,
    threadID: string,
    instruction?: string
  ): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    const link = this.store.getThread(caseID, record.harnessID, threadID)
    if (!link) {
      throw new CaseOperationError(
        404,
        'thread_not_linked',
        'That thread is not linked to the Case.'
      )
    }
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    const text = [
      instruction?.trim() ||
        'Review the work so far and update your plan. Use the todowrite tool so Clara can read it. Do not ask questions.',
      '',
      'Keep the plan short and mark finished items completed.',
    ].join('\n')
    await promptSynthetic(
      this.harness,
      link.harnessID,
      link.threadID,
      text,
      signal,
      'Clara case plan'
    )
    await this.refreshPlans(caseID, threadID)
    return this.detail(caseID)
  }

  async close(caseID: string): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    if (this.lifecycleBusy.has(caseID)) return this.detail(caseID)
    this.lifecycleBusy.add(caseID)
    const signal = AbortSignal.timeout(LIFECYCLE_TIMEOUT_MS)
    const threads = this.store.listThreads(caseID)
    this.suppressThreads(threads)
    const startedAt = this.scheduler.now()
    this.store.upsertStep({ caseID, step: 'close', status: 'running', startedAt })
    let failures = 0
    let succeeded = false
    let firstError: string | undefined

    try {
      for (const thread of threads) {
        const step = `close:${thread.harnessID}:${thread.threadID}`
        this.store.upsertStep({ caseID, step, status: 'running', startedAt: this.scheduler.now() })
        try {
          if (!thread.archived) {
            await patchThreadArchived(this.harness, thread.harnessID, thread.threadID, true, signal)
          }
          this.harness.metadata.setArchived(thread.harnessID, thread.threadID, true)
          this.store.setThreadArchived(caseID, thread.harnessID, thread.threadID, true)
          this.store.upsertStep({
            caseID,
            step,
            status: 'succeeded',
            finishedAt: this.scheduler.now(),
          })
        } catch (cause) {
          failures += 1
          firstError ??= errorMessage(cause)
          this.store.upsertStep({
            caseID,
            step,
            status: 'failed',
            error: errorMessage(cause),
            finishedAt: this.scheduler.now(),
          })
        }
      }

      if (failures === 0) {
        this.store.updateLifecycle(caseID, { status: 'closed', stage: 'closed' })
        this.store.upsertStep({
          caseID,
          step: 'close',
          status: 'succeeded',
          finishedAt: this.scheduler.now(),
        })
        this.partialClose.delete(caseID)
        succeeded = true
      } else {
        const message = `${failures} of ${threads.length} linked threads could not be archived${
          firstError ? `: ${firstError}` : ''
        }`
        this.store.upsertStep({
          caseID,
          step: 'close',
          status: 'failed',
          error: message,
          finishedAt: this.scheduler.now(),
        })
        this.partialClose.add(caseID)
      }
    } finally {
      this.lifecycleBusy.delete(caseID)
    }

    if (succeeded) this.requestSummary(caseID, 'outcome')
    return this.detail(caseID)
  }

  async reopen(caseID: string): Promise<ClaraCaseDetail | undefined> {
    const record = this.store.get(caseID)
    if (!record) return undefined
    if (this.lifecycleBusy.has(caseID)) return this.detail(caseID)
    this.lifecycleBusy.add(caseID)
    const signal = AbortSignal.timeout(LIFECYCLE_TIMEOUT_MS)
    const threads = this.store.listThreads(caseID)
    this.suppressThreads(threads)
    const startedAt = this.scheduler.now()
    this.store.upsertStep({ caseID, step: 'reopen', status: 'running', startedAt })
    let failures = 0
    let succeeded = false
    let firstError: string | undefined

    try {
      for (const thread of threads) {
        const step = `reopen:${thread.harnessID}:${thread.threadID}`
        this.store.upsertStep({ caseID, step, status: 'running', startedAt: this.scheduler.now() })
        try {
          if (thread.archived) {
            await patchThreadArchived(
              this.harness,
              thread.harnessID,
              thread.threadID,
              false,
              signal
            )
          }
          this.harness.metadata.setArchived(thread.harnessID, thread.threadID, false)
          this.store.setThreadArchived(caseID, thread.harnessID, thread.threadID, false)
          this.store.upsertStep({
            caseID,
            step,
            status: 'succeeded',
            finishedAt: this.scheduler.now(),
          })
        } catch (cause) {
          failures += 1
          firstError ??= errorMessage(cause)
          this.store.upsertStep({
            caseID,
            step,
            status: 'failed',
            error: errorMessage(cause),
            finishedAt: this.scheduler.now(),
          })
        }
      }

      if (failures === 0) {
        this.store.updateLifecycle(caseID, { status: 'active', stage: 'tracking' })
        this.store.upsertStep({
          caseID,
          step: 'reopen',
          status: 'succeeded',
          finishedAt: this.scheduler.now(),
        })
        this.partialClose.delete(caseID)
        succeeded = true
      } else {
        const message = `${failures} of ${threads.length} linked threads could not be reopened${
          firstError ? `: ${firstError}` : ''
        }`
        this.store.upsertStep({
          caseID,
          step: 'reopen',
          status: 'failed',
          error: message,
          finishedAt: this.scheduler.now(),
        })
      }
    } finally {
      this.lifecycleBusy.delete(caseID)
    }

    if (succeeded) this.requestSummary(caseID, 'current')
    return this.detail(caseID)
  }

  async retryStep(caseID: string, step: string): Promise<ClaraCaseDetail | undefined> {
    if (!this.store.get(caseID)) return undefined
    if (step === 'close' || step.startsWith('close:')) return this.close(caseID)
    if (step === 'reopen' || step.startsWith('reopen:')) return this.reopen(caseID)
    if (step === 'delete' || step.startsWith('delete:')) {
      const result = await this.remove(caseID)
      return result.detail
    }
    if (step === 'summary' || step.startsWith('summary:')) {
      const kind = step.slice('summary'.length + (step.includes(':') ? 1 : 0))
      const revisionKind: CaseRevisionKind =
        kind === 'intent' || kind === 'outcome' ? kind : 'current'
      this.requestSummary(caseID, revisionKind, { immediate: true })
      await this.flush()
      return this.detail(caseID)
    }
    throw new CaseOperationError(400, 'invalid_step', `Unknown Case step "${step}".`)
  }

  /** Delete every linked thread, then the Case itself. Partial results stay retryable. */
  async remove(caseID: string): Promise<CaseRemoval> {
    const record = this.store.get(caseID)
    if (!record)
      return { removed: false, code: 'case_not_found', error: 'That Case no longer exists.' }
    if (this.lifecycleBusy.has(caseID)) {
      const detail = this.detail(caseID)
      return detail
        ? { removed: false, code: 'case_busy', error: 'The Case action is still running.', detail }
        : { removed: true }
    }
    this.lifecycleBusy.add(caseID)
    const signal = AbortSignal.timeout(LIFECYCLE_TIMEOUT_MS)
    const threads = this.store.listThreads(caseID)
    this.suppressThreads(threads)
    this.store.upsertStep({
      caseID,
      step: 'delete',
      status: 'running',
      startedAt: this.scheduler.now(),
    })
    let failures = 0
    let firstError: string | undefined

    try {
      for (const thread of threads) {
        const step = `delete:${thread.harnessID}:${thread.threadID}`
        this.store.upsertStep({ caseID, step, status: 'running', startedAt: this.scheduler.now() })
        try {
          await deleteThread(this.harness, thread.harnessID, thread.threadID, signal)
          this.store.removeThread(caseID, thread.harnessID, thread.threadID)
          this.store.upsertStep({
            caseID,
            step,
            status: 'succeeded',
            finishedAt: this.scheduler.now(),
          })
        } catch (cause) {
          failures += 1
          firstError ??= errorMessage(cause)
          this.store.upsertStep({
            caseID,
            step,
            status: 'failed',
            error: errorMessage(cause),
            finishedAt: this.scheduler.now(),
          })
        }
      }

      if (failures === 0) {
        this.store.remove(caseID)
        return { removed: true }
      }

      const message = `${failures} of ${threads.length} linked threads could not be deleted${
        firstError ? `: ${firstError}` : ''
      }`
      this.store.upsertStep({
        caseID,
        step: 'delete',
        status: 'failed',
        error: message,
        finishedAt: this.scheduler.now(),
      })
      const detail = this.detail(caseID)
      return {
        removed: false,
        code: 'case_partial_failure',
        error: message,
        ...(detail ? { detail } : {}),
      }
    } finally {
      this.lifecycleBusy.delete(caseID)
    }
  }

  /**
   * The thread route calls this before deleting a primary thread. A Case owns
   * its tree, so the Case service performs the whole delete once.
   */
  async deleteForPrimaryThread(harnessID: string, threadID: string): Promise<PrimaryThreadRemoval> {
    const record = this.store.getByThread(harnessID, threadID)
    if (!record) return { handled: false }
    const result = await this.remove(record.id)
    return {
      handled: true,
      removed: result.removed,
      ...(result.code ? { code: result.code } : {}),
      ...(result.error ? { error: result.error } : {}),
    }
  }

  /** The archive route calls this after the harness write succeeded. */
  async notifyThreadArchived(
    harnessID: string,
    threadID: string,
    archived: boolean
  ): Promise<void> {
    if (this.isSuppressed(harnessID, threadID)) return
    this.applyArchive(harnessID, threadID, archived)
  }

  handleHarnessEvent(frame: HarnessEvent): void {
    const { harnessID, event } = frame
    if (
      event.type === 'thread.idle' ||
      event.type === 'thread.execution.succeeded' ||
      event.type === 'thread.execution.failed' ||
      event.type === 'thread.execution.interrupted'
    ) {
      this.wakeWaiters(threadKey(harnessID, event.data.threadID))
    }

    switch (event.type) {
      case 'thread.created':
        this.track(this.onThreadCreated(harnessID, event.data))
        return
      case 'thread.renamed':
        this.track(this.onThreadRenamed(harnessID, event.data.threadID, event.data.title))
        return
      case 'thread.mode.selected':
        this.track(this.onModeSelected(harnessID, event.data.threadID, event.data.mode.kind))
        return
      case 'thread.archived':
      case 'thread.unarchived': {
        if (this.isSuppressed(harnessID, event.data.threadID)) {
          this.updateLinkArchived(harnessID, event.data.threadID, event.type === 'thread.archived')
          return
        }
        this.applyArchive(harnessID, event.data.threadID, event.type === 'thread.archived')
        return
      }
      case 'thread.deleted':
        this.track(this.onThreadDeleted(harnessID, event.data.threadID))
        return
      case 'thread.idle':
      case 'thread.execution.succeeded':
      case 'thread.execution.failed':
      case 'thread.execution.interrupted':
        this.track(this.onThreadSettled(harnessID, event.data.threadID))
        return
    }
  }

  private detail(caseID: string): ClaraCaseDetail | undefined {
    const record = this.store.get(caseID)
    if (!record) return undefined
    return toCaseDetail({
      case: record,
      threads: this.store.listThreads(caseID),
      revisions: this.store.listRevisions(caseID),
      steps: this.store.listSteps(caseID),
    })
  }

  private track<T>(task: Promise<T>): Promise<T> {
    const tracked = task.catch(() => undefined).finally(() => this.tasks.delete(tracked))
    this.tasks.add(tracked)
    return task
  }

  private refreshCase(record: CaseRecord): Promise<void> {
    const existing = this.refreshes.get(record.id)
    if (existing) return existing
    const task = this.doRefresh(record.id).finally(() => {
      this.refreshes.delete(record.id)
    })
    this.refreshes.set(record.id, task)
    this.track(task)
    return task
  }

  private async doRefresh(caseID: string): Promise<void> {
    const record = this.store.get(caseID)
    if (!record) return
    const connection = this.harness.connection(record.harnessID)
    if (!connection?.online) return
    let bundle: CaseBundle
    try {
      bundle = await this.loadCaseBundle(record, AbortSignal.timeout(REQUEST_TIMEOUT_MS))
    } catch (cause) {
      this.log(`could not refresh Case ${caseID}`, cause)
      return
    }
    await this.applyBundle(record, bundle)
  }

  private async loadCaseBundle(record: CaseRecord, signal: AbortSignal): Promise<CaseBundle> {
    const primary = await loadThread(this.harness, record.harnessID, record.threadID, signal)
    let childThreads: ClaraThread[] = []
    let descendantsAvailable = true
    try {
      childThreads = await collectArchiveDescendants(
        { harness: this.harness, log: this.log },
        record.harnessID,
        record.threadID,
        signal
      )
    } catch (cause) {
      descendantsAvailable = false
      this.log(`could not read subthreads for Case ${record.id}`, cause)
    }

    const threads = [primary, ...childThreads]
    const bundles = await mapLimit(threads, 3, (thread) =>
      this.loadThreadBundle(record, thread, signal)
    )
    return {
      root: bundles[0] as ThreadBundle,
      descendants: bundles.slice(1),
      descendantsAvailable,
    }
  }

  private async loadThreadBundle(
    record: CaseRecord,
    thread: ClaraThread,
    signal: AbortSignal
  ): Promise<ThreadBundle> {
    try {
      const messages = await loadThreadMessages(this.harness, record.harnessID, thread.id, signal)
      const forkedAt = thread.fork ? thread.time.created : undefined
      const todos = findPlanTodos(messages, forkedAt === undefined ? {} : { forkedAt })
      return { thread, messages, messagesUnavailable: false, ...(todos ? { todos } : {}) }
    } catch (cause) {
      this.log(`could not read messages for thread ${thread.id}`, cause)
      return { thread, messages: [], messagesUnavailable: true }
    }
  }

  private async applyBundle(record: CaseRecord, bundle: CaseBundle): Promise<void> {
    const root = this.harness.overlayThread(record.harnessID, bundle.root.thread, {
      ...(record.spaceID ? { spaceID: record.spaceID } : {}),
      ...(record.projectID ? { projectID: record.projectID } : {}),
    })
    const request =
      record.request.trim() || firstUserRequest(bundle.root.messages) || record.request
    const title = root.title ?? record.title
    const spaceID = root.spaceID ?? record.spaceID
    const projectID = root.projectID ?? record.projectID
    this.store.updateIdentity(record.id, {
      ...(title === undefined ? {} : { title }),
      ...(spaceID === undefined ? {} : { spaceID }),
      ...(projectID === undefined ? {} : { projectID }),
      request,
    })

    const rootTodos = bundle.root.messagesUnavailable ? undefined : bundle.root.todos
    const existingRoot = this.store.getThread(record.id, record.harnessID, record.threadID)
    const rootCompletion = bundle.root.messagesUnavailable
      ? (existingRoot?.completion ?? planCompletion(undefined))
      : planCompletion(rootTodos)
    this.store.ensureThread({
      caseID: record.id,
      harnessID: record.harnessID,
      threadID: record.threadID,
      role: 'root',
      title,
      agent: root.agent,
      status: threadStatus(root),
      completion: rootCompletion,
      ...(bundle.root.messagesUnavailable
        ? {}
        : { todos: rootTodos ?? null, todosUnavailable: false }),
      archived: root.time.archived != null,
      updatedAt: root.time.updated,
    })

    const linked = new Set<string>()
    for (const child of bundle.descendants) {
      const thread = this.harness.overlayThread(record.harnessID, child.thread, {
        ...(record.spaceID ? { spaceID: record.spaceID } : {}),
        ...(record.projectID ? { projectID: record.projectID } : {}),
      })
      linked.add(thread.id)
      const unavailable = child.messagesUnavailable
      const completion = unavailable ? undefined : planCompletion(child.todos)
      this.store.ensureThread({
        caseID: record.id,
        harnessID: record.harnessID,
        threadID: thread.id,
        role: 'subthread',
        title: thread.title,
        agent: thread.agent,
        status: threadStatus(thread),
        ...(completion === undefined ? {} : { completion }),
        ...(unavailable
          ? { todosUnavailable: true }
          : { todos: child.todos ?? null, todosUnavailable: false }),
        archived: thread.time.archived != null,
        updatedAt: thread.time.updated,
      })
    }

    if (bundle.descendantsAvailable) {
      for (const link of this.store.listThreads(record.id)) {
        if (link.role !== 'subthread' || linked.has(link.threadID)) continue
        this.store.removeThread(record.id, link.harnessID, link.threadID)
      }
    }

    if (!bundle.root.messagesUnavailable) {
      const previousCompleted =
        record.completion.total > 0 ? record.completion.completed : undefined
      this.store.setPlan(record.id, rootTodos ?? null, rootCompletion, this.scheduler.now())
      await this.maybePromote(record.id, bundle.root)
      this.maybeScheduleSummary(record.id, previousCompleted, rootCompletion, bundle.root)
    }

    this.store.refreshThreadCount(record.id)
  }

  private async maybePromote(caseID: string, root: ThreadBundle): Promise<void> {
    const record = this.store.get(caseID)
    if (!record || record.status !== 'draft' || root.messagesUnavailable) return
    const users = countHumanUserMessages(root.messages)
    const threshold = this.settings.getCases().userTurnThreshold
    if (users < threshold) return
    this.store.updateLifecycle(caseID, { status: 'active', stage: 'tracking' })
    this.store.upsertStep({
      caseID,
      step: 'activate',
      status: 'succeeded',
      finishedAt: this.scheduler.now(),
    })
    this.assistantBaseline.delete(caseID)
    this.requestSummary(caseID, 'intent')
  }

  private maybeScheduleSummary(
    caseID: string,
    previousCompleted: number | undefined,
    completion: { completed: number; total: number },
    root: ThreadBundle
  ): void {
    if (!this.settings.getCases().enabled) return
    const record = this.store.get(caseID)
    if (!record || record.status !== 'active') return
    const assistantCount = root.messages.filter((message) => message.type === 'assistant').length
    const baseline = this.assistantBaseline.get(caseID)
    if (baseline === undefined) {
      this.assistantBaseline.set(caseID, assistantCount)
    } else if (
      assistantCount - baseline >=
      Math.max(1, this.settings.getCases().assistantMessageInterval)
    ) {
      this.assistantBaseline.set(caseID, assistantCount)
      this.requestSummary(caseID, 'current')
    }

    if (previousCompleted !== undefined && completion.completed > previousCompleted) {
      this.requestSummary(caseID, 'current')
    }
  }

  private async onThreadCreated(
    harnessID: string,
    data: Extract<HarnessEvent['event'], { type: 'thread.created' }>['data']
  ): Promise<void> {
    if (isAutomationThread(data)) return
    const settings = this.settings.getCases()

    if (data.parentID) {
      const link = this.store.findThreadLink(harnessID, data.parentID)
      if (!link) return
      this.store.ensureThread({
        caseID: link.caseID,
        harnessID,
        threadID: data.threadID,
        role: 'subthread',
        title: data.title,
        agent: data.agent,
        updatedAt: this.scheduler.now(),
      })
      this.store.refreshThreadCount(link.caseID)
      return
    }

    if (!settings.enabled) return
    const spaceID =
      data.spaceID ??
      this.harness.spaces.spaceForHarnessProject(harnessID, data.harnessProjectID, data.spaceID)?.id
    const projectID =
      data.projectID ??
      (spaceID
        ? this.harness.spaces.projectForHarnessProject(harnessID, data.harnessProjectID, spaceID)
            ?.id
        : this.harness.spaces.projectForHarnessProject(harnessID, data.harnessProjectID)?.id)

    const { case: record } = this.store.ensureForThread({
      harnessID,
      threadID: data.threadID,
      title: data.title,
      spaceID,
      projectID,
    })
    this.store.updateIdentity(record.id, {
      ...(data.title === undefined ? {} : { title: data.title }),
      ...(spaceID === undefined ? {} : { spaceID }),
      ...(projectID === undefined ? {} : { projectID }),
    })
    this.store.ensureThread({
      caseID: record.id,
      harnessID,
      threadID: data.threadID,
      role: 'root',
      title: data.title,
      agent: data.agent,
      updatedAt: this.scheduler.now(),
    })
    this.store.refreshThreadCount(record.id)
  }

  private async onThreadRenamed(harnessID: string, threadID: string, title: string): Promise<void> {
    const record = this.store.getByThread(harnessID, threadID)
    if (record) {
      this.store.updateIdentity(record.id, { title })
      this.store.setThreadTitle(record.id, harnessID, threadID, title)
      return
    }
    const link = this.store.findThreadLink(harnessID, threadID)
    if (!link) return
    this.store.setThreadTitle(link.caseID, harnessID, threadID, title)
    this.store.touch(link.caseID)
  }

  private async onModeSelected(harnessID: string, threadID: string, kind: string): Promise<void> {
    if (kind !== 'act') return
    const record = this.store.getByThread(harnessID, threadID)
    if (!record || record.status !== 'draft') return
    this.store.updateLifecycle(record.id, { status: 'active', stage: 'tracking' })
    this.store.upsertStep({
      caseID: record.id,
      step: 'activate',
      status: 'succeeded',
      finishedAt: this.scheduler.now(),
    })
    this.assistantBaseline.delete(record.id)
    this.requestSummary(record.id, 'intent')
  }

  private applyArchive(harnessID: string, threadID: string, archived: boolean): void {
    const record = this.store.getByThread(harnessID, threadID)
    if (record) {
      this.store.setThreadArchived(record.id, harnessID, threadID, archived)
      if (archived) {
        if (this.partialClose.has(record.id)) return
        this.store.updateLifecycle(record.id, { status: 'closed', stage: 'closed' })
        this.requestSummary(record.id, 'outcome')
      } else {
        this.partialClose.delete(record.id)
        this.store.updateLifecycle(record.id, { status: 'active', stage: 'tracking' })
        this.requestSummary(record.id, 'current')
      }
      return
    }

    const link = this.store.findThreadLink(harnessID, threadID)
    if (!link) return
    this.store.setThreadArchived(link.caseID, harnessID, threadID, archived)
    this.store.touch(link.caseID)
  }

  private updateLinkArchived(harnessID: string, threadID: string, archived: boolean): void {
    const primary = this.store.getByThread(harnessID, threadID)
    if (primary) {
      this.store.setThreadArchived(primary.id, harnessID, threadID, archived)
      return
    }
    const link = this.store.findThreadLink(harnessID, threadID)
    if (link) {
      this.store.setThreadArchived(link.caseID, harnessID, threadID, archived)
      this.store.touch(link.caseID)
    }
  }

  private async onThreadDeleted(harnessID: string, threadID: string): Promise<void> {
    if (this.isSuppressed(harnessID, threadID)) return
    const record = this.store.getByThread(harnessID, threadID)
    if (record) {
      await this.remove(record.id)
      return
    }
    const link = this.store.findThreadLink(harnessID, threadID)
    if (!link) return
    this.store.removeThread(link.caseID, harnessID, threadID)
    this.store.refreshThreadCount(link.caseID)
  }

  private async onThreadSettled(harnessID: string, threadID: string): Promise<void> {
    const record = this.store.getByThread(harnessID, threadID)
    if (record) {
      await this.refreshCase(record)
      return
    }
    const link = this.store.findThreadLink(harnessID, threadID)
    if (!link) return
    const recordForLink = this.store.get(link.caseID)
    if (!recordForLink) return
    await this.refreshLinkedThread(recordForLink, link)
  }

  private async refreshLinkedThread(record: CaseRecord, link: CaseThreadRecord): Promise<void> {
    const connection = this.harness.connection(record.harnessID)
    if (!connection?.online) return
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    let thread: ClaraThread
    try {
      thread = await loadThread(this.harness, link.harnessID, link.threadID, signal)
    } catch (cause) {
      this.log(`could not read thread ${link.threadID}`, cause)
      return
    }
    const overlaid = this.harness.overlayThread(link.harnessID, thread, {
      ...(record.spaceID ? { spaceID: record.spaceID } : {}),
      ...(record.projectID ? { projectID: record.projectID } : {}),
    })
    let todos: ClaraPlanTodo[] | undefined
    let messagesUnavailable = false
    try {
      const messages = await loadThreadMessages(this.harness, link.harnessID, link.threadID, signal)
      todos = findPlanTodos(messages)
    } catch (cause) {
      messagesUnavailable = true
      this.log(`could not read messages for thread ${link.threadID}`, cause)
    }
    const completion = messagesUnavailable ? undefined : planCompletion(todos)
    this.store.ensureThread({
      caseID: record.id,
      harnessID: link.harnessID,
      threadID: link.threadID,
      role: link.role,
      title: overlaid.title,
      agent: overlaid.agent,
      status: threadStatus(overlaid),
      ...(completion === undefined ? {} : { completion }),
      ...(messagesUnavailable
        ? { todosUnavailable: true }
        : { todos: todos ?? null, todosUnavailable: false }),
      archived: overlaid.time.archived != null,
      updatedAt: overlaid.time.updated,
    })
    if (link.role === 'root' && !messagesUnavailable) {
      this.store.setPlan(record.id, todos ?? null, planCompletion(todos), this.scheduler.now())
    }
    this.store.touch(record.id)
  }

  private requestSummary(
    caseID: string,
    kind: CaseRevisionKind,
    options: { immediate?: boolean } = {}
  ): void {
    if (!this.running || !this.settings.getCases().enabled) return
    const previousTimer = this.pendingSummaries.get(caseID)
    const merged = mergeKind(previousTimer?.kind ?? this.summaryKinds.get(caseID), kind)
    this.summaryKinds.set(caseID, merged)
    if (previousTimer) return

    const now = this.scheduler.now()
    const last = this.lastSummaryAt.get(caseID)
    const interval = this.settings.getCases().minSummaryIntervalMs
    const earliest =
      options.immediate || kind === 'outcome' || last === undefined ? 0 : last + interval
    const delay = Math.max(0, earliest - now)
    if (delay === 0) {
      this.summaryKinds.delete(caseID)
      this.startSummary(caseID, merged)
      return
    }

    const handle = this.scheduler.setTimeout(() => {
      this.pendingSummaries.delete(caseID)
      const next = this.summaryKinds.get(caseID) ?? merged
      this.summaryKinds.delete(caseID)
      this.startSummary(caseID, next)
    }, delay)
    this.pendingSummaries.set(caseID, { kind: merged, handle })
  }

  private startSummary(caseID: string, kind: CaseRevisionKind): void {
    if (this.lifecycleBusy.has(caseID)) return
    if (this.isSummaryRunning(caseID)) {
      this.summaryKinds.set(caseID, mergeKind(this.summaryKinds.get(caseID), kind))
      return
    }
    const job = this.runSummary(caseID, kind).finally(() => {
      const queued = this.summaryKinds.get(caseID)
      if (queued) {
        this.summaryKinds.delete(caseID)
        this.requestSummary(caseID, queued)
      }
    })
    this.track(job)
  }

  private isSummaryRunning(caseID: string): boolean {
    return this.summaryRunning.has(caseID)
  }

  private async runSummary(caseID: string, kind: CaseRevisionKind): Promise<void> {
    if (!this.settings.getCases().enabled) return
    const record = this.store.get(caseID)
    if (!record) return
    if (kind !== 'outcome' && record.status !== 'active') return
    if (this.summaryRunning.has(caseID)) return
    this.summaryRunning.add(caseID)
    const step = `summary:${kind}`
    this.store.upsertStep({
      caseID,
      step,
      status: 'running',
      startedAt: this.scheduler.now(),
    })

    const signal = AbortSignal.timeout(this.summaryTimeoutMs)
    try {
      const bundle = await this.loadCaseBundle(record, signal)
      if (bundle.root.messagesUnavailable) {
        throw new Error('The primary thread transcript is unavailable.')
      }
      const intent =
        record.intentSummary ??
        this.store
          .listRevisions(caseID)
          .filter((revision) => revision.kind === 'intent' && revision.state === 'applied')
          .at(-1)?.summary
      const transcript = buildTranscript({
        kind,
        record,
        request: record.request || firstUserRequest(bundle.root.messages) || '',
        intent,
        threads: toTranscriptThreads(bundle),
      })
      if (transcript.truncated) {
        this.log(`case summary transcript truncated (${caseID}, ${kind})`)
      }

      if (transcript.hash === this.lastSummaryHash.get(caseID)) {
        this.store.upsertStep({
          caseID,
          step,
          status: 'succeeded',
          finishedAt: this.scheduler.now(),
        })
        this.assistantBaseline.set(
          caseID,
          bundle.root.messages.filter((message) => message.type === 'assistant').length
        )
        return
      }

      const result = await this.summarizer.run(
        {
          record,
          kind,
          transcript,
          primary: this.harness.overlayThread(record.harnessID, bundle.root.thread, {
            ...(record.spaceID ? { spaceID: record.spaceID } : {}),
            ...(record.projectID ? { projectID: record.projectID } : {}),
          }),
          ...(intent ? { intent } : {}),
        },
        signal
      )

      if (!result.ok) {
        if (result.raw !== undefined) {
          this.store.addRevision({
            caseID,
            kind,
            schemaVersion: 1,
            summary: result.raw,
            state: 'invalid',
            error: result.error,
            ...(result.model ? { model: result.model } : {}),
            ...(result.provider ? { provider: result.provider } : {}),
          })
        }
        this.store.updateSummary(caseID, { summaryError: result.error })
        this.warningValue = result.error
        this.store.upsertStep({
          caseID,
          step,
          status: 'failed',
          error: result.error,
          finishedAt: this.scheduler.now(),
        })
        return
      }

      this.store.addRevision(result.revision)
      this.applySummary(caseID, kind, result.revision)
      this.lastSummaryHash.set(caseID, transcript.hash)
      this.warningValue = undefined
      this.store.upsertStep({
        caseID,
        step,
        status: 'succeeded',
        finishedAt: this.scheduler.now(),
      })
      this.assistantBaseline.set(
        caseID,
        bundle.root.messages.filter((message) => message.type === 'assistant').length
      )
    } catch (cause) {
      const message = cause instanceof SummaryTargetError ? cause.message : errorMessage(cause)
      this.warningValue = message
      this.store.updateSummary(caseID, { summaryError: message })
      this.store.upsertStep({
        caseID,
        step,
        status: 'failed',
        error: message,
        finishedAt: this.scheduler.now(),
      })
      this.log(`case summary failed (${caseID})`, cause)
    } finally {
      this.lastSummaryAt.set(caseID, this.scheduler.now())
      this.summaryRunning.delete(caseID)
    }
  }

  private applySummary(
    caseID: string,
    kind: CaseRevisionKind,
    revision: { summary: string }
  ): void {
    if (kind === 'intent') {
      this.store.updateSummary(caseID, {
        summary: revision.summary,
        summaryError: null,
        intentSummary: revision.summary,
      })
      return
    }
    if (kind === 'outcome') {
      this.store.updateSummary(caseID, {
        summaryError: null,
        outcomeSummary: revision.summary,
      })
      return
    }
    this.store.updateSummary(caseID, {
      summary: revision.summary,
      summaryError: null,
    })
  }

  private async waitForOutput(
    harnessID: string,
    threadID: string,
    previousID: string | undefined,
    signal: AbortSignal
  ): Promise<ClaraThreadMessageAssistant | undefined> {
    const deadline = this.scheduler.now() + this.summaryTimeoutMs
    while (!signal.aborted) {
      const latest = await latestAssistantMessage(this.harness, harnessID, threadID, signal)
      if (latest && latest.id !== previousID && assistantText(latest).trim()) return latest
      const remaining = deadline - this.scheduler.now()
      if (remaining <= 0) return undefined
      await this.waitForActivity(threadKey(harnessID, threadID), Math.min(1_000, remaining), signal)
    }
    return undefined
  }

  private waitForActivity(key: string, ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        this.scheduler.clearTimeout(handle)
        const set = this.waiters.get(key)
        set?.delete(finish)
        if (set && set.size === 0) this.waiters.delete(key)
        signal.removeEventListener('abort', finish)
        resolve()
      }
      const handle = this.scheduler.setTimeout(finish, ms)
      const set = this.waiters.get(key) ?? new Set<() => void>()
      set.add(finish)
      this.waiters.set(key, set)
      signal.addEventListener('abort', finish, { once: true })
    })
  }

  private wakeWaiters(key: string): void {
    const set = this.waiters.get(key)
    if (!set) return
    for (const wake of [...set]) wake()
  }

  private suppressThreads(threads: readonly CaseThreadRecord[]): void {
    for (const thread of threads) {
      const key = threadKey(thread.harnessID, thread.threadID)
      const previous = this.suppressed.get(key)
      if (previous) clearTimeout(previous as ReturnType<typeof setTimeout>)
      const handle = setTimeout(() => this.suppressed.delete(key), 2_000)
      handle.unref?.()
      this.suppressed.set(key, handle)
    }
  }

  private isSuppressed(harnessID: string, threadID: string): boolean {
    return this.suppressed.has(threadKey(harnessID, threadID))
  }

  private async cleanupOrphans(): Promise<void> {
    if (!this.settings.getCases().enabled) return
    for (const connection of this.harness.list()) {
      if (!connection.online) continue
      try {
        const page = await listThreadPage(
          this.harness,
          connection.harnessId,
          AbortSignal.timeout(15_000),
          { limit: 100 }
        )
        for (const thread of page.data) {
          if (!isCaseSummaryThread(thread)) continue
          try {
            await deleteThread(
              this.harness,
              connection.harnessId,
              thread.id,
              AbortSignal.timeout(10_000)
            )
          } catch (cause) {
            this.log('could not clean up an orphan case summary thread', cause)
          }
        }
      } catch (cause) {
        this.log(`could not scan ${connection.harnessId} for orphan case threads`, cause)
      }
    }
  }
}

function threadStatus(thread: ClaraThread): string | undefined {
  return thread.outcome ?? thread.mode?.label ?? thread.agent
}

function firstUserRequest(messages: readonly ClaraThreadMessage[]): string | undefined {
  const message = messages.find((item) => item.type === 'user')
  if (!message || message.type !== 'user') return undefined
  const text = message.text.trim()
  if (!text) return undefined
  return text.length > 2_000 ? `${text.slice(0, 2_000)}…` : text
}

function countHumanUserMessages(messages: readonly ClaraThreadMessage[]): number {
  let count = 0
  for (const message of messages) {
    if (message.type === 'user') count += 1
  }
  return count
}

function toTranscriptThreads(bundle: CaseBundle): TranscriptThread[] {
  return [bundle.root, ...bundle.descendants].map((item) => ({
    thread: item.thread,
    messages: item.messages,
    ...(item.todos ? { todos: item.todos } : {}),
  }))
}

function mergeKind(
  existing: CaseRevisionKind | undefined,
  next: CaseRevisionKind
): CaseRevisionKind {
  const rank: Record<CaseRevisionKind, number> = { intent: 2, current: 1, outcome: 3 }
  if (!existing) return next
  return rank[next] > rank[existing] ? next : existing
}

function threadKey(harnessID: string, threadID: string): string {
  return `${harnessID}:${threadID}`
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

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

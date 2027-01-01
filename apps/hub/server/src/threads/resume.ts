import type { ClaraEvent } from '@clara/api-contract'
import { isSubagentThread } from '@clara/shared-types'
import {
  parseClaraThread,
  parseClaraThreadActive,
  parseClaraThreadInboxSynthetic,
  parseClaraThreadMessagesResponse,
  forwardDtoTo,
} from '../api/dto.ts'
import type { ApiDependencies } from '../api/context.ts'
import { query } from '../api/harness.ts'
import type { HarnessEvent, HarnessEventHub } from '../harness/events.ts'
import { isAutomationThread } from './automation.ts'
import { wasCutOff } from './run-outcome.ts'
import type { ThreadRun, ThreadRunStore } from './run-store.ts'
import { isHarnessThreadDeletionPending } from './pending-deletion.ts'

const TICK_MS = 60_000
/** Lets a harness that restarts its own work do so before the hub steps in. */
const SETTLE_MS = 10_000
const REQUEST_TIMEOUT_MS = 30_000
const MESSAGE_PAGE_SIZE = 20
/** Older work is stale; the person may have moved on. */
export const RESUME_WINDOW_MS = 24 * 60 * 60_000
/** Stops a run that takes its adapter down from doing so forever. */
export const MAX_RESUMES = 3

const RESUME_TEXT =
  'Your last run was stopped before it finished. ' +
  'Continue the work from where it left off. The last step may have partly completed, ' +
  'so check the current state before you repeat it. ' +
  'If delegated sub-agent work was stopped, restart any of it that is still needed.'

export type ThreadResumeServiceOptions = {
  deps: ApiDependencies
  runs: ThreadRunStore
  events: Pick<HarnessEventHub, 'subscribe'>
  enabled: () => boolean
  log: (message: string, detail?: unknown) => void
  now?: () => number
  settleMs?: number
}

/**
 * Remembers which threads were working and resumes the ones an outage cut off.
 *
 * An adapter that stops drops its connection before it ends its runs, so the hub
 * never hears that they died. Instead, each unsettled run keeps a row, and when
 * the harness connects again the hub compares those rows with what is running.
 */
export class ThreadResumeService {
  private readonly deps: ApiDependencies
  private readonly runs: ThreadRunStore
  private readonly events: Pick<HarnessEventHub, 'subscribe'>
  private readonly enabled: () => boolean
  private readonly log: (message: string, detail?: unknown) => void
  private readonly now: () => number
  private readonly settleMs: number
  /** The connection each harness was last reconciled on. */
  private readonly checked = new Map<string, number>()
  private readonly checking = new Set<string>()
  private unsubscribe?: () => void
  private timer?: ReturnType<typeof setInterval>
  private abort = new AbortController()

  constructor(options: ThreadResumeServiceOptions) {
    this.deps = options.deps
    this.runs = options.runs
    this.events = options.events
    this.enabled = options.enabled
    this.log = options.log
    this.now = options.now ?? Date.now
    this.settleMs = options.settleMs ?? SETTLE_MS
  }

  start(): void {
    if (this.unsubscribe) return
    this.abort = new AbortController()
    this.unsubscribe = this.events.subscribe((frame) => this.handleEvent(frame))
    this.timer = setInterval(() => this.sync(), TICK_MS)
    this.timer.unref?.()
    this.sync()
  }

  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    this.abort.abort()
    this.checked.clear()
  }

  /** Reconcile every harness that connected, or became reachable, since last time. */
  sync(): void {
    if (!this.unsubscribe || !this.deps.canAccess()) return
    const reachable = new Set<string>()
    for (const connection of this.deps.harness.list()) {
      if (!connection.online || connection.harnessReachable === false) continue
      const harnessID = connection.harnessId
      reachable.add(harnessID)
      const epoch = this.deps.harness.liveEpoch(harnessID)
      if (this.checked.get(harnessID) === epoch) this.runs.touch(harnessID, this.now())
      else void this.reconcile(harnessID, epoch)
    }
    for (const harnessID of this.checked.keys()) {
      if (!reachable.has(harnessID)) this.checked.delete(harnessID)
    }
  }

  /** A person stopped this thread, so it must stay stopped. */
  stopped(harnessID: string, threadID: string): void {
    this.runs.settle(harnessID, threadID)
  }

  /** A closing client is about to end this run; it may resume when a client returns. */
  closing(harnessID: string, threadID: string): void {
    this.runs.close(harnessID, threadID, this.now())
  }

  /**
   * A closing client stopped delegated work below this top-level thread. Record
   * the parent as closed even when it was idle so opening a client resumes it.
   */
  closingRoot(harnessID: string, rootThreadID: string): void {
    const state = this.deps.harness.metadata.thread(harnessID, rootThreadID)
    if (state.archivedAt !== undefined || isAutomationThread({ metadata: state.metadata })) return
    this.runs.close(harnessID, rootThreadID, this.now())
  }

  /** The closing client could not end the run, so it is still working. */
  closeFailed(harnessID: string, threadID: string): void {
    if (this.runs.get(harnessID, threadID)?.state !== 'closed') return
    this.runs.start(harnessID, threadID, this.now())
  }

  clientOpened(): void {
    for (const harnessID of this.runs.release()) this.checked.delete(harnessID)
    this.sync()
  }

  handleEvent({ harnessID, event }: HarnessEvent): void {
    try {
      this.applyEvent(harnessID, event)
    } catch (cause) {
      this.log('could not record a thread run', cause)
    }
  }

  private applyEvent(harnessID: string, event: ClaraEvent): void {
    switch (event.type) {
      case 'thread.execution.started':
        this.runs.start(harnessID, event.data.threadID, this.now())
        return
      case 'thread.execution.succeeded':
      case 'thread.execution.failed':
      case 'thread.deleted':
        this.runs.settle(harnessID, event.data.threadID)
        return
      case 'thread.execution.interrupted':
      case 'thread.idle': {
        // Ending a run for a closing client reports the same events as Stop.
        const run = this.runs.get(harnessID, event.data.threadID)
        if (run?.state === 'open') this.runs.settle(harnessID, event.data.threadID)
        return
      }
      default:
        return
    }
  }

  private async reconcile(harnessID: string, epoch: number): Promise<void> {
    if (this.checking.has(harnessID)) return
    this.checking.add(harnessID)
    const { signal } = this.abort
    const current = () =>
      !signal.aborted && this.deps.harness.liveEpoch(harnessID) === epoch && this.isUp(harnessID)
    try {
      // Runs that started while the hub was not listening are recorded here.
      await this.recordActive(harnessID, signal)
      if (this.waiting(harnessID).length > 0) {
        await sleep(this.settleMs, signal)
        if (!current()) return
        const active = await this.recordActive(harnessID, signal)
        for (const run of this.waiting(harnessID)) {
          if (!current()) return
          if (!active.has(run.threadID)) await this.settleOrResume(run, signal)
        }
      }
      if (current()) this.checked.set(harnessID, epoch)
    } catch (cause) {
      // Left unchecked, so the next tick tries again.
      if (!signal.aborted) this.log(`could not check for interrupted threads (${harnessID})`, cause)
    } finally {
      this.checking.delete(harnessID)
      // A reconnect during the check needs its own.
      if (!signal.aborted && this.deps.harness.liveEpoch(harnessID) !== epoch) this.sync()
    }
  }

  /** Runs that should be working or resumed; a closed one waits for its client. */
  private waiting(harnessID: string): ThreadRun[] {
    return this.runs.list(harnessID).filter((run) => run.state !== 'closed')
  }

  private isUp(harnessID: string): boolean {
    const connection = this.deps.harness.connection(harnessID)
    return connection?.online === true && connection.harnessReachable !== false
  }

  private async recordActive(harnessID: string, signal: AbortSignal): Promise<Set<string>> {
    const known = new Map(this.runs.list(harnessID).map((run) => [run.threadID, run]))
    const active = await forwardDtoTo(
      this.deps,
      harnessID,
      { method: 'GET', path: '/threads/active' },
      withTimeout(signal),
      parseClaraThreadActive,
      true
    )
    const running = new Set<string>()
    for (const [threadID, state] of Object.entries(active)) {
      if (state.type !== 'running') continue
      if (isHarnessThreadDeletionPending(this.deps.harness.metadata, harnessID, threadID)) continue
      running.add(threadID)
      // An event that arrived during the request is newer than this answer.
      const before = known.get(threadID)
      const after = this.runs.get(harnessID, threadID)
      if (before?.revision !== after?.revision) continue
      if (after?.state === 'open' || after?.state === 'closed') continue
      this.runs.start(harnessID, threadID, this.now())
    }
    return running
  }

  private async settleOrResume(run: ThreadRun, signal: AbortSignal): Promise<void> {
    const { harnessID, threadID } = run
    try {
      const resumable =
        this.enabled() &&
        run.resumes < MAX_RESUMES &&
        this.now() - run.lastSeenAt <= RESUME_WINDOW_MS &&
        (await this.canResume(run, signal))
      // The thread can start, stop, or be archived while its transcript loads.
      if (this.runs.get(harnessID, threadID)?.revision !== run.revision) return
      if (!resumable || this.isArchived(run)) {
        this.runs.settle(harnessID, threadID)
        return
      }
      // Spent before sending: prompts are not idempotent, so a lost answer must
      // not lead to a second prompt on this connection.
      if (!this.runs.claimResume(run)) return
      await this.prompt(run, signal)
      this.log(`resumed interrupted thread ${threadID} (${harnessID})`)
    } catch (cause) {
      if (!signal.aborted) this.log(`could not resume thread ${threadID} (${harnessID})`, cause)
    }
  }

  private async canResume(run: ThreadRun, signal: AbortSignal): Promise<boolean> {
    const { harnessID, threadID } = run
    if (isHarnessThreadDeletionPending(this.deps.harness.metadata, harnessID, threadID)) {
      this.runs.settle(harnessID, threadID)
      return false
    }
    if (this.isArchived(run)) return false
    const path = `/threads/${encodeURIComponent(threadID)}`
    const thread = this.deps.harness.overlayThread(
      harnessID,
      await forwardDtoTo(
        this.deps,
        harnessID,
        { method: 'GET', path },
        withTimeout(signal),
        parseClaraThread
      )
    )
    // A parent run restarts its own sub-agents, and orchestration retries its steps.
    // Forks carry a parent ID but stay top-level and may resume.
    if (isSubagentThread(thread) || thread.readOnly || isAutomationThread(thread)) return false
    if (thread.time.archived) return false
    // Clara ended this run itself, so there is nothing to infer.
    if (run.state === 'pending') return true
    const page = await forwardDtoTo(
      this.deps,
      harnessID,
      {
        method: 'GET',
        path: `${path}/messages`,
        search: query({ order: 'desc', limit: MESSAGE_PAGE_SIZE }),
      },
      withTimeout(signal),
      parseClaraThreadMessagesResponse
    )
    return wasCutOff(page.data)
  }

  private isArchived({ harnessID, threadID }: ThreadRun): boolean {
    return this.deps.harness.metadata.thread(harnessID, threadID).archivedAt !== undefined
  }

  private async prompt({ harnessID, threadID }: ThreadRun, signal: AbortSignal): Promise<void> {
    await forwardDtoTo(
      this.deps,
      harnessID,
      {
        method: 'POST',
        path: `/threads/${encodeURIComponent(threadID)}/synthetic`,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text: RESUME_TEXT,
          description: 'Resumed after an interruption',
          metadata: { clara: { kind: 'run-resume' } },
          resume: true,
        }),
      },
      withTimeout(signal),
      parseClaraThreadInboxSynthetic,
      true
    )
  }
}

function withTimeout(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    timer.unref?.()
    signal.addEventListener('abort', done)
  })
}

import type { z } from 'zod'
import type { ScheduledJob, ScheduledJobStore } from './store.ts'

const LEASE_MS = 60_000
const MAX_TIMER_MS = 60_000
const RETRY_BASE_MS = 5_000
const RETRY_MAX_MS = 5 * 60_000
const BATCH_SIZE = 8

export type ScheduledJobOutcome =
  { type: 'done' } | { type: 'defer'; at: number } | { type: 'retry'; error?: string }

export type ScheduledJobContext = {
  jobID: string
  attempt: number
  now: number
}

export type ScheduledJobHandler<T> = (
  payload: T,
  context: ScheduledJobContext
) => Promise<ScheduledJobOutcome>

type RegisteredHandler = {
  schema: z.ZodType
  run: (payload: unknown, context: ScheduledJobContext) => Promise<ScheduledJobOutcome>
}

type SchedulerOptions = {
  store: ScheduledJobStore
  now?: () => number
  log?: (message: string, detail?: unknown) => void
}

/**
 * Runs registered jobs when they are due. SQLite owns the queue; this class
 * only wakes one worker and never keeps authoritative timing in memory.
 */
export class ScheduledJobScheduler {
  private readonly store: ScheduledJobStore
  private readonly now: () => number
  private readonly log?: (message: string, detail?: unknown) => void
  private readonly handlers = new Map<string, RegisteredHandler>()
  private timer?: ReturnType<typeof setTimeout>
  private stopped = true
  private draining = false
  private wakeRequested = false

  constructor(options: SchedulerOptions) {
    this.store = options.store
    this.now = options.now ?? Date.now
    this.log = options.log
  }

  /** Register a typed job kind. Handlers must tolerate an at-least-once run. */
  register<T>(kind: string, schema: z.ZodType<T>, run: ScheduledJobHandler<T>): void {
    if (this.handlers.has(kind))
      throw new Error(`Scheduled job kind is already registered: ${kind}`)
    this.handlers.set(kind, {
      schema,
      run: run as (payload: unknown, context: ScheduledJobContext) => Promise<ScheduledJobOutcome>,
    })
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.wake()
  }

  stop(): void {
    this.stopped = true
    this.wakeRequested = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
  }

  /** A new or cancelled job can change which deadline is next. */
  wake(): void {
    if (this.stopped) return
    this.wakeRequested = true
    if (this.draining) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    this.arm(0)
  }

  private arm(forceDelay?: number): void {
    if (this.stopped || this.timer) return
    const now = this.now()
    const next = this.store.nextDueAt()
    const delay =
      forceDelay ??
      (next === undefined ? MAX_TIMER_MS : Math.max(0, Math.min(MAX_TIMER_MS, next - now)))
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.drain()
    }, delay)
    this.timer.unref?.()
  }

  private async drain(): Promise<void> {
    if (this.draining || this.stopped) return
    this.draining = true
    this.wakeRequested = false
    try {
      while (!this.stopped) {
        const now = this.now()
        const jobs = this.store.claimDue(now, LEASE_MS, BATCH_SIZE)
        if (jobs.length === 0) break
        await Promise.all(jobs.map((job) => this.runJob(job)))
      }
    } catch (cause) {
      this.log?.('scheduled job worker failed', cause)
    } finally {
      this.draining = false
      if (!this.stopped) this.arm(this.wakeRequested ? 0 : undefined)
    }
  }

  private async runJob(job: ScheduledJob): Promise<void> {
    const handler = this.handlers.get(job.kind)
    if (!handler) {
      this.store.fail(job.id, `No handler is registered for ${job.kind}`, this.now())
      return
    }

    const context: ScheduledJobContext = {
      jobID: job.id,
      attempt: job.attempts,
      now: this.now(),
    }
    try {
      const payload = parsePayload(job.payload)
      const parsed = handler.schema.safeParse(payload)
      if (!parsed.success) {
        this.store.fail(job.id, 'The scheduled job payload is invalid', context.now)
        return
      }
      const outcome = await handler.run(parsed.data, context)
      const finishedAt = this.now()
      if (outcome.type === 'done') {
        this.store.complete(job.id, finishedAt)
      } else if (outcome.type === 'defer') {
        this.store.defer(job.id, Math.max(finishedAt, outcome.at), finishedAt)
      } else {
        this.retryOrFail(job, outcome.error ?? 'The scheduled job asked to retry', finishedAt)
      }
    } catch (cause) {
      try {
        this.retryOrFail(job, errorMessage(cause), this.now())
      } catch (retryCause) {
        this.log?.('scheduled job could not record its failure', retryCause)
      }
    }
  }

  private retryOrFail(job: ScheduledJob, error: string, now: number): void {
    if (job.failures + 1 >= job.maxFailures) {
      this.store.fail(job.id, clip(error), now)
      this.log?.(`scheduled job failed: ${job.kind}`, error)
      return
    }
    const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** job.failures)
    this.store.retry(job.id, now + delay, clip(error), now)
  }
}

function parsePayload(value: string): unknown {
  return JSON.parse(value) as unknown
}

function clip(value: string): string {
  return value.length > 240 ? `${value.slice(0, 239)}…` : value
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

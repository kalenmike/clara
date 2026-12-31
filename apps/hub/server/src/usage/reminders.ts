import type {
  ClaraPlanUsage,
  ClaraUsageReminder,
  ClaraUsageReminderCreate,
} from '@clara/api-contract'
import { z } from 'zod'
import type { PushService } from '../push/service.ts'
import {
  buildLimitResetPayload,
  type LimitResetPushNotificationPayload,
} from '../push/payload.ts'
import type { ScheduledJobScheduler } from '../jobs/scheduler.ts'
import type { ScheduledJobStore } from '../jobs/store.ts'
import type { ClaraDatabase } from '../store/database.ts'
import { UsageReminderStore, type UsageReminderRecord } from './reminder-store.ts'

const USAGE_REMINDER_JOB = 'usage.limit-reset'

const CHECK_MS = 60_000
const CHECK_MAX_MS = 30 * 60_000
const NO_SUBSCRIPTION_CHECK_MS = 5 * 60_000
const NO_SUBSCRIPTION_GRACE_MS = 24 * 60 * 60_000
const READ_TIMEOUT_MS = 20_000

const reminderJobSchema = z.object({ reminderID: z.string().min(1) })

export type UsageReadInput = {
  harnessID: string
  directory?: string
}

export type ReadPlanUsage = (
  input: UsageReadInput,
  signal: AbortSignal
) => Promise<ClaraPlanUsage | null>

export class UsageReminderError extends Error {
  readonly status: 404 | 409 | 503
  readonly code: string

  constructor(status: 404 | 409 | 503, code: string, message: string) {
    super(message)
    this.name = 'UsageReminderError'
    this.status = status
    this.code = code
  }
}

type UsageReminderServiceOptions = {
  db: ClaraDatabase
  jobs: ScheduledJobStore
  scheduler: ScheduledJobScheduler
  push: PushService
  readUsage: ReadPlanUsage
  adapterLabel: (harnessID: string) => string
  adapterPresent?: (harnessID: string) => boolean
  isDeskActive?: () => boolean
  notifyLive?: (payload: LimitResetPushNotificationPayload) => number
  now?: () => number
  log?: (message: string, detail?: unknown) => void
}

/**
 * Limit reminders are the first scheduled-job consumer. The hub verifies a
 * limit before arming it and again when the reset time arrives; the job
 * defers itself rather than announcing an unavailable limit.
 */
export class UsageReminderService {
  private readonly store: UsageReminderStore
  private readonly jobs: ScheduledJobStore
  private readonly scheduler: ScheduledJobScheduler
  private readonly push: PushService
  private readonly readUsage: ReadPlanUsage
  private readonly adapterLabel: (harnessID: string) => string
  private readonly adapterPresent?: (harnessID: string) => boolean
  private readonly isDeskActive?: () => boolean
  private readonly notifyLive?: (payload: LimitResetPushNotificationPayload) => number
  private readonly now: () => number
  private readonly log?: (message: string, detail?: unknown) => void

  constructor(options: UsageReminderServiceOptions) {
    this.store = new UsageReminderStore(options.db)
    this.jobs = options.jobs
    this.scheduler = options.scheduler
    this.push = options.push
    this.readUsage = options.readUsage
    this.adapterLabel = options.adapterLabel
    this.adapterPresent = options.adapterPresent
    this.isDeskActive = options.isDeskActive
    this.notifyLive = options.notifyLive
    this.now = options.now ?? Date.now
    this.log = options.log
    this.scheduler.register(
      USAGE_REMINDER_JOB,
      reminderJobSchema,
      async ({ reminderID }, context) => this.run(reminderID, context.attempt)
    )
  }

  list(harnessID: string): ClaraUsageReminder[] {
    return this.store.forHarness(harnessID).map(toDto)
  }

  async create(input: ClaraUsageReminderCreate): Promise<ClaraUsageReminder> {
    const usage = await this.loadUsage(input)
    const window =
      usage?.providerID === input.providerID && usage.plan === input.plan
        ? usage.windows.find((candidate) => candidate.id === input.windowID)
        : undefined
    if (!window || window.limited !== true) {
      throw new UsageReminderError(
        409,
        'limit_not_reached',
        'This limit is not currently reached. Refresh usage and try again.'
      )
    }
    if (typeof window.resetsAt !== 'number' || !Number.isFinite(window.resetsAt)) {
      throw new UsageReminderError(
        409,
        'reset_time_unknown',
        'The adapter has not reported when this limit resets.'
      )
    }

    const now = this.now()
    const { reminder } = this.store.open({
      harnessID: input.harnessID,
      ...(input.directory === undefined ? {} : { directory: input.directory }),
      providerID: input.providerID,
      plan: input.plan,
      windowID: input.windowID,
      windowLabel: window.label,
      resetsAt: window.resetsAt,
      now,
    })
    this.arm(reminder, Math.max(now, reminder.resetsAt))
    return toDto(reminder)
  }

  /** Cancel is idempotent and also stops an unleased check. */
  cancel(id: string): boolean {
    const reminder = this.store.get(id)
    if (!reminder) return false
    const now = this.now()
    this.store.cancel(id, now)
    this.jobs.cancel(USAGE_REMINDER_JOB, reminder.id)
    this.scheduler.wake()
    return true
  }

  /** Repair the small gap between saving a reminder and saving its job. */
  reconcile(): void {
    const now = this.now()
    for (const reminder of this.store.allPending()) {
      if (this.adapterPresent && !this.adapterPresent(reminder.harnessID)) {
        this.store.expire(reminder.id, 'The adapter is no longer paired', now)
        this.jobs.cancel(USAGE_REMINDER_JOB, reminder.id)
        continue
      }
      this.arm(reminder, Math.max(now, reminder.resetsAt))
    }
  }

  private arm(reminder: UsageReminderRecord, dueAt: number): void {
    this.jobs.enqueue({
      kind: USAGE_REMINDER_JOB,
      payload: JSON.stringify({ reminderID: reminder.id }),
      dedupeKey: reminder.id,
      dueAt,
      now: this.now(),
    })
    this.scheduler.wake()
  }

  private async loadUsage(input: UsageReadInput): Promise<ClaraPlanUsage | null> {
    try {
      return await this.readUsage(input, AbortSignal.timeout(READ_TIMEOUT_MS))
    } catch (cause) {
      throw new UsageReminderError(
        503,
        'usage_unavailable',
        cause instanceof Error && cause.message
          ? `The adapter could not report usage: ${cause.message}`
          : 'The adapter could not report usage'
      )
    }
  }

  private async run(
    reminderID: string,
    attempt: number
  ): Promise<{ type: 'done' } | { type: 'defer'; at: number }> {
    const reminder = this.store.get(reminderID)
    if (!reminder || reminder.status !== 'pending') return { type: 'done' }
    const now = this.now()
    if (this.adapterPresent && !this.adapterPresent(reminder.harnessID)) {
      this.store.expire(reminder.id, 'The adapter is no longer paired', now)
      return { type: 'done' }
    }

    let usage: ClaraPlanUsage | null
    try {
      usage = await this.readUsage(
        {
          harnessID: reminder.harnessID,
          ...(reminder.directory === undefined ? {} : { directory: reminder.directory }),
        },
        AbortSignal.timeout(READ_TIMEOUT_MS)
      )
    } catch (cause) {
      return this.retryLater(
        reminder,
        now,
        attempt,
        cause instanceof Error ? cause.message : 'The adapter could not report usage'
      )
    }

    const plan =
      usage?.providerID === reminder.providerID && usage.plan === reminder.plan ? usage : undefined
    const window = plan?.windows.find((candidate) => candidate.id === reminder.windowID)
    if (!plan || !window) {
      this.store.expire(reminder.id, 'The plan or limit window no longer exists', this.now())
      return { type: 'done' }
    }

    const checkedAt = this.now()
    const reportedReset =
      typeof window.resetsAt === 'number' && Number.isFinite(window.resetsAt)
        ? window.resetsAt
        : undefined
    if (reportedReset !== undefined && reportedReset !== reminder.resetsAt) {
      this.store.setReset(reminder.id, reportedReset, checkedAt)
    }
    if (window.limited === true) {
      return {
        type: 'defer',
        at:
          reportedReset !== undefined && reportedReset > checkedAt
            ? reportedReset
            : checkedAt + retryDelay(attempt),
      }
    }
    // A non-limited window still before its reported reset is stale provider
    // data, not proof that the new occurrence has started.
    if (
      reportedReset !== undefined &&
      reportedReset === reminder.resetsAt &&
      reportedReset > checkedAt
    ) {
      return { type: 'defer', at: reportedReset }
    }

    // A cancellation can land while the adapter read is in flight.
    if (this.store.get(reminder.id)?.status !== 'pending') return { type: 'done' }

    const payload = buildLimitResetPayload({
      reminderID: reminder.id,
      windowLabel: window.label,
      plan: reminder.plan,
      adapterLabel: this.adapterLabel(reminder.harnessID),
    })
    const hasPush = this.push.count > 0
    const liveTargets = this.notifyLive?.(payload) ?? 0
    if (!hasPush && liveTargets === 0) {
      if (checkedAt - reminder.resetsAt > NO_SUBSCRIPTION_GRACE_MS) {
        this.store.expire(reminder.id, 'No device had push notifications enabled', checkedAt)
        return { type: 'done' }
      }
      return { type: 'defer', at: checkedAt + NO_SUBSCRIPTION_CHECK_MS }
    }

    if (hasPush) {
      await this.push.notify(payload, { skipMobile: this.isDeskActive?.() === true })
    }
    this.store.markSent(reminder.id, this.now())
    this.log?.(`limit reminder sent for ${reminder.harnessID} · ${reminder.plan}`)
    return { type: 'done' }
  }

  private retryLater(
    reminder: UsageReminderRecord,
    now: number,
    attempt: number,
    error: string
  ): { type: 'defer'; at: number } {
    const at = now + retryDelay(attempt)
    this.store.setError(reminder.id, clip(error), now)
    return { type: 'defer', at }
  }
}

function retryDelay(attempt: number): number {
  return Math.min(CHECK_MAX_MS, CHECK_MS * 2 ** Math.max(0, Math.min(attempt - 1, 5)))
}

function toDto(reminder: UsageReminderRecord): ClaraUsageReminder {
  return {
    id: reminder.id,
    harnessID: reminder.harnessID,
    providerID: reminder.providerID,
    plan: reminder.plan,
    windowID: reminder.windowID,
    windowLabel: reminder.windowLabel,
    resetsAt: reminder.resetsAt,
    createdAt: reminder.createdAt,
  }
}

function clip(value: string): string {
  return value.length > 240 ? `${value.slice(0, 239)}…` : value
}

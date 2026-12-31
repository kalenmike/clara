import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraPlanUsage } from '@clara/api-contract'
import { ScheduledJobScheduler } from '../src/jobs/scheduler.ts'
import { ScheduledJobStore } from '../src/jobs/store.ts'
import type { LimitResetPushNotificationPayload } from '../src/push/payload.ts'
import type { PushService } from '../src/push/service.ts'
import { closeDatabase, openDatabase } from '../src/store/database.ts'
import { UsageReminderService, type ReadPlanUsage } from '../src/usage/reminders.ts'

const cleanups: Array<() => void> = []

afterEach(() => {
  vi.useRealTimers()
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
})

function usage(limited: boolean, resetsAt: number): ClaraPlanUsage {
  return {
    providerID: 'anthropic',
    plan: 'Max',
    windows: [
      { id: 'weekly', label: 'Weekly limit', usedPercent: limited ? 100 : 4, resetsAt, limited },
    ],
  }
}

type SetupOptions = {
  isDeskActive?: () => boolean
  notifyLive?: (payload: LimitResetPushNotificationPayload) => number
}

function setup(options: SetupOptions = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clara-usage-reminders-'))
  const db = openDatabase(join(dir, 'clara.db'))
  const jobs = new ScheduledJobStore(db)
  const scheduler = new ScheduledJobScheduler({ store: jobs, now: () => Date.now() })
  const notify = vi.fn<PushService['notify']>(async () => undefined)
  const push = { count: 1, notify }
  const readUsage = vi.fn<ReadPlanUsage>()
  const service = new UsageReminderService({
    db,
    jobs,
    scheduler,
    push: push as unknown as PushService,
    readUsage,
    adapterLabel: () => 'Ada laptop',
    ...options,
  })
  cleanups.push(() => {
    scheduler.stop()
    closeDatabase(db)
    rmSync(dir, { recursive: true, force: true })
  })
  return { db, jobs, scheduler, push, notify, readUsage, service }
}

const input = {
  harnessID: 'harness-a',
  directory: '/repo',
  providerID: 'anthropic',
  plan: 'Max',
  windowID: 'weekly',
}

describe('usage reminders', () => {
  it('reuses one open reminder across calls and absorbs a moved reset time', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    const { service, readUsage, scheduler } = setup()
    readUsage.mockResolvedValueOnce(usage(true, 1_300)).mockResolvedValueOnce(usage(true, 1_900))

    const first = await service.create(input)
    const second = await service.create(input)

    expect(second.id).toBe(first.id)
    expect(service.list('harness-a')).toHaveLength(1)
    expect(service.list('harness-a')[0]).toMatchObject({
      resetsAt: 1_900,
      windowLabel: 'Weekly limit',
    })
    scheduler.start()
  })

  it('checks at reset and sends one thread-independent push once the limit is usable', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    const { service, scheduler, readUsage, push } = setup()
    readUsage.mockResolvedValueOnce(usage(true, 1_300))
    const reminder = await service.create(input)
    scheduler.start()
    readUsage.mockResolvedValueOnce(usage(false, 5_000))

    await vi.advanceTimersByTimeAsync(299)
    expect(push.notify).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    expect(push.notify).toHaveBeenCalledTimes(1)
    expect(push.notify.mock.calls[0]?.[0]).toMatchObject({
      v: 1,
      kind: 'limit-reset',
      title: 'Weekly limit available again',
      tag: `clara:usage-reminder:${reminder.id}`,
    })
    expect(push.notify.mock.calls[0]?.[0]).not.toHaveProperty('threadID')
    expect(push.notify.mock.calls[0]?.[1]).toEqual({ skipMobile: false })
    expect(service.list('harness-a')).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(push.notify).toHaveBeenCalledTimes(1)
  })

  it('defers while still limited or offline and notifies only after a later check', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(2_000)
    const { service, scheduler, readUsage, push } = setup()
    readUsage.mockResolvedValueOnce(usage(true, 2_300))
    await service.create(input)
    scheduler.start()

    readUsage.mockResolvedValueOnce(usage(true, 2_900))
    await vi.advanceTimersByTimeAsync(300)
    expect(push.notify).not.toHaveBeenCalled()

    readUsage.mockRejectedValueOnce(new Error('adapter offline'))
    await vi.advanceTimersByTimeAsync(600)
    expect(push.notify).not.toHaveBeenCalled()

    readUsage.mockResolvedValueOnce(usage(false, 8_000))
    await vi.advanceTimersByTimeAsync(120_000)
    expect(push.notify).toHaveBeenCalledTimes(1)
  })

  it('stops a pending check when the reminder is cancelled', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(3_000)
    const { service, scheduler, readUsage, push } = setup()
    readUsage.mockResolvedValueOnce(usage(true, 3_500))
    const reminder = await service.create(input)
    scheduler.start()

    expect(service.cancel(reminder.id)).toBe(true)
    readUsage.mockResolvedValueOnce(usage(false, 9_000))
    await vi.advanceTimersByTimeAsync(60_000)

    expect(push.notify).not.toHaveBeenCalled()
    expect(service.list('harness-a')).toHaveLength(0)
  })

  it('holds mobile push while a desktop is active', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(6_000)
    const { service, scheduler, readUsage, push } = setup({ isDeskActive: () => true })
    readUsage.mockResolvedValueOnce(usage(true, 6_300))
    await service.create(input)
    scheduler.start()
    readUsage.mockResolvedValueOnce(usage(false, 9_000))

    await vi.advanceTimersByTimeAsync(300)
    expect(push.notify).toHaveBeenCalledTimes(1)
    expect(push.notify.mock.calls[0]?.[1]).toEqual({ skipMobile: true })
  })

  it('delivers a live notification and marks sent without any push subscription', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(6_500)
    const notifyLive = vi.fn<(payload: LimitResetPushNotificationPayload) => number>(() => 1)
    const { service, scheduler, readUsage, push, notify } = setup({ notifyLive })
    readUsage.mockResolvedValueOnce(usage(true, 6_800))
    const reminder = await service.create(input)
    scheduler.start()
    push.count = 0
    readUsage.mockResolvedValueOnce(usage(false, 9_000))

    await vi.advanceTimersByTimeAsync(300)
    expect(notify).not.toHaveBeenCalled()
    expect(notifyLive).toHaveBeenCalledTimes(1)
    expect(notifyLive.mock.calls[0]?.[0]).toEqual({
      v: 1,
      kind: 'limit-reset',
      title: 'Weekly limit available again',
      body: 'Weekly limit on Max for Ada laptop is available to use again.',
      url: '/',
      tag: `clara:usage-reminder:${reminder.id}`,
    })
    expect(service.list('harness-a')).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(notifyLive).toHaveBeenCalledTimes(1)
  })

  it('waits for a push subscription before declaring the notification sent', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(4_000)
    const notifyLive = vi.fn<(payload: LimitResetPushNotificationPayload) => number>(() => 0)
    const { service, scheduler, readUsage, push } = setup({ notifyLive })
    readUsage.mockResolvedValueOnce(usage(true, 4_300))
    const reminder = await service.create(input)
    scheduler.start()
    push.count = 0
    readUsage.mockResolvedValue(usage(false, 9_000))

    await vi.advanceTimersByTimeAsync(300)
    expect(push.notify).not.toHaveBeenCalled()
    expect(notifyLive).toHaveBeenCalledTimes(1)
    expect(service.list('harness-a')[0]?.id).toBe(reminder.id)

    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(push.notify).not.toHaveBeenCalled()
    expect(notifyLive).toHaveBeenCalledTimes(2)
    expect(service.list('harness-a')[0]?.id).toBe(reminder.id)

    push.count = 1
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(push.notify).toHaveBeenCalledTimes(1)
  })

  it('re-creates a missing check for a pending reminder on startup reconciliation', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(7_500)
    const { service, readUsage, db, jobs } = setup()
    readUsage.mockResolvedValue(usage(true, 8_000))
    const reminder = await service.create(input)
    db.prepare('DELETE FROM scheduled_jobs').run()

    service.reconcile()

    const row = db
      .prepare('SELECT kind, dedupe_key, payload, due_at FROM scheduled_jobs')
      .get() as { kind: string; dedupe_key: string; payload: string; due_at: number }
    expect(row).toMatchObject({
      kind: 'usage.limit-reset',
      dedupe_key: reminder.id,
      due_at: reminder.resetsAt,
    })
    expect(JSON.parse(row.payload)).toEqual({ reminderID: reminder.id })
    expect(jobs.nextDueAt()).toBe(reminder.resetsAt)
  })

  it('closes a reminder when the plan window disappears', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(5_000)
    const { service, scheduler, readUsage, push } = setup()
    readUsage.mockResolvedValueOnce(usage(true, 5_300))
    await service.create(input)
    scheduler.start()

    readUsage.mockResolvedValueOnce({ providerID: 'anthropic', plan: 'Max', windows: [] })
    await vi.advanceTimersByTimeAsync(300)

    expect(push.notify).not.toHaveBeenCalled()
    expect(service.list('harness-a')).toHaveLength(0)
  })
})

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ScheduledJobScheduler } from '../src/jobs/scheduler.ts'
import { ScheduledJobStore } from '../src/jobs/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'

const cleanups: Array<() => void> = []

afterEach(() => {
  vi.useRealTimers()
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
})

function setup(): { db: ClaraDatabase; store: ScheduledJobStore } {
  const dir = mkdtempSync(join(tmpdir(), 'clara-jobs-'))
  const db = openDatabase(join(dir, 'clara.db'))
  cleanups.push(() => {
    closeDatabase(db)
    rmSync(dir, { recursive: true, force: true })
  })
  return { db, store: new ScheduledJobStore(db) }
}

const payloadSchema = z.object({ value: z.string() })

describe('scheduled jobs', () => {
  it('keeps one pending job per dedupe key and moves its due time', () => {
    const { store } = setup()
    const first = store.enqueue({
      kind: 'test',
      dedupeKey: 'same-limit',
      payload: '{"value":"one"}',
      dueAt: 1_000,
      now: 100,
    })
    const second = store.enqueue({
      kind: 'test',
      dedupeKey: 'same-limit',
      payload: '{"value":"two"}',
      dueAt: 2_000,
      now: 200,
    })

    expect(second).toEqual({ id: first.id, created: false })
    expect(store.get(first.id)).toMatchObject({
      payload: '{"value":"two"}',
      dueAt: 2_000,
      updatedAt: 200,
      status: 'pending',
    })
  })

  it('reopens a terminal job for the same still-pending reminder', () => {
    const { store } = setup()
    const job = store.enqueue({
      kind: 'test',
      dedupeKey: 'reopen',
      payload: '{"value":"one"}',
      dueAt: 1_000,
      now: 1_000,
    })
    store.claimDue(1_000, 500, 10)
    store.fail(job.id, 'broken', 1_000)

    store.enqueue({
      kind: 'test',
      dedupeKey: 'reopen',
      payload: '{"value":"two"}',
      dueAt: 2_000,
      now: 1_500,
    })
    expect(store.get(job.id)).toMatchObject({
      status: 'pending',
      payload: '{"value":"two"}',
      dueAt: 2_000,
      failures: 0,
      attempts: 0,
    })
  })

  it('leases a due job to only one worker and recovers an expired lease', () => {
    const { store } = setup()
    const job = store.enqueue({
      kind: 'test',
      dedupeKey: 'lease',
      payload: '{}',
      dueAt: 1_000,
      now: 1_000,
    })

    expect(store.claimDue(1_000, 500, 10)).toHaveLength(1)
    expect(store.claimDue(1_000, 500, 10)).toHaveLength(0)
    expect(store.claimDue(1_499, 500, 10)).toHaveLength(0)
    expect(store.claimDue(1_500, 500, 10)[0]?.id).toBe(job.id)
  })

  it('runs a throw once, retries with backoff, and succeeds on the next attempt', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(10_000)
    const { store } = setup()
    const scheduler = new ScheduledJobScheduler({ store, now: () => Date.now() })
    let runs = 0
    scheduler.register('test', payloadSchema, async ({ value }) => {
      runs += 1
      if (value === 'fail' && runs === 1) throw new Error('first attempt failed')
      return { type: 'done' }
    })
    const job = store.enqueue({
      kind: 'test',
      dedupeKey: 'retry',
      payload: '{"value":"fail"}',
      dueAt: 10_000,
      now: 10_000,
    })
    scheduler.start()
    await vi.advanceTimersByTimeAsync(0)

    expect(runs).toBe(1)
    expect(store.get(job.id)).toMatchObject({ status: 'pending', failures: 1, attempts: 1 })

    await vi.advanceTimersByTimeAsync(5_000)
    expect(runs).toBe(2)
    expect(store.get(job.id)).toMatchObject({ status: 'completed', attempts: 2 })
    scheduler.stop()
  })

  it('defers without spending a failure and preserves the same job', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(20_000)
    const { store } = setup()
    const scheduler = new ScheduledJobScheduler({ store, now: () => Date.now() })
    let runs = 0
    scheduler.register('test', payloadSchema, async () => {
      runs += 1
      return runs === 1 ? { type: 'defer', at: 20_500 } : { type: 'done' }
    })
    const job = store.enqueue({
      kind: 'test',
      dedupeKey: 'defer',
      payload: '{"value":"wait"}',
      dueAt: 20_000,
      now: 20_000,
    })
    scheduler.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(runs).toBe(1)
    expect(store.get(job.id)).toMatchObject({ status: 'pending', failures: 0, dueAt: 20_500 })

    await vi.advanceTimersByTimeAsync(499)
    expect(runs).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(runs).toBe(2)
    expect(store.get(job.id)?.status).toBe('completed')
    scheduler.stop()
  })

  it('marks a job failed when its handler throws through its attempt budget', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(30_000)
    const { store } = setup()
    const scheduler = new ScheduledJobScheduler({ store, now: () => Date.now() })
    scheduler.register('test', payloadSchema, async () => {
      throw new Error('always broken')
    })
    const job = store.enqueue({
      kind: 'test',
      dedupeKey: 'fail',
      payload: '{"value":"x"}',
      dueAt: 30_000,
      maxFailures: 2,
      now: 30_000,
    })
    scheduler.start()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(store.get(job.id)).toMatchObject({ status: 'failed', failures: 2 })
    scheduler.stop()
  })
})

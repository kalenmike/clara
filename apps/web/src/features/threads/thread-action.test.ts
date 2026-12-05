import { QueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { describe, expect, it, vi } from 'vitest'
import {
  THREAD_ACTION_CONCURRENCY,
  describeThreadActionOutcome,
  invalidateThreadAction,
  runThreadAction,
  type ThreadActionResult,
} from './thread-action'

function thread(id: string, title = `Title ${id}`, metadata?: ClaraThread['metadata']) {
  return { id, title, metadata, time: { created: 1, updated: 1 } } as ClaraThread
}

function clientWith(input: {
  update?: (args: {
    threadID: string
    archived?: boolean
    metadata?: ClaraThread['metadata']
  }) => Promise<unknown>
  remove?: (args: { threadID: string }) => Promise<unknown>
}): ClaraClient {
  return { thread: input } as unknown as ClaraClient
}

describe('runThreadAction', () => {
  it('snoozes each thread with merged metadata', async () => {
    const update = vi.fn(async () => undefined)
    const threads = [thread('a', 'Alpha', { other: 1 }), thread('b', 'Beta', { snoozed: false })]

    const result = await runThreadAction(clientWith({ update }), 'snooze', threads)

    expect(result).toEqual({ completed: ['a', 'b'], failed: [] })
    expect(update).toHaveBeenNthCalledWith(1, {
      threadID: 'a',
      metadata: { other: 1, snoozed: true },
    })
    expect(update).toHaveBeenNthCalledWith(2, { threadID: 'b', metadata: { snoozed: true } })
  })

  it('archives each thread', async () => {
    const update = vi.fn(async () => undefined)

    await runThreadAction(clientWith({ update }), 'archive', [thread('a')])

    expect(update).toHaveBeenCalledWith({ threadID: 'a', archived: true })
  })

  it('deletes each thread through remove', async () => {
    const remove = vi.fn(async () => undefined)

    await runThreadAction(clientWith({ remove }), 'delete', [thread('a'), thread('b')])

    expect(remove).toHaveBeenCalledTimes(2)
    expect(remove).toHaveBeenNthCalledWith(1, { threadID: 'a' })
    expect(remove).toHaveBeenNthCalledWith(2, { threadID: 'b' })
  })

  it('collects failures and keeps going', async () => {
    const remove = vi.fn(async ({ threadID }: { threadID: string }) => {
      if (threadID === 'b') throw new Error('offline')
    })

    const result = await runThreadAction(clientWith({ remove }), 'delete', [
      thread('a'),
      thread('b'),
      thread('c'),
    ])

    expect(result.completed).toEqual(['a', 'c'])
    expect(result.failed.map((item) => item.thread.id)).toEqual(['b'])
  })

  it('runs at most four writes at once', async () => {
    let active = 0
    let peak = 0
    const remove = vi.fn(async () => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 2))
      active -= 1
    })

    await runThreadAction(
      clientWith({ remove }),
      'delete',
      Array.from({ length: 9 }, (_, index) => thread(`s-${index}`))
    )

    expect(THREAD_ACTION_CONCURRENCY).toBe(4)
    expect(peak).toBeLessThanOrEqual(4)
    expect(peak).toBeGreaterThan(1)
  })
})

describe('invalidateThreadAction', () => {
  it('invalidates the list and only completed thread queries', async () => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const result: ThreadActionResult = {
      completed: ['a', 'b'],
      failed: [{ thread: thread('c'), error: new Error('failed') }],
    }

    await invalidateThreadAction(queryClient, result)

    const calls = invalidate.mock.calls.map(
      ([filters]) => filters as { queryKey: readonly unknown[] }
    )
    expect(calls).toContainEqual({ queryKey: ['threads'] })
    expect(calls).toContainEqual({ queryKey: queryKeys.archivedThreadsRoot })
    expect(calls).toContainEqual({ queryKey: queryKeys.thread('a') })
    expect(calls).toContainEqual({ queryKey: queryKeys.thread('b') })
    expect(calls.some((filters) => filters.queryKey[1] === 'c')).toBe(false)
  })
})

describe('describeThreadActionOutcome', () => {
  it('uses the action verb for success copy', () => {
    const result = { completed: ['a', 'b'], failed: [] }

    expect(describeThreadActionOutcome('snooze', result)).toEqual({
      tone: 'success',
      title: 'Snoozed 2 threads',
    })
    expect(describeThreadActionOutcome('archive', result)).toEqual({
      tone: 'success',
      title: 'Archived 2 threads',
    })
    expect(describeThreadActionOutcome('delete', result)).toEqual({
      tone: 'success',
      title: 'Deleted 2 threads',
    })
  })

  it('describes a partial failure with the action verb', () => {
    const copy = describeThreadActionOutcome('archive', {
      completed: ['a'],
      failed: [{ thread: thread('b', 'Beta'), error: new Error('failed') }],
    })

    expect(copy).toEqual({
      tone: 'error',
      title: 'Archived 1 thread and failed to archive 1 thread',
      description: 'Beta',
    })
  })

  it('never claims success when every write fails', () => {
    const copy = describeThreadActionOutcome('snooze', {
      completed: [],
      failed: [
        { thread: thread('a', 'Alpha'), error: new Error('failed') },
        { thread: thread('b', 'Beta'), error: new Error('failed') },
      ],
    })

    expect(copy?.tone).toBe('error')
    expect(copy?.title).toBe('Could not snooze 2 threads')
    expect(copy?.title).not.toContain('Snoozed 0')
  })
})

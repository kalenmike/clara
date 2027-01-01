import { QueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import type { DeleteThreadsResult } from './use-delete-threads'

function thread(id: string, title = `Title ${id}`): ClaraThread {
  return { id, title, time: { created: 1, updated: 1 } } as ClaraThread
}

function clientWith(remove: (input: { threadID: string }) => Promise<unknown>): ClaraClient {
  return { thread: { remove } } as unknown as ClaraClient
}

async function deleteModule() {
  return import('./use-delete-threads')
}

describe('deleteThreads', () => {
  it('continues after a rejection and reports deleted and failed threads in input order', async () => {
    const { deleteThreads } = await deleteModule()
    const failure = new Error('cannot delete b')
    const remove = vi.fn(async ({ threadID }: { threadID: string }) => {
      if (threadID === 'b') throw failure
    })
    const threads = [thread('a'), thread('b'), thread('c'), thread('d')]

    const result = await deleteThreads(clientWith(remove), threads)

    expect(result.deleted).toEqual(['a', 'c', 'd'])
    expect(result.failed.map((item) => item.thread.id)).toEqual(['b'])
    expect(result.failed[0]?.error).toBe(failure)
  })

  it('calls the existing remove endpoint once per thread with the thread ID', async () => {
    const { deleteThreads } = await deleteModule()
    const remove = vi.fn(async () => undefined)
    const threads = [thread('a'), thread('b')]

    await deleteThreads(clientWith(remove), threads)

    expect(remove).toHaveBeenCalledTimes(2)
    expect(remove).toHaveBeenNthCalledWith(1, { threadID: 'a' })
    expect(remove).toHaveBeenNthCalledWith(2, { threadID: 'b' })
  })

  it('runs at most four removals at once', async () => {
    const { THREAD_DELETE_CONCURRENCY, deleteThreads } = await deleteModule()
    let active = 0
    let peak = 0
    const remove = vi.fn(async () => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 2))
      active -= 1
    })

    await deleteThreads(
      clientWith(remove),
      Array.from({ length: 9 }, (_, index) => thread(`s-${index}`))
    )

    expect(THREAD_DELETE_CONCURRENCY).toBe(4)
    expect(peak).toBeLessThanOrEqual(4)
    expect(peak).toBeGreaterThan(1)
  })

  it('returns empty results for an empty selection without calling remove', async () => {
    const { deleteThreads } = await deleteModule()
    const remove = vi.fn(async () => undefined)

    const result = await deleteThreads(clientWith(remove), [])

    expect(result).toEqual({ deleted: [], failed: [] })
    expect(remove).not.toHaveBeenCalled()
  })

  it('keeps every thread as a failure when all removals fail', async () => {
    const { deleteThreads } = await deleteModule()
    const remove = vi.fn(async () => {
      throw new Error('offline')
    })
    const threads = [thread('a'), thread('b')]

    const result = await deleteThreads(clientWith(remove), threads)

    expect(result.deleted).toEqual([])
    expect(result.failed.map((item) => item.thread.id)).toEqual(['a', 'b'])
  })
})

describe('invalidateDeletedThreads', () => {
  it('invalidates the thread list once and only successful individual thread queries', async () => {
    const { invalidateDeletedThreads } = await deleteModule()
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const result: DeleteThreadsResult = {
      deleted: ['a', 'b'],
      failed: [{ thread: thread('c'), error: new Error('failed') }],
    }

    await invalidateDeletedThreads(queryClient, result)

    const calls = invalidate.mock.calls.map(
      ([filters]) => filters as { queryKey: readonly unknown[] }
    )
    const listCalls = calls.filter(
      (filters) => filters.queryKey.length === 1 && filters.queryKey[0] === 'threads'
    )
    const threadIDs = calls
      .filter((filters) => filters.queryKey[0] === 'thread')
      .map((filters) => filters.queryKey[1])

    expect(listCalls).toHaveLength(1)
    expect(calls).toContainEqual({ queryKey: queryKeys.archivedThreadsRoot })
    expect(threadIDs).toEqual(['a', 'b'])
    expect(calls.some((filters) => filters.queryKey[1] === 'c')).toBe(false)
    expect(calls).toContainEqual({ queryKey: queryKeys.thread('a') })
    expect(calls).toContainEqual({ queryKey: queryKeys.thread('b') })
  })
})

describe('describeFailedThreads', () => {
  it('uses the thread noun for blank titles', async () => {
    const { describeFailedThreads } = await deleteModule()

    const text = describeFailedThreads([
      { thread: thread('blank', '   '), error: new Error('failed') },
    ])

    expect(text).toContain('Untitled thread')
  })

  it('names one, two, and three threads without a remainder', async () => {
    const { describeFailedThreads } = await deleteModule()
    const failures = ['Alpha', 'Beta', 'Gamma'].map((title) => ({
      thread: thread(title.toLowerCase(), title),
      error: new Error('failed'),
    }))

    expect(describeFailedThreads(failures.slice(0, 1))).toBe('Alpha')
    expect(describeFailedThreads(failures.slice(0, 2))).toBe('Alpha and Beta')
    expect(describeFailedThreads(failures)).toBe('Alpha, Beta and Gamma')
  })

  it('names at most three threads and appends the remaining count', async () => {
    const { describeFailedThreads } = await deleteModule()
    const failures = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'].map((title) => ({
      thread: thread(title.toLowerCase(), title),
      error: new Error('failed'),
    }))

    const text = describeFailedThreads(failures)

    expect(text).toContain('Alpha')
    expect(text).toContain('Beta')
    expect(text).toContain('Gamma')
    expect(text).not.toContain('Delta')
    expect(text).not.toContain('Epsilon')
    expect(text).toMatch(/and\s+2\s+more/i)
  })
})

describe('describeDeleteOutcome', () => {
  it('returns null for an empty result', async () => {
    const { describeDeleteOutcome } = await deleteModule()

    expect(describeDeleteOutcome({ deleted: [], failed: [] })).toBeNull()
  })

  it('uses singular and plural success copy', async () => {
    const { describeDeleteOutcome } = await deleteModule()

    expect(describeDeleteOutcome({ deleted: ['a'], failed: [] })).toEqual({
      tone: 'success',
      title: 'Deleted 1 thread',
    })
    expect(describeDeleteOutcome({ deleted: ['a', 'b'], failed: [] })).toEqual({
      tone: 'success',
      title: 'Deleted 2 threads',
    })
  })

  it('describes a partial failure with both counts', async () => {
    const { describeDeleteOutcome } = await deleteModule()

    const copy = describeDeleteOutcome({
      deleted: ['a', 'c'],
      failed: [{ thread: thread('b', 'Beta'), error: new Error('failed') }],
    })

    expect(copy).toEqual({
      tone: 'error',
      title: 'Deleted 2 threads and failed to delete 1 thread',
      description: 'Beta: failed',
    })
  })

  it('never says Deleted 0 when every write fails', async () => {
    const { describeDeleteOutcome } = await deleteModule()

    const copy = describeDeleteOutcome({
      deleted: [],
      failed: [
        { thread: thread('a', 'Alpha'), error: new Error('failed') },
        { thread: thread('b', 'Beta'), error: new Error('failed') },
      ],
    })

    expect(copy?.tone).toBe('error')
    expect(copy?.title).toBe('Could not delete 2 threads')
    expect(copy?.title).not.toContain('Deleted 0')
    expect(copy?.description).toBe('Alpha and Beta: failed')
  })

  it('includes each distinct failure reason once', async () => {
    const { describeDeleteOutcome } = await deleteModule()

    const copy = describeDeleteOutcome({
      deleted: [],
      failed: [
        { thread: thread('a', 'Alpha'), error: new Error('forbidden') },
        { thread: thread('b', 'Beta'), error: new Error('forbidden') },
        { thread: thread('c', 'Gamma'), error: new Error('timed out') },
      ],
    })

    expect(copy?.description).toBe('Alpha, Beta and Gamma: forbidden; timed out')
  })
})

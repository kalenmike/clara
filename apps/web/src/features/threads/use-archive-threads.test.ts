import { QueryClient } from '@tanstack/react-query'
import type { ClaraThread, ClaraThreadArchiveResponse } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyPendingArchives, readPendingArchives } from './pending-archive'
import { groupThreadsByMailbox } from './thread-sections'
import { archiveThreads } from './use-archive-threads'

const mocks = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }))

vi.mock('@clara/ui/components/sonner', () => ({ toast: mocks.toast }))

type ArchiveInput = { jobID: string; threadIDs: string[] }

function thread(id: string, archived?: number): ClaraThread {
  return {
    id,
    time: { created: 1, updated: 1, ...(archived ? { archived } : {}) },
  } as ClaraThread
}

/** A client whose archive responses are settled by the test. */
function deferredClient() {
  const calls: Array<{
    input: ArchiveInput
    resolve: (failed: string[]) => void
    reject: (error: Error) => void
  }> = []
  const archiveMany = vi.fn(
    (input: ArchiveInput) =>
      new Promise<ClaraThreadArchiveResponse>((resolve, reject) => {
        calls.push({ input, resolve: (failed) => resolve({ jobID: input.jobID, failed }), reject })
      })
  )
  return { client: { thread: { archiveMany } } as unknown as ClaraClient, archiveMany, calls }
}

function pendingIDs(): string[] {
  return [...readPendingArchives().keys()]
}

beforeEach(() => {
  mocks.toast.success.mockReset()
  mocks.toast.error.mockReset()
})

describe('archiveThreads', () => {
  it('moves rows to Archived before the hub answers and stays silent on success', async () => {
    const { client, archiveMany, calls } = deferredClient()
    const queryClient = new QueryClient()
    let refetched = () => {}
    const invalidate = vi
      .spyOn(queryClient, 'invalidateQueries')
      .mockReturnValueOnce(new Promise<void>((resolve) => (refetched = resolve)))
      .mockResolvedValue()
    const rows = [thread('a'), thread('b'), thread('c')]

    const done = archiveThreads(client, queryClient, rows.slice(0, 2))

    expect(archiveMany).toHaveBeenCalledOnce()
    expect(calls[0]!.input.threadIDs).toEqual(['a', 'b'])
    const groups = groupThreadsByMailbox(
      applyPendingArchives(rows, readPendingArchives()),
      new Map(),
      undefined,
      new Set()
    )
    expect(groups.archived.map(({ id }) => id)).toEqual(['a', 'b'])
    expect(groups.attention.map(({ id }) => id)).toEqual(['c'])

    calls[0]!.resolve([])
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalled())
    expect(pendingIDs()).toEqual(['a', 'b'])

    refetched()
    await done
    expect(pendingIDs()).toEqual([])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.archivedThreadsRoot })
    expect(mocks.toast.success).not.toHaveBeenCalled()
    expect(mocks.toast.error).not.toHaveBeenCalled()
  })

  it('restores only the failed threads, without touching another job', async () => {
    const { client, calls } = deferredClient()
    const queryClient = new QueryClient()
    let refetched = () => {}
    vi.spyOn(queryClient, 'invalidateQueries')
      .mockReturnValueOnce(new Promise<void>((resolve) => (refetched = resolve)))
      .mockResolvedValue()

    const first = archiveThreads(client, queryClient, [thread('a'), thread('b')])
    const second = archiveThreads(client, queryClient, [thread('c')])
    expect(calls[0]!.input.jobID).not.toBe(calls[1]!.input.jobID)

    calls[0]!.resolve(['b'])
    await vi.waitFor(() => expect(pendingIDs()).toEqual(['a', 'c']))
    expect(mocks.toast.error).toHaveBeenCalledExactlyOnceWith(
      'Unable to archive 1 thread. Please try again.'
    )

    refetched()
    expect(await first).toEqual(['b'])
    expect(pendingIDs()).toEqual(['c'])
    calls[1]!.resolve([])
    expect(await second).toEqual([])
    expect(pendingIDs()).toEqual([])
  })

  it('restores every thread and refetches when the request fails', async () => {
    const { client, calls } = deferredClient()
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue()

    const done = archiveThreads(client, queryClient, [thread('a'), thread('b')])
    calls[0]!.reject(new Error('offline'))
    expect(await done).toEqual(['a', 'b'])

    expect(pendingIDs()).toEqual([])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['threads'] })
    expect(mocks.toast.error).toHaveBeenCalledExactlyOnceWith(
      'Unable to archive 2 threads. Please try again.'
    )
  })

  it('sends nothing for threads that are already archived', async () => {
    const { client, archiveMany } = deferredClient()
    await archiveThreads(client, new QueryClient(), [thread('a', 5)])
    expect(archiveMany).not.toHaveBeenCalled()
  })
})

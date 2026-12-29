import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ClaraThread, ClaraThreadArchiveResponse } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { finishArchiveJob, readPendingArchives, startArchiveJob } from './pending-archive'
import { finishThread } from './use-thread-archive'
import { useThread } from './use-threads'
import { useToggleThreadArchive } from './use-toggle-thread-archive'

const mocks = vi.hoisted(() => ({
  client: { thread: { archiveMany: vi.fn(), update: vi.fn() } },
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ client: mocks.client }),
}))

vi.mock('@clara/ui/components/sonner', () => ({ toast: mocks.toast }))

const THREAD = { id: 'a', time: { created: 1, updated: 1 } } as ClaraThread

/** Render a hook once and return what it gave the component. */
function read<T>(queryClient: QueryClient, useHook: () => T): T {
  const results: T[] = []
  function Probe() {
    results.push(useHook())
    return null
  }
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>
  )
  return results[0]!
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useToggleThreadArchive', () => {
  it('archives one thread as a job, before the hub answers', async () => {
    let answer = (_response: ClaraThreadArchiveResponse) => {}
    mocks.client.thread.archiveMany.mockReturnValue(
      new Promise<ClaraThreadArchiveResponse>((resolve) => (answer = resolve))
    )
    const queryClient = new QueryClient()

    read(queryClient, () => useToggleThreadArchive(THREAD)).toggle()

    await vi.waitFor(() => expect(readPendingArchives().has('a')).toBe(true))
    expect(mocks.client.thread.archiveMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ threadIDs: ['a'] })
    )
    expect(mocks.client.thread.update).not.toHaveBeenCalled()
    expect(read(queryClient, () => useToggleThreadArchive(THREAD)).archiving).toBe(true)

    answer({ jobID: 'job', failed: ['a'] })
    await vi.waitFor(() => expect(readPendingArchives().has('a')).toBe(false))
    expect(mocks.toast.error).toHaveBeenCalledOnce()
  })

  it('still reopens through a thread update', async () => {
    mocks.client.thread.update.mockResolvedValue(undefined)
    const archived = { ...THREAD, time: { ...THREAD.time, archived: 5 } }

    read(new QueryClient(), () => useToggleThreadArchive(archived)).toggle()

    await vi.waitFor(() =>
      expect(mocks.client.thread.update).toHaveBeenCalledWith({ threadID: 'a', archived: false })
    )
    expect(mocks.client.thread.archiveMany).not.toHaveBeenCalled()
  })
})

describe('useThread', () => {
  it('shows a pending archive on the open thread and drops it when the job ends', () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(queryKeys.thread('a'), THREAD)
    const archivedAt = () => read(queryClient, () => useThread('a')).data?.time.archived

    startArchiveJob('job', ['a'], 9)
    expect(archivedAt()).toBe(9)

    finishArchiveJob('job')
    expect(archivedAt()).toBeUndefined()
  })
})

describe('finishThread', () => {
  it('moves on at once and clears the draft only after the archive succeeds', async () => {
    let answer = (_failed: string[]) => {}
    const archive = vi.fn(() => new Promise<string[]>((resolve) => (answer = resolve)))
    const onDone = vi.fn()
    const clearDraft = vi.fn()

    const done = finishThread(archive, THREAD, { onDone, clearDraft })
    expect(onDone).toHaveBeenCalledExactlyOnceWith('a')
    expect(clearDraft).not.toHaveBeenCalled()

    answer([])
    await done
    expect(clearDraft).toHaveBeenCalledOnce()
  })

  it('keeps the draft when the archive fails', async () => {
    const clearDraft = vi.fn()
    await finishThread(async () => ['a'], THREAD, { onDone: vi.fn(), clearDraft })
    expect(clearDraft).not.toHaveBeenCalled()
  })
})

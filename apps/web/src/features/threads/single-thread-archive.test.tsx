import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ClaraThread, ClaraThreadArchiveResponse } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearArchiveCheck, useArchiveCheckRequest } from './archive-check-store'
import { finishArchiveJob, readPendingArchives, startArchiveJob } from './pending-archive'
import { useThread } from './use-threads'
import { useToggleThreadArchive } from './use-toggle-thread-archive'

const mocks = vi.hoisted(() => ({
  client: { thread: { archiveMany: vi.fn(), update: vi.fn() }, vcs: { summary: vi.fn() } },
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ client: mocks.client }),
}))

vi.mock('@clara/ui/components/sonner', () => ({ toast: mocks.toast }))

const THREAD = {
  id: 'a',
  location: { directory: '/repo' },
  time: { created: 1, updated: 1 },
} as ClaraThread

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
  clearArchiveCheck()
  // No repository state: the completion check has nothing to report.
  mocks.client.vcs.summary.mockResolvedValue({ data: null })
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

  it('asks before archiving work that has not landed, then archives on request', async () => {
    mocks.client.vcs.summary.mockResolvedValue({
      data: { branch: { default: 'main' }, base: null, dirty: true, changedFiles: 2, ahead: 0 },
    })
    mocks.client.thread.archiveMany.mockResolvedValue({ jobID: 'job', failed: [] })
    const queryClient = new QueryClient()
    const onArchive = vi.fn()

    read(queryClient, () => useToggleThreadArchive(THREAD, { onArchive })).toggle()

    const request = await vi.waitFor(() => {
      const current = read(queryClient, useArchiveCheckRequest)
      expect(current).not.toBeNull()
      return current!
    })
    expect(request.findings).toEqual(['2 files not committed'])
    expect(onArchive).not.toHaveBeenCalled()
    expect(mocks.client.thread.archiveMany).not.toHaveBeenCalled()

    request.proceed()

    expect(onArchive).toHaveBeenCalledOnce()
    await vi.waitFor(() =>
      expect(mocks.client.thread.archiveMany).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ threadIDs: ['a'] })
      )
    )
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

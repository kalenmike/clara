import { QueryClient } from '@tanstack/react-query'
import type { ClaraThread, ClaraVcsSummary } from '@clara/api-contract'
import { queryKeys, type ClaraClient } from '@clara/sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { archiveFindings, loadArchiveFindings } from './archive-check'

function summary(overrides: Partial<ClaraVcsSummary> = {}): ClaraVcsSummary {
  return {
    provider: 'git',
    branch: { current: 'task/fix-login', default: 'main' },
    base: { name: 'main', ref: 'abc1234', source: 'default' },
    dirty: false,
    changedFiles: 0,
    ahead: 0,
    behind: 0,
    ...overrides,
  }
}

const THREAD = {
  id: 'a',
  harnessID: 'h1',
  location: { directory: '/repo' },
  time: { created: 1, updated: 1 },
} as ClaraThread

function clientWith(summaryCall: ReturnType<typeof vi.fn>): ClaraClient {
  return { vcs: { summary: summaryCall } } as unknown as ClaraClient
}

afterEach(() => {
  vi.useRealTimers()
})

describe('archiveFindings', () => {
  it('finds nothing in landed work', () => {
    expect(archiveFindings({ thread: THREAD, summary: summary(), running: false })).toEqual([])
  })

  it('finds nothing when the harness could not read the repository', () => {
    expect(archiveFindings({ thread: THREAD, summary: null, running: false })).toEqual([])
    expect(
      archiveFindings({
        thread: THREAD,
        summary: summary({ dirty: null, ahead: null }),
        running: false,
      })
    ).toEqual([])
  })

  it('names uncommitted files and commits outside the base branch', () => {
    expect(
      archiveFindings({
        thread: THREAD,
        summary: summary({ dirty: true, changedFiles: 3, ahead: 1 }),
        running: false,
      })
    ).toEqual(['3 files not committed', '1 commit not in main'])
  })

  it('reports dirty work without a file count', () => {
    expect(
      archiveFindings({
        thread: THREAD,
        summary: summary({ dirty: true, changedFiles: null }),
        running: false,
      })
    ).toEqual(['Uncommitted changes'])
  })

  it('reports a worktree that is still on disk, even after the work landed', () => {
    const thread = { ...THREAD, worktree: { directory: '/worktrees/fix-login' } } as ClaraThread
    expect(archiveFindings({ thread, summary: summary(), running: false })).toEqual([
      'Worktree fix-login still exists',
    ])
    expect(
      archiveFindings({ thread, summary: summary({ worktreeName: 'login' }), running: false })
    ).toEqual(['Worktree login still exists'])
  })

  it('reports a run that is still working first', () => {
    expect(
      archiveFindings({ thread: THREAD, summary: summary({ ahead: 2 }), running: true })
    ).toEqual(['The agent is still working', '2 commits not in main'])
  })
})

describe('loadArchiveFindings', () => {
  it('reads the summary from the thread harness and working tree', async () => {
    const call = vi.fn().mockResolvedValue({ data: summary({ ahead: 2 }) })
    const thread = { ...THREAD, worktree: { directory: '/worktrees/fix-login' } } as ClaraThread

    const findings = await loadArchiveFindings(clientWith(call), new QueryClient(), thread)

    expect(call).toHaveBeenCalledExactlyOnceWith({
      location: { directory: '/worktrees/fix-login' },
      harnessID: 'h1',
    })
    expect(findings).toEqual(['2 commits not in main', 'Worktree fix-login still exists'])
  })

  it('counts the thread as running from the active thread list', async () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(queryKeys.activeThreads, { a: {} })
    const call = vi.fn().mockResolvedValue({ data: summary() })

    expect(await loadArchiveFindings(clientWith(call), queryClient, THREAD)).toEqual([
      'The agent is still working',
    ])
  })

  it('finds nothing when the harness fails', async () => {
    const call = vi.fn().mockRejectedValue(new Error('offline'))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    expect(await loadArchiveFindings(clientWith(call), queryClient, THREAD)).toEqual([])
  })

  it('stops waiting for a slow harness', async () => {
    vi.useFakeTimers()
    const call = vi.fn().mockReturnValue(new Promise(() => {}))

    const findings = loadArchiveFindings(clientWith(call), new QueryClient(), THREAD)
    await vi.advanceTimersByTimeAsync(2_500)

    expect(await findings).toEqual([])
  })
})

import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { isSubagentRun, loadThreadAttention } from './thread-attention'

function thread(input: Partial<ClaraThread> = {}): ClaraThread {
  return {
    id: 'child',
    harnessID: 'h1',
    parentID: 'parent',
    agent: 'explore',
    ...input,
  } as ClaraThread
}

function signals(last: ThreadMailboxSignals['last']): ThreadMailboxSignals {
  return { last, awaitingInput: false, lastError: false, planReply: false }
}

describe('isSubagentRun', () => {
  it('finds any non-fork child run from the thread shape', () => {
    expect(isSubagentRun(thread())).toBe(true)
    expect(isSubagentRun(thread({ agent: 'build' }))).toBe(true)
    expect(isSubagentRun(thread({ agent: undefined, harnessID: undefined }))).toBe(true)
  })

  it('keeps top-level runs and forks', () => {
    expect(isSubagentRun(thread({ parentID: undefined }))).toBe(false)
    expect(
      isSubagentRun(
        thread({ fork: { threadID: 'parent', boundary: { type: 'before', messageID: 'm1' } } })
      )
    ).toBe(false)
  })
})

describe('loadThreadAttention', () => {
  function setup(cached: ClaraThread, fresh: ThreadMailboxSignals | undefined) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(queryKeys.thread(cached.id), cached)
    const signalsMock = vi.fn(async () => ({
      data: fresh ? [{ threadID: cached.id, signals: fresh }] : [],
    }))
    const client = {
      thread: {
        signals: signalsMock,
        get: vi.fn(),
      },
    } as unknown as ClaraClient
    return { client, queryClient, signalsMock }
  }

  it('classifies from fresh hub signals instead of a stale cached thread', async () => {
    const cached = {
      ...thread({ id: 'thread-1', parentID: undefined, time: { created: 1, updated: 2 } }),
      signals: signals('user'),
    } as ClaraThread
    const { client, queryClient, signalsMock } = setup(cached, signals('assistant'))

    const attention = await loadThreadAttention(client, queryClient, 'thread-1')

    expect(signalsMock).toHaveBeenCalledWith({
      threads: [{ threadID: 'thread-1', updated: 2 }],
    })
    expect(attention?.kind).toBe('review')
  })

  it('does not raise an alert when fresh signals say the person spoke last', async () => {
    const cached = {
      ...thread({ id: 'thread-1', parentID: undefined, time: { created: 1, updated: 2 } }),
      signals: signals('assistant'),
    } as ClaraThread
    const { client, queryClient } = setup(cached, signals('user'))

    await expect(loadThreadAttention(client, queryClient, 'thread-1')).resolves.toBeNull()
  })

  it('does not fall back to stale cached signals when the hub has no summary', async () => {
    const cached = {
      ...thread({ id: 'thread-1', parentID: undefined, time: { created: 1, updated: 2 } }),
      signals: signals('assistant'),
    } as ClaraThread
    const { client, queryClient } = setup(cached, undefined)

    await expect(loadThreadAttention(client, queryClient, 'thread-1')).resolves.toBeNull()
  })
})

import { describe, expect, it, vi } from 'vitest'
import type { ClaraClient } from '@clara/sdk'
import type { ClaraThreadMessagesHistory } from '@clara/api-contract'
import {
  HISTORY_PENDING_REFRESH_LIMIT,
  HISTORY_PENDING_REFRESH_MS,
  historyNoticeFor,
  historyRefetchInterval,
  refreshThreadHistory,
} from './history-state'

function history(overrides: Partial<ClaraThreadMessagesHistory> = {}): ClaraThreadMessagesHistory {
  return { source: 'log', status: 'ready', ...overrides }
}

describe('historyRefetchInterval', () => {
  it('polls a pending import for a bounded number of fetches', () => {
    const pending = history({ status: 'pending' })

    expect(historyRefetchInterval(pending, 1)).toBe(HISTORY_PENDING_REFRESH_MS)
    expect(historyRefetchInterval(pending, HISTORY_PENDING_REFRESH_LIMIT - 1)).toBe(
      HISTORY_PENDING_REFRESH_MS
    )
    expect(historyRefetchInterval(pending, HISTORY_PENDING_REFRESH_LIMIT)).toBe(false)
  })

  it('does not auto-refresh ready or incomplete history or adapter responses', () => {
    expect(historyRefetchInterval(history(), 1)).toBe(false)
    expect(historyRefetchInterval(history({ status: 'incomplete' }), 1)).toBe(false)
    expect(historyRefetchInterval(undefined, 1)).toBe(false)
  })
})

describe('refreshThreadHistory', () => {
  function historyClient(
    capture: (input: { threadID: string }) => Promise<void>
  ): Pick<ClaraClient, 'history'> {
    return { history: { capture } } as unknown as Pick<ClaraClient, 'history'>
  }

  it('requests a hub capture before refetching messages', async () => {
    const order: string[] = []
    const capture = vi.fn(async ({ threadID }: { threadID: string }) => {
      order.push(`capture:${threadID}`)
    })
    const refetch = vi.fn(async () => {
      order.push('refetch')
    })

    await refreshThreadHistory(historyClient(capture), 'thread-1', refetch)

    expect(capture).toHaveBeenCalledWith({ threadID: 'thread-1' })
    expect(refetch).toHaveBeenCalledOnce()
    expect(order).toEqual(['capture:thread-1', 'refetch'])
  })

  it('still refetches when the capture request fails or has no client', async () => {
    const capture = vi.fn(async () => {
      throw new Error('history_unavailable')
    })
    const refetch = vi.fn(async () => undefined)

    await expect(
      refreshThreadHistory(historyClient(capture), 'thread-1', refetch)
    ).resolves.toBeUndefined()
    expect(refetch).toHaveBeenCalledOnce()

    await expect(refreshThreadHistory(undefined, 'thread-1', refetch)).resolves.toBeUndefined()
    expect(refetch).toHaveBeenCalledTimes(2)
  })

  it('propagates a failed refetch after the capture attempt', async () => {
    const capture = vi.fn(async () => undefined)
    const refetch = vi.fn(async () => {
      throw new Error('read failed')
    })

    await expect(refreshThreadHistory(historyClient(capture), 'thread-1', refetch)).rejects.toThrow(
      'read failed'
    )
    expect(capture).toHaveBeenCalledWith({ threadID: 'thread-1' })
    expect(refetch).toHaveBeenCalledOnce()
  })
})

describe('historyNoticeFor', () => {
  it('treats a pending import as importing rather than empty', () => {
    expect(historyNoticeFor(history({ status: 'pending' }))).toMatchObject({
      kind: 'pending',
      title: 'Importing saved history',
    })
  })

  it('surfaces incomplete history together with its gap and error', () => {
    expect(
      historyNoticeFor(
        history({
          status: 'incomplete',
          gap: 'snapshot_truncated',
          lastError: 'The hub snapshot was truncated.',
        })
      )
    ).toMatchObject({
      kind: 'incomplete',
      title: 'Saved history is incomplete',
      gap: 'snapshot_truncated',
      error: 'The hub snapshot was truncated.',
    })
  })

  it('surfaces a gap or error even when a ready capture carries one', () => {
    expect(historyNoticeFor(history({ gap: 'snapshot_truncated' }))).toMatchObject({
      kind: 'incomplete',
      gap: 'snapshot_truncated',
    })
    expect(historyNoticeFor(history({ lastError: 'Read failed.' }))).toMatchObject({
      kind: 'incomplete',
      error: 'Read failed.',
    })
  })

  it('leaves a healthy ready capture and adapter reads without a notice', () => {
    expect(historyNoticeFor(history())).toBeUndefined()
    expect(historyNoticeFor(undefined)).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessagesHistory } from '@clara/api-contract'
import {
  HISTORY_PENDING_REFRESH_LIMIT,
  HISTORY_PENDING_REFRESH_MS,
  historyNoticeFor,
  historyRefetchInterval,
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

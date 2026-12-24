import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { selectRecentStartThreads } from './use-start-threads'

function thread(
  id: string,
  updated: number,
  metadata?: ClaraThread['metadata'],
  archived?: number
): ClaraThread {
  return {
    id,
    metadata,
    time: { created: updated, updated, ...(archived ? { archived } : {}) },
  } as ClaraThread
}

describe('selectRecentStartThreads', () => {
  it('keeps the three newest active threads', () => {
    const threads = Array.from({ length: 5 }, (_, index) => thread(`t${index}`, index))

    const recent = selectRecentStartThreads(threads)

    expect(recent.map((item) => item.id)).toEqual(['t4', 't3', 't2'])
  })

  it('drops archived and snoozed threads before limiting', () => {
    const threads = [
      thread('archived', 10, {}, 100),
      thread('snoozed', 9, { snoozed: true }),
      thread('newest', 8),
      thread('older', 1),
    ]

    expect(selectRecentStartThreads(threads).map((item) => item.id)).toEqual(['newest', 'older'])
  })

  it('returns no rows for an empty list', () => {
    expect(selectRecentStartThreads([])).toEqual([])
  })
})

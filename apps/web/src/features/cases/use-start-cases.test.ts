import { describe, expect, it } from 'vitest'
import type { ClaraCaseSummary } from '@clara/api-contract'
import { selectRecentStartCases } from './use-start-cases'

function summary(id: string, updatedAt: number): ClaraCaseSummary {
  return {
    id,
    name: id,
    updatedAt,
  } as ClaraCaseSummary
}

describe('selectRecentStartCases', () => {
  it('sorts by update time newest first and keeps the recent threads count', () => {
    const selected = selectRecentStartCases([
      summary('oldest', 100),
      summary('newest', 400),
      summary('middle', 300),
      summary('older', 200),
    ])

    expect(selected.map((item) => item.id)).toEqual(['newest', 'middle', 'older'])
  })

  it('breaks update-time ties by name', () => {
    const selected = selectRecentStartCases([summary('Zebra', 100), summary('Alpha', 100)])

    expect(selected.map((item) => item.id)).toEqual(['Alpha', 'Zebra'])
  })
})

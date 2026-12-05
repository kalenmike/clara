import { describe, expect, it } from 'vitest'
import type { ClaraThread, ClaraThreadsHarnessStatus } from '@clara/api-contract'
import { describePartialHarnesses, summarizeSpaceThreads } from './space-stats'

function thread(archived?: number): Pick<ClaraThread, 'time'> {
  return { time: { created: 0, updated: 0, archived } }
}

function harness(
  harnessID: string,
  options: { ok?: boolean; online?: boolean } = {}
): ClaraThreadsHarnessStatus {
  return {
    harnessID,
    label: harnessID,
    kind: 'opencode',
    online: options.online ?? true,
    ok: options.ok ?? true,
  }
}

describe('summarizeSpaceThreads', () => {
  it('splits archived and non-archived threads', () => {
    expect(summarizeSpaceThreads([thread(), thread(10), thread(20)])).toEqual({
      active: 1,
      archived: 2,
      total: 3,
      truncated: false,
      harnesses: [],
      partial: false,
    })
  })

  it('marks counts as truncated at the request limit', () => {
    expect(summarizeSpaceThreads([thread(), thread(10)], [], 2)).toMatchObject({
      total: 2,
      truncated: true,
    })
  })

  it('handles an empty list', () => {
    expect(summarizeSpaceThreads([])).toEqual({
      active: 0,
      archived: 0,
      total: 0,
      truncated: false,
      harnesses: [],
      partial: false,
    })
  })

  it('keeps per-harness statuses and stays complete when every harness answered', () => {
    const harnesses = [harness('alpha'), harness('beta')]

    expect(summarizeSpaceThreads([thread(), thread(10)], harnesses)).toMatchObject({
      active: 1,
      archived: 1,
      total: 2,
      harnesses,
      partial: false,
    })
  })

  it('marks partial counts when a linked harness is offline or failed', () => {
    const harnesses = [
      harness('alpha'),
      harness('beta', { ok: false, online: false }),
      harness('gamma', { ok: false }),
    ]

    expect(summarizeSpaceThreads([thread(), thread(10)], harnesses)).toMatchObject({
      active: 1,
      archived: 1,
      total: 2,
      harnesses,
      partial: true,
    })
  })
})

describe('describePartialHarnesses', () => {
  it('names only the harnesses that did not answer', () => {
    expect(describePartialHarnesses([harness('alpha'), harness('beta', { ok: false })])).toBe(
      'Counts exclude beta (failed)'
    )
    expect(
      describePartialHarnesses([
        harness('alpha', { ok: false, online: false }),
        harness('beta', { ok: false }),
      ])
    ).toBe('Counts exclude alpha (offline), beta (failed)')
  })

  it('has no description when every harness answered', () => {
    expect(describePartialHarnesses([harness('alpha')])).toBeUndefined()
    expect(describePartialHarnesses([])).toBeUndefined()
  })
})

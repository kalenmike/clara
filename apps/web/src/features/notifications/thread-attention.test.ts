import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { isSubagentRun } from './thread-attention'

function thread(input: Partial<ClaraThread> = {}): ClaraThread {
  return {
    id: 'child',
    harnessID: 'h1',
    parentID: 'parent',
    agent: 'explore',
    ...input,
  } as ClaraThread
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

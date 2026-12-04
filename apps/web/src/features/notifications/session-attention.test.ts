import { describe, expect, it } from 'vitest'
import type { ClaraSession } from '@clara/api-contract'
import { isSubagentRun } from './session-attention'

function session(input: Partial<ClaraSession> = {}): ClaraSession {
  return {
    id: 'child',
    harnessID: 'h1',
    parentID: 'parent',
    agent: 'explore',
    ...input,
  } as ClaraSession
}

describe('isSubagentRun', () => {
  it('finds any non-fork child run from the session shape', () => {
    expect(isSubagentRun(session())).toBe(true)
    expect(isSubagentRun(session({ agent: 'build' }))).toBe(true)
    expect(isSubagentRun(session({ agent: undefined, harnessID: undefined }))).toBe(true)
  })

  it('keeps top-level runs and forks', () => {
    expect(isSubagentRun(session({ parentID: undefined }))).toBe(false)
    expect(
      isSubagentRun(
        session({ fork: { sessionID: 'parent', boundary: { type: 'before', messageID: 'm1' } } })
      )
    ).toBe(false)
  })
})

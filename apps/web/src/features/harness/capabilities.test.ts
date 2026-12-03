import { describe, expect, it } from 'vitest'
import { harnessSupports } from './capabilities'

describe('harnessSupports', () => {
  it('reads a nested flag', () => {
    expect(
      harnessSupports({ capabilities: { sessions: { retract: true } } }, 'sessions.retract')
    ).toBe(true)
  })

  it('rejects a missing or disabled flag', () => {
    const harness = { capabilities: { sessions: { retract: false } } }
    expect(harnessSupports(harness, 'sessions.retract')).toBe(false)
    expect(harnessSupports(harness, 'sessions.fork')).toBe(false)
    expect(harnessSupports({ capabilities: {} }, 'sessions.retract')).toBe(false)
    expect(harnessSupports(undefined, 'sessions.retract')).toBe(false)
  })
})

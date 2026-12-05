import { describe, expect, it } from 'vitest'
import { harnessSupports } from './capabilities'

describe('harnessSupports', () => {
  it('reads a nested flag', () => {
    expect(
      harnessSupports({ capabilities: { threads: { retract: true } } }, 'threads.retract')
    ).toBe(true)
  })

  it('rejects a missing or disabled flag', () => {
    const harness = { capabilities: { threads: { retract: false } } }
    expect(harnessSupports(harness, 'threads.retract')).toBe(false)
    expect(harnessSupports(harness, 'threads.fork')).toBe(false)
    expect(harnessSupports({ capabilities: {} }, 'threads.retract')).toBe(false)
    expect(harnessSupports(undefined, 'threads.retract')).toBe(false)
  })
})

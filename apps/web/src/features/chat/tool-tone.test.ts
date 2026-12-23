import { describe, expect, it } from 'vitest'
import { toolTone } from './tool-tone'

describe('toolTone', () => {
  it.each([
    ['Bash', 'command'],
    ['shell', 'command'],
    ['MultiEdit', 'change'],
    ['apply_patch', 'change'],
    ['WebFetch', 'reach'],
    ['mcp__linear__search', 'reach'],
    ['read', 'look'],
    ['thinking', 'think'],
    ['something_new', 'neutral'],
  ])('rates %s as %s', (name, tone) => {
    expect(toolTone(name)).toBe(tone)
  })
})

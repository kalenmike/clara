import { describe, expect, it } from 'vitest'
import { canOpenMessageActions } from '@/components/chat/message-tap'

const target = (blocked: boolean) => ({
  closest: () => (blocked ? {} : null),
})

describe('canOpenMessageActions', () => {
  it('opens from plain message content with no selection', () => {
    expect(canOpenMessageActions(target(false), { isCollapsed: true })).toBe(true)
  })

  it('keeps the behavior of controls inside a message', () => {
    expect(canOpenMessageActions(target(true), { isCollapsed: true })).toBe(false)
  })

  it('does not open while text is selected', () => {
    expect(canOpenMessageActions(target(false), { isCollapsed: false })).toBe(false)
  })

  it('ignores taps without an element target', () => {
    expect(canOpenMessageActions(null, { isCollapsed: true })).toBe(false)
  })
})

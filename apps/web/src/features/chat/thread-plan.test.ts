import { describe, expect, it } from 'vitest'
import { canRequestPlan } from './thread-plan'

describe('canRequestPlan', () => {
  it('follows the thread, then the harness, and allows older adapters', () => {
    expect(canRequestPlan({ capabilities: { todos: false } }, { todoTool: true })).toBe(true)
    expect(canRequestPlan({ capabilities: { todos: false } }, {})).toBe(false)
    expect(canRequestPlan({ capabilities: { todos: true } }, {})).toBe(true)
    expect(canRequestPlan({ capabilities: {} }, {})).toBe(true)
    expect(canRequestPlan(undefined, undefined)).toBe(true)
  })
})

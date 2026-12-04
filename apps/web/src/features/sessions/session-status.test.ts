import { describe, expect, it } from 'vitest'
import { resolveSessionStatus } from './session-status'

const idle = { active: false, attention: null } as const

describe('resolveSessionStatus', () => {
  it('shows a waiting question before a running turn', () => {
    expect(resolveSessionStatus({ active: true, attention: 'question' })).toBe('question')
  })

  it('shows a running turn before every finished state', () => {
    for (const attention of ['error', 'plan', 'review'] as const) {
      expect(resolveSessionStatus({ active: true, attention })).toBe('active')
    }
  })

  it('keeps each finished state when the session is idle', () => {
    for (const attention of ['error', 'plan', 'review'] as const) {
      expect(resolveSessionStatus({ active: false, attention })).toBe(attention)
    }
  })

  it('falls back to an idle dot', () => {
    expect(resolveSessionStatus(idle)).toBe('idle')
  })
})

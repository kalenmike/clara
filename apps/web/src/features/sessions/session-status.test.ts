import { describe, expect, it } from 'vitest'
import { resolveSessionStatus, sessionStatusMark, type SessionStatusKind } from './session-status'

const idle = { active: false, attention: null } as const

const STATUSES: readonly SessionStatusKind[] = [
  'question',
  'error',
  'plan',
  'review',
  'active',
  'idle',
]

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

describe('sessionStatusMark', () => {
  it('fills a mark only when the newest turn is unread', () => {
    for (const status of STATUSES) {
      expect(sessionStatusMark({ status, unread: true }).filled).toBe(true)
      expect(sessionStatusMark({ status, unread: false }).filled).toBe(false)
      expect(sessionStatusMark({ status }).filled).toBe(false)
    }
  })

  it('pulses blocked and running marks only', () => {
    for (const status of STATUSES) {
      expect(sessionStatusMark({ status }).live).toBe(status === 'question' || status === 'active')
    }
  })

  it('pulses an Inbox mark while its delegated sub-agents run', () => {
    for (const status of STATUSES) {
      expect(sessionStatusMark({ status, subagentsRunning: true }).live).toBe(true)
    }
  })

  it('keeps the fill when delegated sub-agents run', () => {
    expect(
      sessionStatusMark({ status: 'review', unread: false, subagentsRunning: true }).filled
    ).toBe(false)
    expect(
      sessionStatusMark({ status: 'review', unread: true, subagentsRunning: true }).filled
    ).toBe(true)
  })
})

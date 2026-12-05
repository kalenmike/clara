import { describe, expect, it } from 'vitest'
import { resolveThreadStatus, threadStatusMark, type ThreadStatusKind } from './thread-status'

const idle = { active: false, attention: null } as const

const STATUSES: readonly ThreadStatusKind[] = [
  'question',
  'error',
  'plan',
  'review',
  'active',
  'idle',
]

describe('resolveThreadStatus', () => {
  it('shows a waiting question before a running turn', () => {
    expect(resolveThreadStatus({ active: true, attention: 'question' })).toBe('question')
  })

  it('shows a running turn before every finished state', () => {
    for (const attention of ['error', 'plan', 'review'] as const) {
      expect(resolveThreadStatus({ active: true, attention })).toBe('active')
    }
  })

  it('keeps each finished state when the thread is idle', () => {
    for (const attention of ['error', 'plan', 'review'] as const) {
      expect(resolveThreadStatus({ active: false, attention })).toBe(attention)
    }
  })

  it('falls back to an idle dot', () => {
    expect(resolveThreadStatus(idle)).toBe('idle')
  })
})

describe('threadStatusMark', () => {
  it('fills a mark only when the newest turn is unread', () => {
    for (const status of STATUSES) {
      expect(threadStatusMark({ status, unread: true }).filled).toBe(true)
      expect(threadStatusMark({ status, unread: false }).filled).toBe(false)
      expect(threadStatusMark({ status }).filled).toBe(false)
    }
  })

  it('pulses blocked and running marks only', () => {
    for (const status of STATUSES) {
      expect(threadStatusMark({ status }).live).toBe(status === 'question' || status === 'active')
    }
  })

  it('pulses an Inbox mark while its delegated sub-agents run', () => {
    for (const status of STATUSES) {
      expect(threadStatusMark({ status, subagentsRunning: true }).live).toBe(true)
    }
  })

  it('keeps the fill when delegated sub-agents run', () => {
    expect(
      threadStatusMark({ status: 'review', unread: false, subagentsRunning: true }).filled
    ).toBe(false)
    expect(
      threadStatusMark({ status: 'review', unread: true, subagentsRunning: true }).filled
    ).toBe(true)
  })
})

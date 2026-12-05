import { describe, expect, it } from 'vitest'
import { THREAD_STATUS_LABELS, resolveThreadStatus, threadStatusColor } from './thread-status.ts'
import { COLORS } from '../theme.ts'

describe('THREAD_STATUS_LABELS', () => {
  it('matches the web client wording', () => {
    expect(THREAD_STATUS_LABELS).toEqual({
      error: 'Error',
      question: 'Needs Input',
      plan: 'Ready for Review',
      review: 'Thread Complete',
      active: 'Running',
      idle: 'Idle',
    })
  })
})

describe('resolveThreadStatus', () => {
  it('puts a waiting question above a running turn', () => {
    expect(resolveThreadStatus({ active: true, attention: 'question' })).toBe('question')
  })

  it('puts a running turn above every finished attention state', () => {
    expect(resolveThreadStatus({ active: true, attention: 'error' })).toBe('active')
    expect(resolveThreadStatus({ active: true, attention: 'review' })).toBe('active')
  })

  it('keeps a finished attention state while idle', () => {
    expect(resolveThreadStatus({ active: false, attention: 'plan' })).toBe('plan')
    expect(resolveThreadStatus({ active: false, attention: 'review' })).toBe('review')
  })

  it('falls back to idle', () => {
    expect(resolveThreadStatus({ active: false, attention: null })).toBe('idle')
  })
})

describe('threadStatusColor', () => {
  it('maps every state to its web-mirroring color', () => {
    expect(threadStatusColor('question')).toBe(COLORS.question)
    expect(threadStatusColor('error')).toBe(COLORS.error)
    expect(threadStatusColor('plan')).toBe(COLORS.plan)
    expect(threadStatusColor('review')).toBe(COLORS.review)
    expect(threadStatusColor('active')).toBe(COLORS.running)
    expect(threadStatusColor('idle')).toBe(COLORS.idle)
  })
})

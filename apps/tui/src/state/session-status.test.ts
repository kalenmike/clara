import { describe, expect, it } from 'vitest'
import {
  SESSION_STATUS_LABELS,
  resolveSessionStatus,
  sessionStatusColor,
} from './session-status.ts'
import { COLORS } from '../theme.ts'

describe('SESSION_STATUS_LABELS', () => {
  it('matches the web client wording', () => {
    expect(SESSION_STATUS_LABELS).toEqual({
      error: 'Error',
      question: 'Needs Input',
      plan: 'Ready for Review',
      review: 'Brief Complete',
      active: 'Running',
      idle: 'Idle',
    })
  })
})

describe('resolveSessionStatus', () => {
  it('puts a waiting question above a running turn', () => {
    expect(resolveSessionStatus({ active: true, attention: 'question' })).toBe('question')
  })

  it('puts a running turn above every finished attention state', () => {
    expect(resolveSessionStatus({ active: true, attention: 'error' })).toBe('active')
    expect(resolveSessionStatus({ active: true, attention: 'review' })).toBe('active')
  })

  it('keeps a finished attention state while idle', () => {
    expect(resolveSessionStatus({ active: false, attention: 'plan' })).toBe('plan')
    expect(resolveSessionStatus({ active: false, attention: 'review' })).toBe('review')
  })

  it('falls back to idle', () => {
    expect(resolveSessionStatus({ active: false, attention: null })).toBe('idle')
  })
})

describe('sessionStatusColor', () => {
  it('maps every state to its web-mirroring color', () => {
    expect(sessionStatusColor('question')).toBe(COLORS.question)
    expect(sessionStatusColor('error')).toBe(COLORS.error)
    expect(sessionStatusColor('plan')).toBe(COLORS.plan)
    expect(sessionStatusColor('review')).toBe(COLORS.review)
    expect(sessionStatusColor('active')).toBe(COLORS.running)
    expect(sessionStatusColor('idle')).toBe(COLORS.idle)
  })
})

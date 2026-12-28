import { describe, expect, it } from 'vitest'
import {
  ATTENTION_LABELS,
  assistantHasFailed,
  isFinishedPlanReply,
  isPersistentAttention,
  resolveAttentionKind,
  resolveThreadMailbox,
  type ThreadMailboxSignals,
} from '../src/index.ts'

const base: ThreadMailboxSignals = {
  last: 'assistant',
  awaitingInput: false,
  lastError: false,
  planReply: false,
}

describe('attention labels', () => {
  it('names a finished reply "Thread Complete"', () => {
    expect(ATTENTION_LABELS.review).toBe('Thread Complete')
  })
})

describe('persistent attention', () => {
  it('keeps errors and waiting-for-input alerts persistent', () => {
    expect(isPersistentAttention('error')).toBe(true)
    expect(isPersistentAttention('question')).toBe(true)
    expect(isPersistentAttention('plan')).toBe(false)
    expect(isPersistentAttention('review')).toBe(false)
  })
})

describe('resolveAttentionKind', () => {
  it('puts a pending question above every other state', () => {
    expect(resolveAttentionKind({ ...base, lastError: true }, 'build', true)).toBe('question')
    expect(resolveAttentionKind({ ...base, awaitingInput: true }, 'plan', false)).toBe('question')
  })

  it('categorizes a finished reply by its failure and plan state', () => {
    expect(resolveAttentionKind({ ...base, lastError: true }, 'build', false)).toBe('error')
    expect(resolveAttentionKind({ ...base, planReply: true }, 'plan', false)).toBe('plan')
    expect(resolveAttentionKind({ ...base, planReply: true }, 'build', false)).toBe('review')
    expect(resolveAttentionKind(base, 'build', false)).toBe('review')
  })

  it('does not alert when the person replied last or the thread is empty', () => {
    expect(resolveAttentionKind({ ...base, last: 'user' }, 'build', false)).toBeNull()
    expect(resolveAttentionKind({ ...base, last: 'none' }, 'build', false)).toBeNull()
    expect(resolveAttentionKind(undefined, 'build', false)).toBeNull()
  })
})

describe('resolveThreadMailbox', () => {
  it('puts awaiting input above running state', () => {
    expect(
      resolveThreadMailbox(
        { ...base, awaitingInput: true },
        { running: true, awaitingInput: false }
      )
    ).toBe('inbox')
    expect(resolveThreadMailbox(base, { running: true, awaitingInput: true })).toBe('inbox')
  })

  it('keeps a running thread in the outbox until it stops', () => {
    expect(resolveThreadMailbox(base, { running: true, awaitingInput: false })).toBe('outbox')
    expect(
      resolveThreadMailbox({ ...base, last: 'user' }, { running: true, awaitingInput: false })
    ).toBe('outbox')
    expect(resolveThreadMailbox(undefined, { running: true, awaitingInput: false })).toBe('outbox')
  })

  it('keeps an idle thread in the inbox and an empty thread in draft', () => {
    expect(resolveThreadMailbox(base, { running: false, awaitingInput: false })).toBe('inbox')
    expect(
      resolveThreadMailbox({ ...base, last: 'user' }, { running: false, awaitingInput: false })
    ).toBe('inbox')
    expect(
      resolveThreadMailbox({ ...base, last: 'none' }, { running: false, awaitingInput: false })
    ).toBe('draft')
  })

  it('falls back to the inbox when the signals are unknown', () => {
    expect(resolveThreadMailbox(undefined, { running: false, awaitingInput: false })).toBe('inbox')
  })
})

describe('message signals', () => {
  it('treats an error field or error finish as a failed turn', () => {
    expect(assistantHasFailed({ finish: 'error' })).toBe(true)
    expect(assistantHasFailed({ error: new Error('quota') })).toBe(true)
    expect(assistantHasFailed({ finish: 'stop' })).toBe(false)
  })

  it('only accepts a clean, finished reply', () => {
    expect(isFinishedPlanReply({ finish: 'stop' })).toBe(true)
    expect(isFinishedPlanReply({ finish: 'length' })).toBe(false)
    expect(isFinishedPlanReply({ finish: 'stop', error: 'x' })).toBe(false)
  })
})

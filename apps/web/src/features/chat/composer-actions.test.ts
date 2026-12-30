import { describe, expect, it } from 'vitest'
import { composerActions } from './composer-actions'

const base = {
  ready: true,
  hasThread: true,
  busy: false,
  hasText: true,
  canSaveDraft: false,
  planReady: false,
  formWaiting: false,
}

describe('composer send actions', () => {
  it('keeps plain Send on an idle thread with messages', () => {
    expect(composerActions(base)).toEqual([])
  })

  it('offers Start work when a plan is ready', () => {
    expect(composerActions({ ...base, planReady: true })).toEqual(['start-plan'])
  })

  it('hides Start work while a question is waiting', () => {
    expect(composerActions({ ...base, planReady: true, formWaiting: true })).toEqual([])
  })

  it('offers Save as draft before the first reply', () => {
    expect(composerActions({ ...base, canSaveDraft: true })).toEqual(['save-draft'])
    expect(composerActions({ ...base, canSaveDraft: true, hasText: false })).toEqual([])
  })

  it('offers only queuing while busy', () => {
    expect(composerActions({ ...base, busy: true, hasText: true })).toEqual(['queue'])
    expect(composerActions({ ...base, busy: true, hasText: false })).toEqual([])
  })

  it('hides every action until the thread is known', () => {
    expect(composerActions({ ...base, ready: false })).toEqual([])
    expect(composerActions({ ...base, hasThread: false })).toEqual([])
  })
})

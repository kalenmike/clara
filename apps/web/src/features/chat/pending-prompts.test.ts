import { describe, expect, it } from 'vitest'
import { pendingPromptStates } from '@/features/chat/pending-prompts'

describe('pendingPromptStates', () => {
  const inbox = [
    { id: 'steered', delivery: 'steer' as const },
    { id: 'queued', delivery: 'queue' as const },
  ]

  it('separates steered and queued prompts during a run', () => {
    expect([...pendingPromptStates([], inbox, true)]).toEqual([
      ['steered', 'waiting'],
      ['queued', 'queued'],
    ])
  })

  it('treats inbox prompts on an idle thread as drafts', () => {
    expect([...pendingPromptStates([], inbox, false).values()]).toEqual(['draft', 'draft'])
  })

  it.each([true, false])('keeps a delivered prompt waiting when busy is %s', (busy) => {
    expect(pendingPromptStates([{ id: 'queued' }], inbox, busy).get('queued')).toBe('waiting')
  })
})

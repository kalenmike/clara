import { describe, expect, it } from 'vitest'
import { pendingPromptStates } from '@/features/chat/pending-prompts'

describe('pendingPromptStates', () => {
  const inbox = [
    { id: 'steered', delivery: 'steer' as const },
    { id: 'queued', delivery: 'queue' as const },
  ]

  it('separates steered and queued prompts during a run', () => {
    expect([...pendingPromptStates(inbox, true)]).toEqual([
      ['steered', 'waiting'],
      ['queued', 'queued'],
    ])
  })

  it('treats inbox prompts on an idle thread as drafts', () => {
    expect([...pendingPromptStates(inbox, false).values()]).toEqual(['draft', 'draft'])
  })

  it('stops waiting once the harness takes the prompt out of its inbox', () => {
    expect(pendingPromptStates([], true).size).toBe(0)
  })
})

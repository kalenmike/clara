import { describe, expect, it } from 'vitest'
import { canSendHeldDictation } from './hold-to-send'

const completion = {
  text: 'hello there',
  origin: 'manual' as const,
  finish: 'manual' as const,
  release: 'hold' as const,
}

const draft = {
  text: 'Earlier words hello there',
  editing: false,
  hasActiveForm: false,
}

describe('canSendHeldDictation', () => {
  it('sends manual speech finished by releasing a hold, including earlier draft text', () => {
    expect(canSendHeldDictation({ completion, draft })).toBe(true)
  })

  it('leaves tap, natural, and wake completions in the draft', () => {
    expect(
      canSendHeldDictation({
        completion: { ...completion, release: undefined },
        draft,
      })
    ).toBe(false)
    expect(
      canSendHeldDictation({
        completion: { ...completion, finish: 'natural' },
        draft,
      })
    ).toBe(false)
    expect(
      canSendHeldDictation({
        completion: { ...completion, origin: 'wake', finish: 'silence' },
        draft,
      })
    ).toBe(false)
  })

  it('leaves edits, waiting forms, empty speech, and commands alone', () => {
    expect(canSendHeldDictation({ completion, draft: { ...draft, editing: true } })).toBe(false)
    expect(canSendHeldDictation({ completion, draft: { ...draft, hasActiveForm: true } })).toBe(
      false
    )
    expect(canSendHeldDictation({ completion: { ...completion, text: '   ' }, draft })).toBe(false)
    expect(
      canSendHeldDictation({
        completion: { ...completion, text: '/clear' },
        draft: { ...draft, text: '/clear' },
      })
    ).toBe(false)
    expect(
      canSendHeldDictation({
        completion,
        draft: { ...draft, text: ' /clear hello there' },
      })
    ).toBe(false)
  })
})

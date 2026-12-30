import { describe, expect, it } from 'vitest'
import { makeUserMessage } from '../src/sdk.ts'

describe('makeUserMessage', () => {
  it('sends input that should run as an ordinary message', () => {
    const message = makeUserMessage({ text: 'Start' }, 'next')
    expect(message).not.toHaveProperty('shouldQuery')
    expect(message).not.toHaveProperty('isSynthetic')
  })

  it('marks append-only input so Claude Code does not reply', () => {
    expect(makeUserMessage({ text: 'Note' }, 'next', true)).toMatchObject({
      isSynthetic: true,
      shouldQuery: false,
    })
  })
})

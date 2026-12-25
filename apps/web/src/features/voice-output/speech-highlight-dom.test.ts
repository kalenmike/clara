import { afterEach, describe, expect, it } from 'vitest'
import { speechHighlight } from './speech-highlight'
import { registerSpeechHighlightRoot } from './speech-highlight-dom'

type FakeToken = {
  state: string | undefined
  getAttribute: (name: string) => string | null
  setAttribute: (name: string, value: string) => void
  removeAttribute: (name: string) => void
}

function fakeToken(start: number, end: number): FakeToken {
  const attributes = new Map<string, string>([
    ['data-speech-token', String(start)],
    ['data-speech-start', String(start)],
    ['data-speech-end', String(end)],
  ])
  const token: FakeToken = {
    state: undefined,
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => {
      if (name === 'data-speech-state') token.state = value
      else attributes.set(name, value)
    },
    removeAttribute: (name) => {
      if (name === 'data-speech-state') token.state = undefined
      else attributes.delete(name)
    },
  }
  return token
}

// The helper calls are the complete surface it uses on DOM nodes.
function fakeRoot(tokens: FakeToken[]): HTMLElement {
  return { querySelectorAll: () => tokens } as unknown as HTMLElement
}

afterEach(() => {
  speechHighlight.reset()
})

describe('speech highlight DOM states', () => {
  it('leaves tokens pending until the audio clock starts their word', () => {
    speechHighlight.begin({ utteranceId: 'u1', messageId: 'm1' })
    const hello = fakeToken(0, 5)
    const world = fakeToken(6, 11)
    const unregister = registerSpeechHighlightRoot('m1', fakeRoot([hello, world]))

    expect(hello.state).toBe('pending')
    expect(world.state).toBe('pending')

    speechHighlight.segment('u1', {
      start: 0,
      duration: 1,
      words: [
        { text: 'Hello', start: 0, end: 0.4, startOffset: 0, endOffset: 5 },
        { text: 'world', start: 0.5, end: 1, startOffset: 6, endOffset: 11 },
      ],
    })
    expect(hello.state).toBe('spoken')
    expect(world.state).toBe('pending')

    unregister()
  })

  it('matches timing words by offset overlap and clears for another message', () => {
    speechHighlight.begin({ utteranceId: 'u1', messageId: 'm1' })
    const token = fakeToken(6, 11)
    const unregister = registerSpeechHighlightRoot('m1', fakeRoot([token]))
    speechHighlight.segment('u1', {
      start: 0,
      duration: 1,
      words: [
        { text: 'wor', start: 0, end: 0.5, startOffset: 6, endOffset: 9 },
        { text: 'ld', start: 0.5, end: 1, startOffset: 9, endOffset: 11 },
      ],
    })
    expect(token.state).toBe('spoken')

    speechHighlight.begin({ utteranceId: 'u2', messageId: 'm2' })
    expect(token.state).toBeUndefined()
    unregister()
  })
})

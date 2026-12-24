import { describe, expect, it } from 'vitest'
import { appendDictation } from './append-dictation'

describe('appendDictation', () => {
  it('separates spoken words from existing text once', () => {
    expect(appendDictation('', ' hello ')).toBe('hello')
    expect(appendDictation('Fix this', 'please')).toBe('Fix this please')
    expect(appendDictation('Fix this\n', 'please')).toBe('Fix this\nplease')
  })

  it('leaves the draft alone when nothing was heard', () => {
    expect(appendDictation('Fix this ', '  ')).toBe('Fix this ')
  })
})

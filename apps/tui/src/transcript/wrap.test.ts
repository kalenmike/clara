import { describe, expect, it } from 'vitest'
import type { TranscriptLine } from '../types.ts'
import { displayWidth, truncate, wrapLine, wrapLines, wrapTranscriptLines } from './wrap.ts'

describe('displayWidth', () => {
  it('counts ASCII as one column each', () => {
    expect(displayWidth('hello')).toBe(5)
  })

  it('counts wide characters as two columns', () => {
    expect(displayWidth('古')).toBe(2)
    expect(displayWidth('古a')).toBe(3)
  })
})

describe('truncate', () => {
  it('returns short text unchanged', () => {
    expect(truncate('hello', 10)).toBe('hello')
  })

  it('cuts ASCII and adds an ellipsis', () => {
    expect(truncate('hello world', 6)).toBe('hello…')
  })

  it('never splits a wide character', () => {
    expect(truncate('古古古', 4)).toBe('古…')
  })

  it('returns an ellipsis when only one column is available', () => {
    expect(truncate('hello', 1)).toBe('…')
  })

  it('returns an empty string for a zero or negative width', () => {
    expect(truncate('hello', 0)).toBe('')
    expect(truncate('hello', -2)).toBe('')
  })
})

describe('wrapLine', () => {
  it('keeps short lines intact', () => {
    expect(wrapLine('hello', 10)).toEqual(['hello'])
  })

  it('wraps at word boundaries', () => {
    expect(wrapLine('hello world', 5)).toEqual(['hello', 'world'])
  })

  it('drops the boundary space instead of starting a line with it', () => {
    expect(wrapLine('one two three', 7)).toEqual(['one two', 'three'])
  })

  it('hard-breaks a word wider than the line', () => {
    expect(wrapLine('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij'])
  })

  it('measures wide characters in columns', () => {
    expect(wrapLine('古古古', 4)).toEqual(['古古', '古'])
    expect(wrapLine('a 古 b', 4)).toEqual(['a 古', 'b'])
  })

  it('preserves empty lines', () => {
    expect(wrapLine('', 5)).toEqual([''])
  })

  it('wraps each logical line separately', () => {
    expect(wrapLine('ab\ncdef', 3)).toEqual(['ab', 'cde', 'f'])
  })

  it('returns the original line when the width is unusable', () => {
    expect(wrapLine('hello', 0)).toEqual(['hello'])
    expect(wrapLine('hello', -1)).toEqual(['hello'])
  })
})

describe('wrapLines', () => {
  it('flattens wrapped lines in order', () => {
    expect(wrapLines(['hello world', '', 'ok'], 5)).toEqual(['hello', 'world', '', 'ok'])
  })
})

describe('wrapTranscriptLines', () => {
  it('wraps text and keeps every row style', () => {
    const lines: TranscriptLine[] = [
      { text: 'hello world', tone: 'user', block: true },
      { text: 'ok', tone: 'assistant', bold: true },
    ]

    expect(wrapTranscriptLines(lines, 5)).toEqual([
      { text: 'hel', tone: 'user', block: true },
      { text: 'lo', tone: 'user', block: true },
      { text: 'wor', tone: 'user', block: true },
      { text: 'ld', tone: 'user', block: true },
      { text: 'ok', tone: 'assistant', bold: true },
    ])
  })

  it('reserves the block inset on both sides when wrapping', () => {
    const lines: TranscriptLine[] = [
      { text: 'abcdefghij', tone: 'user', block: true },
      { text: 'abcdefghij', tone: 'assistant' },
    ]

    expect(wrapTranscriptLines(lines, 10)).toEqual([
      { text: 'abcdefgh', tone: 'user', block: true },
      { text: 'ij', tone: 'user', block: true },
      { text: 'abcdefghij', tone: 'assistant' },
    ])
  })

  it('drops the block inset when the terminal is too narrow', () => {
    expect(wrapTranscriptLines([{ text: 'abcd', tone: 'user', block: true }], 2)).toEqual([
      { text: 'ab', tone: 'user', block: true },
      { text: 'cd', tone: 'user', block: true },
    ])
  })

  it('treats a non-positive width as one column', () => {
    expect(wrapTranscriptLines([{ text: 'ab', tone: 'dim' }], 0)).toEqual([
      { text: 'a', tone: 'dim' },
      { text: 'b', tone: 'dim' },
    ])
  })
})

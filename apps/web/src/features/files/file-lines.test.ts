import { describe, expect, it } from 'vitest'
import {
  describeLineRanges,
  filePreviewKind,
  fileQuoteText,
  fileReferenceText,
  mergeLineRanges,
  messageFilePath,
} from '@/features/files/file-lines'

describe('mergeLineRanges', () => {
  it('sorts groups and joins overlapping and adjacent ones', () => {
    expect(
      mergeLineRanges([
        { start: 10, end: 12 },
        { start: 1, end: 3 },
        { start: 4, end: 5 },
        { start: 11, end: 11 },
      ])
    ).toEqual([
      { start: 1, end: 5 },
      { start: 10, end: 12 },
    ])
  })
})

describe('describeLineRanges', () => {
  it('names one line, one group, and several groups', () => {
    expect(describeLineRanges([{ start: 4, end: 4 }])).toBe('Line 4')
    expect(describeLineRanges([{ start: 4, end: 6 }])).toBe('Lines 4–6')
    expect(
      describeLineRanges([
        { start: 4, end: 6 },
        { start: 9, end: 9 },
      ])
    ).toBe('Lines 4–6, 9')
  })
})

describe('message text', () => {
  const ranges = [
    { start: 1, end: 2 },
    { start: 4, end: 4 },
  ]

  it('references each group on its own line', () => {
    expect(fileReferenceText('src/app.ts', ranges)).toBe('src/app.ts:1-2\nsrc/app.ts:4')
  })

  it('quotes the complete lines of each group', () => {
    expect(fileQuoteText('src/app.ts', 'one\r\n  two\r\nthree\r\nfour', ranges)).toBe(
      'src/app.ts:1-2\n```ts\none\n  two\n```\n\nsrc/app.ts:4\n```ts\nfour\n```'
    )
  })

  it('uses a longer fence than the quoted text and no tag without an extension', () => {
    expect(fileQuoteText('.env', '```sh\nls\n```', [{ start: 1, end: 3 }])).toBe(
      '.env:1-3\n````\n```sh\nls\n```\n````'
    )
  })
})

describe('messageFilePath', () => {
  it('keeps thread paths relative and makes worktree paths absolute', () => {
    expect(messageFilePath('src/a.ts', '/repo', '/repo')).toBe('src/a.ts')
    expect(messageFilePath('src/a.ts', '/trees/x/', '/repo')).toBe('/trees/x/src/a.ts')
    expect(messageFilePath('/other/a.ts', '/trees/x', '/repo')).toBe('/other/a.ts')
  })
})

describe('filePreviewKind', () => {
  it('covers Markdown and SVG only', () => {
    expect(filePreviewKind('README.MD')).toBe('markdown')
    expect(filePreviewKind('a/logo.svg')).toBe('svg')
    expect(filePreviewKind('src/app.ts')).toBeUndefined()
    expect(filePreviewKind('index.html')).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown.ts'

describe('renderMarkdown', () => {
  it('returns nothing for blank input', () => {
    expect(renderMarkdown('')).toEqual([])
    expect(renderMarkdown('   \n\n ')).toEqual([])
  })

  it('preserves paragraph boundaries', () => {
    expect(renderMarkdown('first line\nsecond line\n\nnext paragraph')).toEqual([
      { text: 'first line second line' },
      { text: '' },
      { text: 'next paragraph' },
    ])
  })

  it('marks headings bold and removes the hashes', () => {
    expect(renderMarkdown('## Plan')).toEqual([{ text: 'Plan', bold: true }])
  })

  it('turns unordered bullets into a dot', () => {
    expect(renderMarkdown('- one\n* two\n+ three')).toEqual([
      { text: '• one' },
      { text: '• two' },
      { text: '• three' },
    ])
  })

  it('keeps ordered list markers', () => {
    expect(renderMarkdown('1. first\n2) second')).toEqual([
      { text: '1. first' },
      { text: '2) second' },
    ])
  })

  it('strips inline code backticks', () => {
    expect(renderMarkdown('Run `pnpm test` now.')).toEqual([{ text: 'Run pnpm test now.' }])
  })

  it('renders links as label and url', () => {
    expect(renderMarkdown('See [the docs](https://clara.dev/docs).')).toEqual([
      { text: 'See the docs (https://clara.dev/docs).' },
    ])
  })

  it('collapses a link whose label is the url', () => {
    expect(renderMarkdown('[https://clara.dev](https://clara.dev)')).toEqual([
      { text: 'https://clara.dev' },
    ])
  })

  it('strips bold and strikethrough markers', () => {
    expect(renderMarkdown('**important** and ~~gone~~')).toEqual([{ text: 'important and gone' }])
  })

  it('marks fenced code lines dim and leaves their text alone', () => {
    expect(renderMarkdown('```ts\nconst x = `1`\n  keep indent\n```')).toEqual([
      { text: 'const x = `1`', tone: 'dim' },
      { text: '  keep indent', tone: 'dim' },
    ])
  })

  it('marks blockquotes dim and strips the marker', () => {
    expect(renderMarkdown('> a note')).toEqual([{ text: '│ a note', tone: 'dim' }])
  })
})

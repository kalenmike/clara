import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FindHighlightProvider } from '@/components/chat/find-highlight'
import { Markdown } from '@/components/chat/markdown'
import type { FindHighlightRange } from '@/features/chat/markdown-find'

function render(markdown: string) {
  return renderToStaticMarkup(<Markdown>{markdown}</Markdown>)
}

describe('Markdown code blocks', () => {
  it('renders an untagged fence as a pre block with preserved newlines', () => {
    const html = render('```\n+---+\n| a |\n+---+\n```')
    expect(html).toContain('<pre')
    expect(html).toContain('+---+\n| a |\n+---+')
    expect(html).toContain('>text<')
  })

  it('renders a text-tagged fence with its language', () => {
    const html = render('```text\n+---+\n| a |\n+---+\n```')
    expect(html).toContain('<pre')
    expect(html).toContain('>text<')
  })

  it('keeps languages the old regex rejected', () => {
    const html = render('```c++\nint x = 1;\n```')
    expect(html).toContain('<pre')
    expect(html).toContain('>c++<')
  })

  it('keeps inline code inline', () => {
    const html = render('use `pnpm test` here')
    expect(html).not.toContain('<pre')
    expect(html).toContain('pnpm test')
  })
})

describe('Markdown tables', () => {
  it('wraps a table in a scroll container and keeps selection metadata', () => {
    const html = render('| a | b |\n| - | - |\n| 1 | 2 |')
    expect(html).toMatch(/<div class="markdown-table"[^>]*><table/)
    expect(html).toContain('data-md-tag="table"')
  })
})

describe('Markdown line breaks', () => {
  it('keeps single newlines soft by default', () => {
    const html = render('first line\nsecond line')
    expect(html).toContain('first line\nsecond line')
    expect(html).not.toContain('<br')
  })

  it('turns single newlines into breaks when breaks is enabled', () => {
    const html = renderToStaticMarkup(<Markdown breaks>{'first line\nsecond line'}</Markdown>)
    expect(html).toMatch(/first line<br\s*\/?>\s*second line/)
  })
})

describe('Markdown find highlights', () => {
  function renderWithFind(
    markdown: string,
    options: {
      segmentPrefix: string
      ranges: ReadonlyMap<string, readonly FindHighlightRange[]>
      currentMatchID?: string | null
      breaks?: boolean
    }
  ) {
    return renderToStaticMarkup(
      <FindHighlightProvider
        ranges={options.ranges}
        currentMatchID={options.currentMatchID ?? null}
        reveal={null}
      >
        <Markdown breaks={options.breaks} segmentPrefix={options.segmentPrefix}>
          {markdown}
        </Markdown>
      </FindHighlightProvider>
    )
  }

  function range(text: string, query: string, id: string, current = false): FindHighlightRange {
    const start = text.indexOf(query)
    if (start < 0) throw new Error(`missing query ${query}`)
    return { id, start, end: start + query.length, ...(current ? { current: true } : {}) }
  }

  it('marks inline code, formatting, and links through the find plugin', () => {
    const markdown = 'Use `pnpm test` and **bold link** [guide](https://example.com).'
    const text = 'Use pnpm test and bold link guide.'
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      [
        'msg:text:b0',
        [range(text, 'pnpm test', 'code', false), range(text, 'bold link', 'bold', true)],
      ],
    ])

    const html = renderWithFind(markdown, {
      segmentPrefix: 'msg:text',
      ranges,
      currentMatchID: 'bold',
    })

    expect(html).toContain(
      '<mark data-find-match="code" data-find-segment="msg:text:b0" data-find-current="false">pnpm test</mark>'
    )
    expect(html).toContain(
      '<strong><mark data-find-match="bold" data-find-segment="msg:text:b0" data-find-current="true">bold link</mark></strong>'
    )
    expect(html).toContain('data-md-start="0"')
    expect(html.match(/data-md-tag="p"/g)).toHaveLength(1)
  })

  it('highlights fenced code through HighlightedText and keeps copy behavior', () => {
    const code = 'const target = 1'
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      ['msg:text:b0', [range(code, 'target', 'code-hit', true)]],
    ])

    const html = renderWithFind('```ts\nconst target = 1\n```', {
      segmentPrefix: 'msg:text',
      ranges,
      currentMatchID: 'code-hit',
    })

    expect(html).toContain('>ts<')
    expect(html).toContain('Copy code')
    expect(html).toContain('data-md-tag="pre"')
    expect(html).toContain(
      '<code>const <mark data-find-match="code-hit" data-find-segment="msg:text:b0" data-find-current="true">target</mark> = 1</code>'
    )
    expect(html.match(/data-find-segment=/g)).toHaveLength(1)
    expect(html).not.toContain('data-find-segment="msg:text:b0" data-find-segment')
  })

  it('leaves rendering unchanged when no find provider is present', () => {
    const markdown = 'Hello **world** and `code`'
    const plain = render(markdown)
    const prefixed = renderToStaticMarkup(<Markdown segmentPrefix="msg:text">{markdown}</Markdown>)

    expect(prefixed).toBe(plain)
    expect(prefixed).not.toContain('data-find-')
    expect(prefixed).toContain('<strong>world</strong>')
  })

  it('does not highlight markdown without a segment prefix', () => {
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      ['msg:text:b0', [{ id: 'hit', start: 0, end: 5 }]],
    ])
    const html = renderToStaticMarkup(
      <FindHighlightProvider ranges={ranges} currentMatchID="hit" reveal={null}>
        <Markdown>Hello world</Markdown>
      </FindHighlightProvider>
    )

    expect(html).toContain('Hello world')
    expect(html).not.toContain('<mark')
  })

  it('keeps selection metadata on marked blocks', () => {
    const text = 'Title\n\nBody target'
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      ['msg:text:b1', [range('Body target', 'target', 'hit')]],
    ])
    const html = renderWithFind(text, { segmentPrefix: 'msg:text', ranges })

    expect(html).toContain(
      '<mark data-find-match="hit" data-find-segment="msg:text:b1" data-find-current="false">target</mark>'
    )
    expect(html.match(/data-md-tag="p"/g)).toHaveLength(2)
    expect(html.match(/data-md-start=/g)).toHaveLength(2)
    expect(html).not.toContain('data-find-segment="msg:text:b1" data-find-segment')
  })
})

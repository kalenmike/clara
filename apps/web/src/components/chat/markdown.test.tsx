import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { FindHighlightProvider } from '@/components/chat/find-highlight'
import { InlineMarkdown, Markdown } from '@/components/chat/markdown'
import type { FindHighlightRange } from '@/features/chat/markdown-find'
import { buildSpeechPlan } from '@/features/voice-output/speech-plan'

vi.mock('@clara/ui/components/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: ({ children }: { children: ReactNode }) => (
    <span data-slot="tooltip-content">{children}</span>
  ),
}))

function render(markdown: string) {
  return renderToStaticMarkup(<Markdown>{markdown}</Markdown>)
}

const MARK_ATTRS =
  'data-slot="typography-mark" class="rounded-trace bg-muted px-0.5 text-foreground"'

function findMark({
  id,
  segmentID,
  current = false,
  text,
}: {
  id: string
  segmentID?: string
  current?: boolean
  text: string
}) {
  const segment = segmentID ? ` data-find-segment="${segmentID}"` : ''
  return `<mark ${MARK_ATTRS} data-find-match="${id}"${segment} data-find-current="${current ? 'true' : 'false'}">${text}</mark>`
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
    expect(html).toContain('markdown-inline-code')
  })

  it('marks the code block chrome for theming', () => {
    const html = render('```ts\nconst x = 1\n```')
    expect(html).toContain('markdown-code-block')
    expect(html).toContain('data-slot="code-block"')
    expect(html).toContain('data-slot="code-block-header"')
    expect(html).toContain('>ts<')
  })
})

describe('Markdown scope', () => {
  it('wraps block and inline Markdown in the shared scope', () => {
    expect(render('Hello')).toMatch(
      /^<div data-slot="typography-text" data-variant="body" data-tone="default" class="[^"]*text-body[^"]*markdown/
    )

    const inline = renderToStaticMarkup(
      <InlineMarkdown>{'Use **bold** and `code`'}</InlineMarkdown>
    )
    expect(inline).toMatch(/^<span class="markdown markdown-inline">/)
    expect(inline).toContain(
      '<strong data-slot="typography-strong" class="font-semibold">bold</strong>'
    )
    expect(inline).toContain('markdown-inline-code')
  })

  it('accepts a semantic variant override', () => {
    const html = renderToStaticMarkup(<Markdown variant="caption">Hello</Markdown>)
    expect(html).toMatch(
      /^<div data-slot="typography-text" data-variant="caption" data-tone="default" class="[^"]*text-caption[^"]*markdown/
    )
  })
})

describe('Markdown links', () => {
  it('renders external links as new-tab anchors with the full URL in a tooltip', () => {
    const html = render('[guide](https://example.com/docs)')
    expect(html).toContain('href="https://example.com/docs"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noreferrer"')
    expect(html).toContain('data-slot="tooltip-content"')
    expect(html).toContain('>https://example.com/docs<')
  })
})

describe('Markdown tables', () => {
  it('wraps a table in a scroll container and keeps selection metadata', () => {
    const html = render('| a | b |\n| - | - |\n| 1 | 2 |')
    expect(html).toMatch(
      /<div data-slot="table-container" class="[^"]*markdown-table"[^>]*data-md-tag="table"[^>]*><table/
    )
  })
})

describe('Markdown lists', () => {
  it('gives each list item its own source range for selection', () => {
    const html = render('1. one\n2. two\n   - inner')
    expect(html.match(/data-md-tag="li"/g)).toHaveLength(3)
    expect(html).toMatch(/<li[^>]*data-md-start="7"[^>]*data-md-end="24"/)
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

    expect(html).toContain(findMark({ id: 'code', segmentID: 'msg:text:b0', text: 'pnpm test' }))
    expect(html).toContain(
      '<strong data-slot="typography-strong" class="font-semibold">' +
        findMark({ id: 'bold', segmentID: 'msg:text:b0', current: true, text: 'bold link' }) +
        '</strong>'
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
      '<code data-slot="code-block-code" class="font-mono">const ' +
        findMark({ id: 'code-hit', segmentID: 'msg:text:b0', current: true, text: 'target' }) +
        ' = 1</code>'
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
    expect(prefixed).toContain(
      '<strong data-slot="typography-strong" class="font-semibold">world</strong>'
    )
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

  it('wraps speech tokens across inline formatting and coexists with find marks', () => {
    const markdown = 'Hello **wor**ld &amp; `code`'
    const plan = buildSpeechPlan('m1', [{ contentIndex: 0, text: markdown }])
    const findRanges = new Map<string, readonly FindHighlightRange[]>([
      ['msg:text:b0', [{ id: 'hit', start: 6, end: 11 }]],
    ])
    const html = renderToStaticMarkup(
      <FindHighlightProvider ranges={findRanges} currentMatchID="hit" reveal={null}>
        <Markdown segmentPrefix="msg:text" speechPlan={plan} contentIndex={0}>
          {markdown}
        </Markdown>
      </FindHighlightProvider>
    )

    expect(html).toContain(
      '<span data-speech-token="0" data-speech-start="0" data-speech-end="5">Hello</span>'
    )
    const worldSpans = html.match(
      /<span data-speech-token="6" data-speech-start="6" data-speech-end="11">/g
    )
    expect(worldSpans).toHaveLength(2)
    expect(html).toContain(
      '<span data-speech-token="12" data-speech-start="12" data-speech-end="13">&amp;</span>'
    )
    expect(html).toMatch(
      /<code[^>]*><span data-speech-token="14" data-speech-start="14" data-speech-end="18">code<\/span><\/code>/
    )
    expect(html).toContain('data-find-match="hit"')
    expect(html).toMatch(/<mark[^>]*data-find-match="hit"[^>]*>.*data-speech-start="6"/)
  })

  it('does not highlight code blocks replaced by speech placeholders', () => {
    const markdown = 'Before\n\n```ts\nconst x = 1\n```\n\nAfter'
    const plan = buildSpeechPlan('m1', [{ contentIndex: 0, text: markdown }])
    const html = renderToStaticMarkup(
      <Markdown speechPlan={plan} contentIndex={0}>
        {markdown}
      </Markdown>
    )

    expect(html).toContain('const x = 1')
    expect(html.match(/data-speech-token=/g)).toHaveLength(2)
    expect(html).not.toMatch(/<code[^>]*>[^<]*<span data-speech-token/)
  })

  it('keeps selection metadata on marked blocks', () => {
    const text = 'Title\n\nBody target'
    const ranges = new Map<string, readonly FindHighlightRange[]>([
      ['msg:text:b1', [range('Body target', 'target', 'hit')]],
    ])
    const html = renderWithFind(text, { segmentPrefix: 'msg:text', ranges })

    expect(html).toContain(findMark({ id: 'hit', segmentID: 'msg:text:b1', text: 'target' }))
    expect(html.match(/data-md-tag="p"/g)).toHaveLength(2)
    expect(html.match(/data-md-start=/g)).toHaveLength(2)
    expect(html).not.toContain('data-find-segment="msg:text:b1" data-find-segment')
  })
})

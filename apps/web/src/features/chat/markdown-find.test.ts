import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import remarkParse from 'remark-parse'
import remarkBreaks from 'remark-breaks'
import { unified } from 'unified'
import { describe, expect, it } from 'vitest'
import {
  markdownBlockRanges,
  markdownBlockSegmentID,
  markdownCodeBlockSegments,
  projectMarkdown,
  rehypeFindHighlight,
  segmentRanges,
  type FindHighlightRange,
  type FindRangeLookup,
  type HastNode,
} from './markdown-find'

function parseMarkdown(markdown: string, breaks = false): HastNode {
  const processor = unified().use(remarkParse).use(remarkGfm)
  if (breaks) processor.use(remarkBreaks)
  processor.use(remarkRehype)
  return processor.runSync(processor.parse(markdown)) as unknown as HastNode
}

function highlightTree(
  markdown: string,
  lookup: FindRangeLookup,
  options: { currentMatchID?: string | null; breaks?: boolean } = {}
): HastNode {
  const tree = parseMarkdown(markdown, options.breaks)
  rehypeFindHighlight({
    segmentPrefix: 'doc',
    ranges: lookup,
    currentMatchID: options.currentMatchID,
  })(tree)
  return tree
}

function textContent(node: HastNode): string {
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(textContent).join('')
}

type MarkInfo = {
  id: string
  segment: string
  current: string
  text: string
  ancestors: string[]
}

function collectMarks(
  node: HastNode,
  ancestors: string[] = [],
  found: MarkInfo[] = []
): MarkInfo[] {
  if (node.type === 'element' && node.tagName === 'mark') {
    found.push({
      id: String(node.properties?.['data-find-match']),
      segment: String(node.properties?.['data-find-segment']),
      current: String(node.properties?.['data-find-current']),
      text: textContent(node),
      ancestors,
    })
    return found
  }
  const next = node.type === 'element' && node.tagName ? [...ancestors, node.tagName] : ancestors
  for (const child of node.children ?? []) collectMarks(child, next, found)
  return found
}

function findFirstElement(node: HastNode, tagName: string): HastNode | undefined {
  if (node.type === 'element' && node.tagName === tagName) return node
  for (const child of node.children ?? []) {
    const found = findFirstElement(child, tagName)
    if (found) return found
  }
  return undefined
}

function ranges(
  text: string,
  queries: string[],
  idPrefix = 'm',
  currentIndex?: number
): FindHighlightRange[] {
  const result: FindHighlightRange[] = []
  queries.forEach((query, index) => {
    const start = text.indexOf(query)
    if (start < 0) throw new Error(`missing query ${query}`)
    result.push({
      id: `${idPrefix}${index}`,
      start,
      end: start + query.length,
      ...(currentIndex === index ? { current: true } : {}),
    })
  })
  return result.sort((a, b) => a.start - b.start)
}

describe('projectMarkdown', () => {
  it('projects rendered text across headings, formatting, links, lists, and code', () => {
    const markdown = [
      '# Title',
      '',
      'First **bold** and *italic* with `inline` and [link](https://example.com) &amp; more.',
      '',
      '- one',
      '- two',
      '',
      '```ts',
      'const x = 1',
      '```',
    ].join('\n')

    const projection = projectMarkdown(markdown)

    expect(projection.blocks.map((block) => block.tag)).toEqual(['h1', 'p', 'ul', 'pre'])
    expect(projection.blocks.map((block) => block.text)).toEqual([
      'Title',
      'First bold and italic with inline and link & more.',
      'one\ntwo',
      'const x = 1',
    ])
    expect(projection.blocks.map((block) => block.index)).toEqual([0, 1, 2, 3])
    expect(projection.blocks.map((block) => block.code)).toEqual([false, false, false, true])
    expect(projection.text).toBe(projection.blocks.map((block) => block.text).join('\n\n'))
  })

  it('keeps block indices stable across empty blocks and joins non-empty text', () => {
    const projection = projectMarkdown('Alpha\n\n---\n\nBeta')

    expect(projection.blocks.map((block) => block.tag)).toEqual(['p', 'hr', 'p'])
    expect(projection.blocks.map((block) => block.text)).toEqual(['Alpha', '', 'Beta'])
    expect(projection.text).toBe('Alpha\n\nBeta')
  })

  it('treats typed single newlines as line breaks when breaks is enabled', () => {
    const projection = projectMarkdown('first\nsecond', { breaks: true })

    expect(projection.blocks).toHaveLength(1)
    expect(projection.blocks[0]?.text).toBe('first\nsecond')
  })

  it('flattens tables into readable cell text', () => {
    const projection = projectMarkdown('| a | b |\n| - | - |\n| 1 | 2 |')

    expect(projection.blocks[0]?.text).toBe('a\tb\n1\t2')
  })
})

describe('markdownCodeBlockSegments', () => {
  it('returns code blocks with stable block segment ids and display text', () => {
    const markdown = [
      'Intro',
      '',
      '```ts',
      'const answer = 42',
      '```',
      '',
      'Inline `code` stays in its paragraph.',
      '',
      '    indented line',
    ].join('\n')

    const segments = markdownCodeBlockSegments(markdown, {
      segmentPrefix: 'msg-1:text:2',
    })

    expect(segments).toEqual([
      {
        index: 1,
        segmentID: 'msg-1:text:2:b1',
        text: 'const answer = 42',
      },
      {
        index: 3,
        segmentID: 'msg-1:text:2:b3',
        text: 'indented line',
      },
    ])
  })

  it('builds block ids and lookups', () => {
    const lookup: FindRangeLookup = (segmentID) =>
      segmentID === 'msg:b1' ? [{ id: 'm1', start: 0, end: 5, current: true }] : undefined

    expect(markdownBlockSegmentID('msg', 1)).toBe('msg:b1')
    expect(markdownBlockRanges(lookup, 'msg', 1)).toEqual([
      { id: 'm1', start: 0, end: 5, current: true },
    ])
    expect(markdownBlockRanges(lookup, 'msg', 0)).toEqual([])
    expect(segmentRanges(() => undefined, 'anything')).toEqual([])
  })
})

describe('rehypeFindHighlight', () => {
  it('marks inline code, links, formatting boundaries, and decoded entities', () => {
    const markdown = 'Use `pnpm test` and **bold link** [guide](https://example.com) &amp; done.'
    const projection = projectMarkdown(markdown)
    const text = projection.blocks[0]!.text
    expect(text).toBe('Use pnpm test and bold link guide & done.')
    const segmentID = markdownBlockSegmentID('doc', 0)
    const resolved = ranges(text, ['pnpm test', 'bold link guide', '&'])
    const lookup: FindRangeLookup = (id) => (id === segmentID ? resolved : undefined)

    const tree = highlightTree(markdown, (id) => lookup(id), { currentMatchID: 'm1' })
    const marks = collectMarks(tree)

    const codeMarks = marks.filter((mark) => mark.ancestors.includes('code'))
    expect(codeMarks).toEqual([
      {
        id: 'm0',
        segment: 'doc:b0',
        current: 'false',
        text: 'pnpm test',
        ancestors: ['p', 'code'],
      },
    ])

    const boldMarks = marks.filter((mark) => mark.id === 'm1')
    expect(boldMarks.map((mark) => mark.text)).toEqual(['bold link', ' ', 'guide'])
    expect(boldMarks.every((mark) => mark.current === 'true')).toBe(true)
    expect(boldMarks[0]?.ancestors).toEqual(['p', 'strong'])
    expect(boldMarks[1]?.ancestors).toEqual(['p'])
    expect(boldMarks[2]?.ancestors).toEqual(['p', 'a'])

    const entityMarks = marks.filter((mark) => mark.id === 'm2')
    expect(entityMarks).toHaveLength(1)
    expect(entityMarks[0]).toMatchObject({
      text: '&',
      segment: 'doc:b0',
      current: 'false',
      ancestors: ['p'],
    })
  })

  it('maps block indices to separate segment ids', () => {
    const markdown = 'First para\n\nSecond para target'
    const lookup: FindRangeLookup = (segmentID) => {
      if (segmentID !== 'doc:b1') return undefined
      return [{ id: 'hit', start: 12, end: 18 }]
    }

    const tree = highlightTree(markdown, lookup)
    const marks = collectMarks(tree)

    expect(marks).toHaveLength(1)
    expect(marks[0]).toMatchObject({
      id: 'hit',
      segment: 'doc:b1',
      current: 'false',
      text: 'target',
    })
  })

  it('skips code blocks and tags the pre with its segment id', () => {
    const markdown = '```js\nconst target = 1\n```'
    const lookup: FindRangeLookup = (segmentID) =>
      segmentID === 'doc:b0' ? [{ id: 'code-hit', start: 6, end: 12, current: true }] : undefined

    const tree = highlightTree(markdown, lookup)
    const pre = findFirstElement(tree, 'pre')
    const code = findFirstElement(tree, 'code')

    expect(collectMarks(tree)).toEqual([])
    expect(pre?.properties?.['data-find-segment']).toBe('doc:b0')
    expect(code && textContent(code)).toBe('const target = 1\n')
  })

  it('trims overlapping and out-of-range matches without breaking text order', () => {
    const lookup: FindRangeLookup = () => [
      { id: 'late', start: 6, end: 99 },
      { id: 'early', start: -3, end: 4 },
      { id: 'overlap', start: 2, end: 6 },
    ]

    const marks = collectMarks(highlightTree('abcdefghij', lookup))

    expect(marks.map((mark) => ({ id: mark.id, text: mark.text }))).toEqual([
      { id: 'early', text: 'abcd' },
      { id: 'overlap', text: 'ef' },
      { id: 'late', text: 'ghij' },
    ])
  })

  it('works as a react-markdown rehype plugin without DOM access', () => {
    const lookup: FindRangeLookup = (segmentID) =>
      segmentID === 'doc:b0'
        ? [
            { id: 'hello', start: 0, end: 5 },
            { id: 'amp', start: 12, end: 13 },
          ]
        : undefined
    const html = renderToStaticMarkup(
      createElement(
        ReactMarkdown,
        {
          remarkPlugins: [remarkGfm],
          rehypePlugins: [
            [rehypeFindHighlight, { segmentPrefix: 'doc', ranges: lookup, currentMatchID: 'amp' }],
          ],
        },
        'Hello **world** &amp; `code`'
      )
    )

    expect(html).toContain(
      '<mark data-find-match="hello" data-find-segment="doc:b0" data-find-current="false">Hello</mark>'
    )
    expect(html).toContain(
      '<mark data-find-match="amp" data-find-segment="doc:b0" data-find-current="true">&amp;</mark>'
    )
    expect(html).not.toContain('<mark data-find-match="amp" data-find-current="false"')
  })
})

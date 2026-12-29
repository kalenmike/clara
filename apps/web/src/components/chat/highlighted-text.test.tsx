import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HighlightedText, type HighlightRange } from './highlighted-text'

const MARK_ATTRS =
  'data-slot="typography-mark" class="rounded-trace bg-muted px-0.5 text-foreground"'

describe('HighlightedText', () => {
  it('renders plain escaped text when there are no ranges', () => {
    const html = renderToStaticMarkup(<HighlightedText text={'<b>raw</b> & safe'} ranges={[]} />)

    expect(html).toBe('&lt;b&gt;raw&lt;/b&gt; &amp; safe')
    expect(html).not.toContain('<mark')
  })

  it('renders multiple ranges with exact text and data attributes', () => {
    const ranges: HighlightRange[] = [
      { id: 'm1', start: 0, end: 5, current: true },
      { id: 'm2', start: 11, end: 16, current: false },
    ]
    const html = renderToStaticMarkup(
      <HighlightedText text="Alpha beta gamma delta" ranges={ranges} segmentID="msg:text:b0" />
    )

    expect(html).toBe(
      `<mark ${MARK_ATTRS} data-find-match="m1" data-find-segment="msg:text:b0" data-find-current="true">Alpha</mark>` +
        ' beta ' +
        `<mark ${MARK_ATTRS} data-find-match="m2" data-find-segment="msg:text:b0" data-find-current="false">gamma</mark>` +
        ' delta'
    )
  })

  it('handles adjacent and edge-touching ranges without dropping characters', () => {
    const html = renderToStaticMarkup(
      <HighlightedText
        text="abcdef"
        ranges={[
          { id: 'a', start: 0, end: 3 },
          { id: 'b', start: 3, end: 6 },
        ]}
      />
    )

    expect(html).toBe(
      `<mark ${MARK_ATTRS} data-find-match="a" data-find-current="false">abc</mark>` +
        `<mark ${MARK_ATTRS} data-find-match="b" data-find-current="false">def</mark>`
    )
  })

  it('escapes marked text and clips out-of-order ranges without mutating them', () => {
    const ranges: HighlightRange[] = [
      { id: 'late', start: 4, end: 99, current: true },
      { id: 'early', start: -2, end: 2 },
      { id: 'empty', start: 2, end: 2 },
    ]
    const snapshot = structuredClone(ranges)

    const html = renderToStaticMarkup(<HighlightedText text="a < b & c" ranges={ranges} />)

    expect(html).toBe(
      `<mark ${MARK_ATTRS} data-find-match="early" data-find-current="false">a </mark>` +
        '&lt; ' +
        `<mark ${MARK_ATTRS} data-find-match="late" data-find-current="true">b &amp; c</mark>`
    )
    expect(html).not.toContain('data-find-segment')
    expect(ranges).toEqual(snapshot)
  })
})

describe('HighlightedText with syntax tokens', () => {
  it('keeps one mark when a match crosses token edges', () => {
    const html = renderToStaticMarkup(
      <HighlightedText
        text="const value"
        ranges={[{ id: 'm', start: 3, end: 8 }]}
        tokens={[{ start: 0, end: 5, className: 'code-keyword' }]}
      />
    )
    expect(html.match(/<mark/g)).toHaveLength(1)
    expect(html).toContain('<span class="code-keyword">con</span><mark')
    expect(html).toContain('<span class="code-keyword">st</span> va</mark>lue')
  })
})

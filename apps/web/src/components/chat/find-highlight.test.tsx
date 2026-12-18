import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  FindHighlightProvider,
  useFindHighlight,
  useFindReveal,
  useSegmentRanges,
  type FindHighlightValue,
} from '@/components/chat/find-highlight'

const ranges: FindHighlightValue['ranges'] = new Map([
  ['msg-1:text:b0', [{ id: 'm1', start: 0, end: 5, current: true }]],
])

function Probe({ segmentID, prefix }: { segmentID: string; prefix: string }) {
  const highlight = useFindHighlight()
  const segmentRanges = useSegmentRanges(segmentID)
  const revealActive = useFindReveal(prefix)
  return (
    <span
      data-has-context={highlight ? 'yes' : 'no'}
      data-current={highlight?.currentMatchID ?? ''}
      data-ranges={segmentRanges.map((range) => range.id).join(',')}
      data-reveal={revealActive ? 'true' : 'false'}
    />
  )
}

function renderProbe(
  props: {
    segmentID?: string
    prefix?: string
    value?: Partial<FindHighlightValue>
  } = {}
) {
  const probe = (
    <Probe segmentID={props.segmentID ?? 'msg-1:text:b0'} prefix={props.prefix ?? 'msg-1:text'} />
  )
  if (!props.value) return renderToStaticMarkup(probe)
  return renderToStaticMarkup(
    <FindHighlightProvider
      ranges={props.value.ranges ?? ranges}
      currentMatchID={props.value.currentMatchID === undefined ? 'm1' : props.value.currentMatchID}
      reveal={
        props.value.reveal === undefined
          ? { messageID: 'msg-1', matchID: 'm1', segmentID: 'msg-1:text:b0:0-5' }
          : props.value.reveal
      }
    >
      {probe}
    </FindHighlightProvider>
  )
}

describe('find highlight context', () => {
  it('returns no-op values without a provider', () => {
    const html = renderProbe()

    expect(html).toContain('data-has-context="no"')
    expect(html).toContain('data-ranges=""')
    expect(html).toContain('data-reveal="false"')
  })

  it('exposes ranges, current match, and matching reveal prefixes', () => {
    const html = renderProbe({ value: {} })

    expect(html).toContain('data-has-context="yes"')
    expect(html).toContain('data-current="m1"')
    expect(html).toContain('data-ranges="m1"')
    expect(html).toContain('data-reveal="true"')
  })

  it('does not match unrelated reveal prefixes or segments', () => {
    const html = renderProbe({
      segmentID: 'msg-1:text:b1',
      prefix: 'msg-2',
      value: { currentMatchID: null },
    })

    expect(html).toContain('data-current=""')
    expect(html).toContain('data-ranges=""')
    expect(html).toContain('data-reveal="false"')
  })
})

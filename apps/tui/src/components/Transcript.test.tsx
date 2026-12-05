import { render } from 'ink-testing-library'
import { describe, expect, it } from 'vitest'
import type { TranscriptLine } from '../types.ts'
import { Transcript } from './Transcript.tsx'

function line(text: string, tone: TranscriptLine['tone'] = 'assistant'): TranscriptLine {
  return { text, tone }
}

describe('Transcript', () => {
  it('shows the empty state', () => {
    const { lastFrame, unmount } = render(
      <Transcript lines={[]} width={40} maxLines={10} scrollOffset={0} />
    )
    expect(lastFrame()).toContain('No messages yet. Send one below.')
    unmount()
  })

  it('renders the newest lines', () => {
    const { lastFrame, unmount } = render(
      <Transcript
        lines={[line('one'), line('two'), line('three')]}
        width={40}
        maxLines={10}
        scrollOffset={0}
      />
    )
    const frame = lastFrame() ?? ''
    expect(frame).toContain('one')
    expect(frame).toContain('two')
    expect(frame).toContain('three')
    unmount()
  })

  it('windows to maxLines at the tail', () => {
    const { lastFrame, unmount } = render(
      <Transcript
        lines={[
          { text: 'first', tone: 'user', block: true },
          line('second'),
          line('third'),
          line('fourth'),
        ]}
        width={40}
        maxLines={2}
        scrollOffset={0}
      />
    )
    const frame = lastFrame() ?? ''
    expect(frame).toContain('third')
    expect(frame).toContain('fourth')
    expect(frame).not.toContain('second')
    unmount()
  })

  it('scrolls up by the given offset', () => {
    const { lastFrame, unmount } = render(
      <Transcript
        lines={[line('one'), line('two'), line('three'), line('four')]}
        width={40}
        maxLines={2}
        scrollOffset={1}
      />
    )
    const frame = lastFrame() ?? ''
    expect(frame).toContain('two')
    expect(frame).toContain('three')
    expect(frame).not.toContain('four')
    unmount()
  })

  it('insets filled user blocks by one column', () => {
    const { lastFrame, unmount } = render(
      <Transcript
        lines={[{ text: 'hi', tone: 'user', block: true }]}
        width={6}
        maxLines={4}
        scrollOffset={0}
      />
    )
    const frame = lastFrame() ?? ''
    expect(frame).toContain(' hi')
    unmount()
  })

  it('wraps long assistant lines to the terminal width', () => {
    const { lastFrame, unmount } = render(
      <Transcript
        lines={[line('alpha beta gamma delta epsilon')]}
        width={12}
        maxLines={10}
        scrollOffset={0}
      />
    )
    const frame = lastFrame() ?? ''
    expect(frame).toContain('alpha beta')
    expect(frame).toContain('gamma delta')
    expect(frame).toContain('epsilon')
    unmount()
  })
})

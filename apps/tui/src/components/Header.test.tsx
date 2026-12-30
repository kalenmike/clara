import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { Header } from './Header.tsx'
import type { ConnectionView } from '../types.ts'

afterEach(cleanup)

const live: ConnectionView = { status: 'connected', stream: 'live', relay: false }

function frameLines(frame: string): string[] {
  return frame.split('\n')
}

function brandLine(frame: string): string {
  return frameLines(frame).find((line) => line.includes('Clara')) ?? ''
}

describe('Header', () => {
  it('renders the mark, name, transport, version, and notice', () => {
    const { lastFrame } = render(
      <Header
        version="1.2.3"
        width={80}
        connection={live}
        notice={{ tone: 'error', text: 'Connection failed' }}
      />
    )
    const frame = lastFrame() ?? ''
    const brand = brandLine(frame)
    const lines = frameLines(frame)

    expect(frame).toMatch(/[▀▄█]/)
    expect(brand).toContain('Clara · local')
    expect(brand).toContain('Connection failed')
    expect(frame).toContain('v1.2.3')
    expect(lines.indexOf(brand)).toBeLessThan(lines.findIndex((line) => line.includes('v1.2.3')))
  })

  it('treats a live stream as no indicator and keeps the transport beside the name', () => {
    const { lastFrame } = render(
      <Header version="1.2.3" width={80} connection={{ ...live, relay: true }} />
    )
    const brand = brandLine(lastFrame() ?? '')

    expect(brand).toContain('Clara · relay')
    expect(brand).not.toContain('●')
    expect(brand).not.toContain('live')
  })

  it.each(['connecting', 'reconnecting', 'offline'] as const)(
    'shows the %s indicator after the transport',
    (stream) => {
      const { lastFrame } = render(
        <Header version="1.2.3" width={80} connection={{ ...live, stream }} />
      )

      expect(brandLine(lastFrame() ?? '')).toContain(`Clara · local · ● ${stream}`)
    }
  )

  it('shows YOLO after the connection only while it is on', () => {
    const on = render(<Header version="1.2.3" width={80} connection={live} yolo />)
    expect(brandLine(on.lastFrame() ?? '')).toContain('Clara · local · YOLO')
    const off = render(<Header version="1.2.3" width={80} connection={live} />)
    expect(off.lastFrame()).not.toContain('YOLO')
  })

  it('drops the mark on a narrow terminal and uses two rows', () => {
    const { lastFrame } = render(
      <Header
        version="1.2.3"
        width={30}
        connection={live}
        notice={{ tone: 'info', text: 'Paired' }}
      />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('Clara')
    expect(frame).toContain('v1.2.3')
    expect(frame).toContain('local')
    expect(frame).toContain('Paired')
    expect(frame).not.toMatch(/[▀▄█]/)
    expect(frame.trimEnd().split('\n')).toHaveLength(2)
  })

  it('fits a non-live state into a narrow terminal', () => {
    const { lastFrame } = render(
      <Header version="1.2.3" width={30} connection={{ ...live, stream: 'offline' }} />
    )
    const frame = lastFrame() ?? ''

    expect(brandLine(frame)).toContain('Clara · local · ● offline')
    expect(frame).not.toMatch(/[▀▄█]/)
    expect(frame.trimEnd().split('\n')).toHaveLength(2)
  })

  it('uses the reduced mark between 40 and 60 columns', () => {
    const { lastFrame } = render(<Header version="1.2.3" width={50} connection={live} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('Clara')
    expect(frame).toContain('v1.2.3')
    expect(frame).toMatch(/[▀▄█]/)
    expect(frame.trimEnd().split('\n')).toHaveLength(2)
  })

  it('prefixes the version with v and truncates it with headerVersion', () => {
    const { lastFrame } = render(
      <Header
        version="0.9.0-dev+abc1234"
        width={50}
        connection={{ ...live, stream: 'reconnecting' }}
      />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('v0.9.0-dev')
    expect(frame).not.toContain('abc1234')
    expect(frame).toContain('● reconnecting')
  })

  it('keeps the full version and hash on a wide terminal', () => {
    const { lastFrame } = render(
      <Header version="0.9.0-dev+abc1234" width={80} connection={live} />
    )

    expect(lastFrame() ?? '').toContain('v0.9.0-dev+abc1234')
  })

  it('keeps the notice on the first row and the scroll hint on the second', () => {
    const { lastFrame } = render(
      <Header
        version="1.2.3"
        width={80}
        connection={live}
        notice={{ tone: 'info', text: 'Paired' }}
        scrollHint="↑ 12 lines · Esc"
      />
    )
    const frame = lastFrame() ?? ''
    const lines = frameLines(frame)
    const noticeLine = lines.find((line) => line.includes('Paired')) ?? ''
    const hintLine = lines.find((line) => line.includes('↑ 12 lines')) ?? ''

    expect(noticeLine).toContain('Clara · local')
    expect(hintLine).toContain('↑ 12 lines · Esc')
    expect(lines.indexOf(noticeLine)).toBeLessThan(lines.indexOf(hintLine))
  })

  it('shows the scroll hint without a notice', () => {
    const { lastFrame } = render(
      <Header version="1.2.3" width={80} connection={live} scrollHint="↑ 12 lines · Esc" />
    )

    expect(lastFrame() ?? '').toContain('↑ 12 lines · Esc')
  })
})

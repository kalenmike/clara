import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { Header } from './Header.tsx'
import type { ConnectionView } from '../types.ts'

afterEach(cleanup)

const live: ConnectionView = { status: 'connected', stream: 'live', relay: false }

describe('Header', () => {
  it('renders the mark, name, version, transport, live signal, and notice', () => {
    const { lastFrame } = render(
      <Header
        version="1.2.3"
        width={80}
        connection={live}
        notice={{ tone: 'error', text: 'Connection failed' }}
      />
    )
    const lines = (lastFrame() ?? '').split('\n')
    const top = lines.findIndex((line) => line.includes('Clara'))
    const notice = lines.findIndex((line) => line.includes('Connection failed'))

    expect(lines.join('\n')).toContain('1.2.3')
    expect(lines.join('\n')).toContain('local')
    expect(lines.join('\n')).toContain('live')
    expect(lines.join('\n')).toMatch(/[▀▄█]/)
    expect(notice).toBeGreaterThan(top)
  })

  it('keeps the live signal beside the transport on the first row', () => {
    const { lastFrame } = render(
      <Header version="1.2.3" width={80} connection={{ ...live, relay: true }} />
    )
    const top = (lastFrame() ?? '').split('\n').find((line) => line.includes('Clara')) ?? ''

    expect(top).toContain('● live · relay')
  })

  it('keeps a non-live stream state beside the transport', () => {
    const { lastFrame } = render(
      <Header
        version="1.2.3"
        width={80}
        connection={{ ...live, stream: 'reconnecting', relay: true }}
      />
    )
    const top = (lastFrame() ?? '').split('\n').find((line) => line.includes('Clara')) ?? ''

    expect(top).toContain('● reconnecting · relay')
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
    expect(frame).toContain('1.2.3')
    expect(frame).toContain('live')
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

    expect(frame).toContain('offline')
    expect(frame).toContain('local')
    expect(frame).not.toMatch(/[▀▄█]/)
  })

  it('uses the reduced mark between 40 and 60 columns', () => {
    const { lastFrame } = render(<Header version="1.2.3" width={50} connection={live} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('Clara')
    expect(frame).toMatch(/[▀▄█]/)
    expect(frame.trimEnd().split('\n')).toHaveLength(2)
  })

  it('truncates the version with headerVersion', () => {
    const { lastFrame } = render(
      <Header
        version="0.9.0-dev+abc1234"
        width={50}
        connection={{ ...live, stream: 'reconnecting' }}
      />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('0.9.0-dev')
    expect(frame).not.toContain('abc1234')
    expect(frame).toContain('reconnecting')
  })

  it('shows relay when the connection is relayed', () => {
    const { lastFrame } = render(
      <Header version="1.2.3" width={80} connection={{ ...live, relay: true }} />
    )

    expect(lastFrame() ?? '').toContain('relay')
  })

  it('shows the scroll hint when there is no notice', () => {
    const { lastFrame } = render(
      <Header version="1.2.3" width={80} connection={live} scrollHint="↑ 12 lines · Esc" />
    )

    expect(lastFrame() ?? '').toContain('↑ 12 lines · Esc')
  })

  it('prefers the notice over the scroll hint', () => {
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

    expect(frame).toContain('Paired')
    expect(frame).not.toContain('↑ 12 lines')
  })
})

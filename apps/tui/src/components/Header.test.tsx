import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { Header } from './Header.tsx'
import type { ConnectionView } from '../types.ts'

afterEach(cleanup)

const live: ConnectionView = { status: 'connected', stream: 'live', relay: false }

describe('Header', () => {
  it('renders the mark, name, version, and live state on a wide terminal', () => {
    const { lastFrame } = render(<Header version="1.2.3" width={80} connection={live} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('Clara')
    expect(frame).toContain('1.2.3')
    expect(frame).toContain('live')
    expect(frame).toMatch(/[▀▄█]/)
  })

  it('drops the mark on a narrow terminal and keeps one row', () => {
    const { lastFrame } = render(
      <Header version="1.2.3" width={30} connection={{ ...live, stream: 'offline' }} />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('Clara')
    expect(frame).toContain('1.2.3')
    expect(frame).toContain('offline')
    expect(frame).not.toMatch(/[▀▄█]/)
    expect(frame.trimEnd().split('\n')).toHaveLength(1)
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
})

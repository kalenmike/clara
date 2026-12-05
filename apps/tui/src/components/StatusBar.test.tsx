import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { StatusBar } from './StatusBar.tsx'

afterEach(cleanup)

describe('StatusBar', () => {
  it('shows working, a notice, and the hint on two rows', () => {
    const { lastFrame } = render(
      <StatusBar
        busy
        stream="live"
        notice={{ tone: 'error', text: 'Connection failed' }}
        hint="Ctrl+C quit"
        width={80}
      />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('working')
    expect(frame).toContain('Connection failed')
    expect(frame).toContain('Ctrl+C quit')
    expect(frame.trimEnd().split('\n')).toHaveLength(2)
  })

  it('shows the stream state when idle', () => {
    const { lastFrame } = render(<StatusBar busy={false} stream="offline" hint="" width={80} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('offline')
    expect(frame.trimEnd().split('\n')).toHaveLength(1)
  })

  it('renders success and info notices', () => {
    const success = render(
      <StatusBar
        busy={false}
        stream="live"
        notice={{ tone: 'success', text: 'Paired' }}
        hint=""
        width={80}
      />
    )
    expect(success.lastFrame() ?? '').toContain('Paired')
    success.unmount()

    const info = render(
      <StatusBar
        busy={false}
        stream="live"
        notice={{ tone: 'info', text: 'Model switched' }}
        hint=""
        width={80}
      />
    )
    expect(info.lastFrame() ?? '').toContain('Model switched')
  })
})

import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { HintBar } from './HintBar.tsx'

afterEach(cleanup)

describe('HintBar', () => {
  it('renders only the right-aligned help shortcut on one row', () => {
    const { lastFrame } = render(<HintBar width={40} />)
    const frame = lastFrame() ?? ''
    const [line] = frame.split('\n')

    expect(line).toBeDefined()
    expect(line?.endsWith('Alt+H help')).toBe(true)
    expect(line?.startsWith('Alt+H help')).toBe(false)
    expect(frame.trimEnd().split('\n')).toHaveLength(1)
  })
})

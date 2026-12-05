import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { SpaceBar } from './SpaceBar.tsx'
import { TEST_SLOTS } from '../../test/fixtures.ts'
import type { SpaceSlot } from '../types.ts'

afterEach(cleanup)

describe('SpaceBar', () => {
  it('renders five numbered slots with empty brackets for open slots', () => {
    const { lastFrame } = render(<SpaceBar slots={TEST_SLOTS} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('[1]')
    expect(frame).toContain('[2]')
    expect(frame.match(/\[ \]/g)).toHaveLength(3)
    expect(frame).not.toContain('[3]')
  })

  it('always renders five slots even when fewer are provided', () => {
    const { lastFrame } = render(<SpaceBar slots={[]} />)
    const frame = lastFrame() ?? ''

    expect(frame.match(/\[ \]/g)).toHaveLength(5)
  })

  it('renders a filled slot by number regardless of array order', () => {
    const slots: SpaceSlot[] = [
      { index: 4, space: TEST_SLOTS[1]?.space, kind: null, running: 0, active: false },
    ]
    const { lastFrame } = render(<SpaceBar slots={slots} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('[5]')
    expect(frame.match(/\[ \]/g)).toHaveLength(4)
  })
})

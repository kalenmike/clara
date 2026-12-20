import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { PairingScreen } from './PairingScreen.tsx'
import type { PairingScreenProps } from './PairingScreen.tsx'

afterEach(cleanup)

const base: PairingScreenProps = {
  value: '',
  onChange: () => undefined,
  onSubmit: () => undefined,
  onQuit: () => undefined,
  width: 80,
  height: 24,
}

describe('PairingScreen', () => {
  it('shows the mark, instructions, input cursor, and key hints', () => {
    const { lastFrame } = render(<PairingScreen {...base} value="clara1_abc123" />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('Pair this terminal')
    expect(frame).toContain('clara clients pair')
    expect(frame).toContain('clara1_abc123')
    expect(frame).toContain('▌')
    expect(frame).toContain('Enter to pair')
    expect(frame).toContain('Esc to quit')
    expect(frame).toMatch(/[▀▄█]/)
  })

  it('shows a dim placeholder before anything is typed', () => {
    const { lastFrame } = render(<PairingScreen {...base} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('clara1_…')
    expect(frame).toContain('▌')
  })

  it('shows an error line', () => {
    const { lastFrame } = render(
      <PairingScreen {...base} value="clara1_bad" error="That pairing code expired" />
    )

    expect(lastFrame() ?? '').toContain('That pairing code expired')
  })
})

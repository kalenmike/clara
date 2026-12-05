import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { SessionDetails } from './SessionDetails.tsx'

afterEach(cleanup)

describe('SessionDetails', () => {
  it('renders the rule and harness, model, agent, and provider', () => {
    const { lastFrame } = render(
      <SessionDetails
        harness="OpenCode"
        model="DeepSeek v4.1 Flash 1017"
        agent="plan"
        provider="OpenCode Go"
        width={80}
      />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('─')
    expect(frame).toContain('OpenCode · DeepSeek v4.1 Flash 1017 · plan · OpenCode Go')
    expect(frame.trimEnd().split('\n')).toHaveLength(2)
  })

  it('skips missing details', () => {
    const { lastFrame } = render(<SessionDetails harness="OpenCode" width={80} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('OpenCode')
    expect(frame).not.toContain(' · ')
  })

  it('falls back when no harness is known', () => {
    const { lastFrame } = render(<SessionDetails width={80} />)

    expect(lastFrame() ?? '').toContain('No harness')
  })

  it('truncates the details line to the terminal width', () => {
    const { lastFrame } = render(
      <SessionDetails harness="OpenCode" model="A very long model name" width={20} />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('…')
  })
})

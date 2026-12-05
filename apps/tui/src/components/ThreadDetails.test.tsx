import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { ThreadDetails } from './ThreadDetails.tsx'

afterEach(cleanup)

describe('ThreadDetails', () => {
  it('renders the rule and harness, model, agent, and provider', () => {
    const { lastFrame } = render(
      <ThreadDetails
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
    const { lastFrame } = render(<ThreadDetails harness="OpenCode" width={80} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('OpenCode')
    expect(frame).not.toContain(' · ')
  })

  it('falls back when no harness is known', () => {
    const { lastFrame } = render(<ThreadDetails width={80} />)

    expect(lastFrame() ?? '').toContain('No harness')
  })

  it('truncates the details line to the terminal width', () => {
    const { lastFrame } = render(
      <ThreadDetails harness="OpenCode" model="A very long model name" width={20} />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('…')
  })
})

import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { ContextBar, truncateToWidth } from './ContextBar.tsx'
import { TEST_SPACES } from '../../test/fixtures.ts'

afterEach(cleanup)

const space = TEST_SPACES[0]
const project = space?.projects[0]
const location = project?.locations[0]

describe('ContextBar', () => {
  it('names the Space, Project, and session', () => {
    const { lastFrame } = render(
      <ContextBar
        space={space}
        project={project}
        location={location}
        sessionTitle="My New Session Name"
        width={80}
      />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('Clara › Clara › My New Session Name')
  })

  it('falls back when no context is selected', () => {
    const { lastFrame } = render(<ContextBar sessionTitle="" width={80} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('No Space')
    expect(frame).toContain('No project')
    expect(frame).toContain('New thread')
  })

  it('truncates to the terminal width with an ellipsis', () => {
    const { lastFrame } = render(<ContextBar sessionTitle="A very long session name" width={14} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('…')
    expect(frame.trimEnd().split('\n')).toHaveLength(1)
  })

  it('keeps truncateToWidth display-aware', () => {
    expect(truncateToWidth('abcdef', 10)).toBe('abcdef')
    expect(truncateToWidth('abcdef', 4)).toBe('abc…')
    expect(truncateToWidth('abcdef', 0)).toBe('')
  })
})

import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { ContextBar, truncateToWidth } from './ContextBar.tsx'
import { TEST_SPACES } from '../../test/fixtures.ts'

afterEach(cleanup)

const space = TEST_SPACES[0]
const project = space?.projects[0]
const location = project?.locations[0]

describe('ContextBar', () => {
  it('names the Space, Project, and thread', () => {
    const { lastFrame } = render(
      <ContextBar
        space={space}
        project={project}
        location={location}
        threadTitle="My New Thread Name"
        width={80}
      />
    )
    const frame = lastFrame() ?? ''

    expect(frame).toContain('Clara › Clara › My New Thread Name')
  })

  it('falls back when no context is selected', () => {
    const { lastFrame } = render(<ContextBar threadTitle="" width={80} />)
    const frame = lastFrame() ?? ''

    expect(frame).toContain('No Space')
    expect(frame).toContain('No project')
    expect(frame).toContain('New thread')
  })

  it('puts the thread state at the right edge of the breadcrumb row', () => {
    const { lastFrame } = render(
      <ContextBar
        space={space}
        project={project}
        location={location}
        threadTitle="My New Thread Name"
        threadStatus="active"
        width={80}
      />
    )
    const lines = (lastFrame() ?? '').trimEnd().split('\n')

    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('My New Thread Name')
    expect(lines[0]).toContain('● Running')
    expect(lines[0]?.trimEnd().endsWith('● Running')).toBe(true)
  })

  it('leaves room for the thread state when the breadcrumb is long', () => {
    const { lastFrame } = render(
      <ContextBar threadTitle="A very long thread name" threadStatus="review" width={24} />
    )
    const line = (lastFrame() ?? '').trimEnd()

    expect(line).toContain('…')
    expect(line).toContain('● Thread Complete')
  })

  it('truncates to the terminal width with an ellipsis', () => {
    const { lastFrame } = render(<ContextBar threadTitle="A very long thread name" width={14} />)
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

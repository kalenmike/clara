import { cleanup, render } from 'ink-testing-library'
import { afterEach, describe, expect, it } from 'vitest'
import { PermissionPrompt } from './PermissionPrompt.tsx'

afterEach(cleanup)

const request = { id: 'p1', threadID: 't1', action: 'Bash', resources: ['touch a'] }

describe('PermissionPrompt', () => {
  it('shows what always covers', () => {
    const { lastFrame } = render(
      <PermissionPrompt request={{ ...request, save: ['Bash(touch a)'] }} width={80} />
    )
    expect(lastFrame()).toContain('always allow')
    expect(lastFrame()).toContain('Always covers: Bash(touch a)')
  })

  it('hides always when the request cannot be remembered', () => {
    const { lastFrame } = render(
      <PermissionPrompt request={{ ...request, alwaysAvailable: false }} width={80} />
    )
    expect(lastFrame()).not.toContain('always')
    expect(lastFrame()).toContain('allow once')
  })
})

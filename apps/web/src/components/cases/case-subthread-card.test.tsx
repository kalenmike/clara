import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraCaseThread } from '@clara/api-contract'
import { CaseSubthreadCard } from '@/components/cases/case-subthread-card'

function thread(overrides: Partial<ClaraCaseThread> = {}): ClaraCaseThread {
  return {
    harnessID: 'harness-1',
    threadID: 'thread-2',
    role: 'subthread',
    title: 'Write the web tests',
    agent: 'build',
    status: 'active',
    completion: { completed: 1, total: 3, rate: 0.33 },
    todos: [
      { content: 'Draft the list helpers', status: 'completed' },
      { content: 'Draft the detail helpers', status: 'in_progress' },
    ],
    ...overrides,
  }
}

function render(item: ClaraCaseThread) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <CaseSubthreadCard thread={item} spaceID="space-1" />
    </MemoryRouter>
  )
}

describe('CaseSubthreadCard', () => {
  it('shows the subthread title, completion, and chat link', () => {
    const html = render(thread())

    expect(html).toContain('Write the web tests')
    expect(html).toContain('33%')
    expect(html).toContain('href="/s/space-1/t/thread-2"')
    expect(html).toContain('Subthread')
  })

  it('renders a missing plan rate as No plan', () => {
    const html = render(thread({ completion: { completed: 0, total: 0 }, todos: [] }))

    expect(html).toContain('No plan')
    expect(html).not.toContain('0%')
  })
})

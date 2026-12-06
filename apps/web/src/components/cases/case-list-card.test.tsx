import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraCaseSummary } from '@clara/api-contract'
import { CaseListCard } from '@/components/cases/case-list-card'

function summary(overrides: Partial<ClaraCaseSummary> = {}): ClaraCaseSummary {
  return {
    id: 'case-1',
    threadID: 'thread-1',
    harnessID: 'harness-1',
    spaceID: 'space-1',
    projectID: 'project-1',
    title: 'Add case management to Activity',
    status: 'active',
    stage: 'tracking',
    summary: 'The hub now tracks the primary thread as a Case.',
    completion: { completed: 2, total: 4, rate: 0.5 },
    subthreadCount: 2,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  }
}

function render(item: ClaraCaseSummary, projectName?: string) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <CaseListCard item={item} spaceName="Work" projectName={projectName} />
    </MemoryRouter>
  )
}

describe('CaseListCard', () => {
  it('shows the status, summary, completion, subthreads, and linked thread', () => {
    const html = render(summary(), 'Clara')

    expect(html).toContain('Active')
    expect(html).toContain('Add case management to Activity')
    expect(html).toContain('The hub now tracks the primary thread as a Case.')
    expect(html).toContain('50%')
    expect(html).toContain('2 subthreads')
    expect(html).toContain('Work · Clara')
    expect(html).toContain('href="/activity/cases/case-1"')
    expect(html).toContain('href="/s/space-1/t/thread-1"')
    expect(html).not.toContain('harness-1')
  })

  it('shows Not started and hides the thread link for an unlinked draft', () => {
    const html = render(summary({ threadID: undefined, harnessID: undefined }))

    expect(html).toContain('Not started')
    expect(html).not.toContain('harness-1')
    expect(html).not.toContain('/s/space-1/t/thread-1')
  })

  it('renders a missing plan rate as No plan, never 0%', () => {
    const html = render(summary({ completion: { completed: 0, total: 0 } }))

    expect(html).toContain('No plan')
    expect(html).not.toContain('0%')
  })

  it('surfaces a hub summary error without inventing a summary', () => {
    const html = render(summary({ summary: undefined, summaryError: 'Model offline' }))

    expect(html).toContain('Summary unavailable: Model offline')
    expect(html).not.toContain('The hub now tracks the primary thread as a Case.')
  })
})

import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraCaseSummary } from '@clara/api-contract'
import { CaseListCard } from '@/components/cases/case-list-card'

function summary(overrides: Partial<ClaraCaseSummary> = {}): ClaraCaseSummary {
  return {
    id: 'case-1',
    spaceID: 'space-1',
    name: 'Add case management to Activity',
    description: 'Collects the related threads and decisions.',
    createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
    createdAt: 1,
    updatedAt: Date.now() - 60_000,
    explicitThreadCount: 1,
    threadCount: 2,
    logCount: 2,
    ...overrides,
  }
}

function render(item: ClaraCaseSummary) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <CaseListCard item={item} />
    </MemoryRouter>
  )
}

describe('CaseListCard', () => {
  it('shows the name, description, linked thread count, and recent activity', () => {
    const html = render(summary())

    expect(html).toContain('Add case management to Activity')
    expect(html).toContain('Collects the related threads and decisions.')
    expect(html).toContain('2 linked threads')
    expect(html).toContain('2 log entries')
    expect(html).toContain('updated 1 minute ago')
    expect(html).toContain('href="/activity/cases/case-1"')
  })

  it('wraps the whole card in one link to the Case', () => {
    const html = render(summary())

    expect((html.match(/<a\b/g) ?? []).length).toBe(1)
    expect(html).toMatch(
      /<a[^>]*href="\/activity\/cases\/case-1"[^>]*>[\s\S]*Add case management to Activity[\s\S]*Collects the related threads and decisions\.[\s\S]*2 linked threads[\s\S]*2 log entries[\s\S]*<\/a>/
    )
  })

  it('does not render old lifecycle, completion, or summary fields', () => {
    const html = render(summary({ name: 'Case', description: '', threadCount: 0, logCount: 0 }))

    expect(html).not.toContain('No description.')
    expect(html).toContain('0 linked threads')
    expect(html).not.toContain('Active')
    expect(html).not.toContain('Draft')
    expect(html).not.toContain('Closed')
    expect(html).not.toContain('No plan')
    expect(html).not.toContain('subthreads')
  })
})

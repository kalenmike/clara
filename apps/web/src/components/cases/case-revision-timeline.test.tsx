import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraCaseRevision } from '@clara/api-contract'
import { CaseRevisionTimeline } from '@/components/cases/case-revision-timeline'

function revision(overrides: Partial<ClaraCaseRevision> = {}): ClaraCaseRevision {
  return {
    id: 'rev-1',
    kind: 'current',
    schemaVersion: 1,
    summary: 'Current summary',
    state: 'applied',
    createdAt: 1,
    ...overrides,
  }
}

describe('CaseRevisionTimeline', () => {
  it('keeps an invalid raw response in the timeline with its state and error', () => {
    const html = renderToStaticMarkup(
      <CaseRevisionTimeline
        caseID="case-1"
        revisions={[
          revision({
            id: 'invalid',
            summary: '{"broken":',
            state: 'invalid',
            error: 'Invalid JSON',
          }),
        ]}
      />
    )

    expect(html).toContain('broken')
    expect(html).toContain('invalid')
    expect(html).toContain('Invalid JSON')
  })

  it('shows the Case and harness identifiers under the timeline title', () => {
    const html = renderToStaticMarkup(
      <CaseRevisionTimeline caseID="case-1" harnessID="harness-1" revisions={[]} />
    )

    expect(html).toContain('Case case-1')
    expect(html).toContain('Harness harness-1')
    expect(html).toContain('title="Case case-1"')
    expect(html).toContain('title="Harness harness-1"')
  })

  it('omits the harness identifier for an unlinked draft', () => {
    const html = renderToStaticMarkup(<CaseRevisionTimeline caseID="case-1" revisions={[]} />)

    expect(html).toContain('Case case-1')
    expect(html).not.toContain('Harness')
  })
})

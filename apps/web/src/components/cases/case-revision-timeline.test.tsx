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
})

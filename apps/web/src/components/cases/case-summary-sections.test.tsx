import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { CaseSummarySections } from '@/components/cases/case-summary-sections'

function detail(overrides: Partial<ClaraCaseDetail> = {}): ClaraCaseDetail {
  return {
    case: {
      id: 'case-1',
      threadID: 'thread-1',
      harnessID: 'harness-1',
      title: 'Case one',
      status: 'active',
      stage: 'tracking',
      completion: { completed: 1, total: 2, rate: 0.5 },
      subthreadCount: 0,
      createdAt: 1,
      updatedAt: 2,
    },
    request: 'Do the work',
    notes: '',
    revisions: [],
    threads: [],
    steps: [],
    ...overrides,
  }
}

describe('CaseSummarySections', () => {
  it('renders the three hub summaries as Markdown', () => {
    const html = renderToStaticMarkup(
      <CaseSummarySections
        detail={detail({
          case: {
            ...detail().case,
            intentSummary: '**Ship** the Case view',
            summary: 'The list and detail are in place.',
            outcomeSummary: '_Waiting_ for review.',
          },
        })}
      />
    )

    expect(html).toContain('<strong>Ship</strong>')
    expect(html).toContain('The list and detail are in place.')
    expect(html).toContain('<em>Waiting</em>')
  })

  it('shows placeholders when the hub has not written a summary yet', () => {
    const html = renderToStaticMarkup(<CaseSummarySections detail={detail()} />)

    expect(html).toContain('No intent summary yet.')
    expect(html).toContain('No current summary yet.')
    expect(html).toContain('No outcome summary yet.')
  })
})

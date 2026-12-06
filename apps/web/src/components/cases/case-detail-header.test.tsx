import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraCaseDetail, ClaraCaseSummary } from '@clara/api-contract'
import { CaseDetailHeader } from '@/components/cases/case-detail-header'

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
    completion: { completed: 2, total: 4, rate: 0.5 },
    subthreadCount: 2,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  }
}

function detail(overrides: Partial<ClaraCaseSummary> = {}): ClaraCaseDetail {
  return {
    case: summary(overrides),
    request: 'Do the work',
    notes: '',
    revisions: [],
    threads: [],
    steps: [],
  }
}

function render(value: ClaraCaseDetail, onStartThread?: () => void) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <CaseDetailHeader
        detail={value}
        spaceName="Work"
        projectName="Clara"
        onStartThread={onStartThread}
      />
    </MemoryRouter>
  )
}

describe('CaseDetailHeader', () => {
  it('keeps the primary thread link for a linked Case', () => {
    const html = render(detail())

    expect(html).toContain('Open primary thread')
    expect(html).toContain('href="/s/space-1/t/thread-1"')
    expect(html).not.toContain('Start thread')
    expect(html).not.toContain('harness-1')
  })

  it('offers Start thread and Not started for an unlinked draft', () => {
    const html = render(detail({ threadID: undefined, harnessID: undefined }), () => {})

    expect(html).toContain('Start thread')
    expect(html).toContain('Not started')
    expect(html).not.toContain('Open primary thread')
    expect(html).not.toContain('harness-1')
    expect(html).not.toContain('disabled=""')
  })

  it('disables Start thread when no start handler is available', () => {
    const html = render(detail({ threadID: undefined, harnessID: undefined }))

    expect(html).toContain('disabled=""')
  })
})

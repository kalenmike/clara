import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { CaseDetailHeader } from '@/components/cases/case-detail-header'

function detail(overrides: Partial<ClaraCaseDetail['case']> = {}): ClaraCaseDetail {
  return {
    case: {
      id: 'case-1',
      spaceID: 'space-1',
      name: 'Research options',
      description: 'Compare the approaches.',
      createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
      createdAt: 1,
      updatedAt: 2,
      explicitThreadCount: 0,
      threadCount: 0,
      logCount: 0,
      ...overrides,
    },
    threads: [],
    logs: [],
  }
}

function render(value: ClaraCaseDetail) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <CaseDetailHeader detail={value} spaceName="Work" onSave={() => undefined} />
    </MemoryRouter>
  )
}

describe('CaseDetailHeader', () => {
  it('shows editable name and description for an open Case', () => {
    const html = render(detail())

    expect(html).toContain('value="Research options"')
    expect(html).toContain('Compare the approaches.')
    expect(html).toContain('Save changes')
    expect(html).toContain('Saved')
    expect(html).toContain('Human · Owner')
    expect(html).toContain('Work')
  })

  it('renders an archived Case read-only without inputs or save controls', () => {
    const html = render(detail({ archivedAt: 5 }))

    expect(html).toContain('Archived')
    expect(html).toContain('Research options')
    expect(html).toContain('Compare the approaches.')
    expect(html).toContain('Archived Cases are read-only.')
    expect(html).not.toContain('<input')
    expect(html).not.toContain('<textarea')
    expect(html).not.toContain('Save changes')
  })
})

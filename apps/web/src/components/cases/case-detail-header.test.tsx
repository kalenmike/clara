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

function render(value: ClaraCaseDetail, editing = false) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <CaseDetailHeader
        detail={value}
        spaceName="Work"
        editing={editing}
        onSave={() => undefined}
        onCancelEdit={() => undefined}
      />
    </MemoryRouter>
  )
}

describe('CaseDetailHeader', () => {
  it('shows name and description read-only by default for an open Case', () => {
    const html = render(detail())

    expect(html).toContain('Research options')
    expect(html).toContain('Compare the approaches.')
    expect(html).toContain('Human · Owner')
    expect(html).toContain('Work')
    expect(html).not.toContain('<input')
    expect(html).not.toContain('<textarea')
    expect(html).not.toContain('Save')
  })

  it('shows the edit form only when editing', () => {
    const html = render(detail(), true)

    expect(html).toContain('value="Research options"')
    expect(html).toContain('Compare the approaches.')
    expect(html).toContain('<textarea')
    expect(html).toContain('Cancel')
    expect(html).toContain('Save')
  })

  it('renders an archived Case read-only without inputs or edit controls', () => {
    const html = render(detail({ archivedAt: 5 }), true)

    expect(html).toContain('Archived')
    expect(html).toContain('Research options')
    expect(html).toContain('Compare the approaches.')
    expect(html).toContain('Archived Cases are read-only.')
    expect(html).not.toContain('<input')
    expect(html).not.toContain('<textarea')
    expect(html).not.toContain('Save')
  })
})

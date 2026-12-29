import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { CaseActions } from '@/components/cases/case-actions'

vi.mock('@clara/sdk-react', () => ({ useClaraConnection: () => ({ client: null }) }))

vi.mock('@clara/ui/components/dropdown-menu', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    DropdownMenu: Box,
    DropdownMenuTrigger: Box,
    DropdownMenuContent: Box,
    DropdownMenuItem: Box,
    DropdownMenuSeparator: () => <hr />,
  }
})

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

function render(value: ClaraCaseDetail, onEdit?: () => void) {
  const queryClient = new QueryClient()
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <CaseActions detail={value} onDeleted={() => undefined} onEdit={onEdit} />
    </QueryClientProvider>
  )
}

describe('CaseActions', () => {
  it('shows edit, archive, and delete in the Case menu for an open Case', () => {
    const html = render(detail(), () => undefined)

    expect(html).toContain('aria-label="Actions for Research options"')
    expect(html).toContain('Edit details')
    expect(html).toContain('Archive Case')
    expect(html).toContain('Delete Case')
    expect(html).not.toContain('Restore Case')
  })

  it('omits edit when unavailable and shows restore for an archived Case', () => {
    const html = render(detail({ archivedAt: 5 }))

    expect(html).not.toContain('Edit details')
    expect(html).toContain('Restore Case')
    expect(html).not.toContain('Archive Case')
    expect(html).toContain('Delete Case')
  })
})

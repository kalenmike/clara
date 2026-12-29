import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraCaseSummary, ClaraSpace, ClaraThread } from '@clara/api-contract'
import { ThreadCaseLinks, ThreadCases } from '@/components/chat/thread-cases'

const memberships = vi.hoisted(() => [
  {
    id: 'case-1',
    spaceID: 'space-1',
    name: 'Alpha Case',
    description: '',
    createdBy: { kind: 'human' as const, id: 'owner', name: 'Owner' },
    createdAt: 1,
    updatedAt: 2,
    explicitThreadCount: 1,
    threadCount: 1,
    logCount: 0,
  },
  {
    id: 'case/2',
    spaceID: 'space-1',
    name: 'Archived Case',
    description: '',
    createdBy: { kind: 'human' as const, id: 'owner', name: 'Owner' },
    createdAt: 1,
    updatedAt: 1,
    archivedAt: 3,
    explicitThreadCount: 0,
    threadCount: 0,
    logCount: 0,
  },
])

vi.mock('@/features/cases/use-cases', () => ({
  useThreadCases: () => ({ data: memberships, isLoading: false, isError: false }),
  useCases: () => ({ data: { data: [] }, isLoading: false, isError: false }),
  useAddCaseThreads: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useCreateCase: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false }),
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  useSpace: () => ({
    space: { id: 'space-1', name: 'Work', projects: [] } as unknown as ClaraSpace,
    isLoading: false,
  }),
}))

vi.mock('@clara/ui/components/dialog', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Dialog: Box,
    DialogContent: Box,
    DialogDescription: Box,
    DialogFooter: Box,
    DialogHeader: Box,
    DialogTitle: Box,
  }
})

function summary(overrides: Partial<ClaraCaseSummary> = {}): ClaraCaseSummary {
  return {
    id: 'case-1',
    spaceID: 'space-1',
    name: 'Alpha Case',
    description: '',
    createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
    createdAt: 1,
    updatedAt: 2,
    explicitThreadCount: 1,
    threadCount: 1,
    logCount: 0,
    ...overrides,
  }
}

describe('ThreadCaseLinks', () => {
  it('links every Case containing the thread, including archived ones', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ThreadCaseLinks
          cases={[summary(), summary({ id: 'case/2', name: 'Archived', archivedAt: 3 })]}
        />
      </MemoryRouter>
    )

    expect(html).toContain('href="/activity/cases/case-1"')
    expect(html).toContain('Alpha Case')
    expect(html).toContain('href="/activity/cases/case%2F2"')
    expect(html).toContain('(archived)')
  })
})

describe('ThreadCases', () => {
  it('shows all containing Cases and the Add to case action in a thread header', () => {
    const thread = {
      id: 'thread-1',
      harnessID: 'harness-1',
      spaceID: 'space-1',
    } as ClaraThread
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ThreadCases thread={thread} spaceID="space-1" />
      </MemoryRouter>
    )

    expect(html).toContain('Alpha Case')
    expect(html).toContain('Archived Case')
    expect(html).toContain('href="/activity/cases/case-1"')
    expect(html).toContain('href="/activity/cases/case%2F2"')
    expect(html).toContain('aria-label="Add to case"')
  })
})

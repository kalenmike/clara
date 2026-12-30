import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraCaseSummary, ClaraSpace, ClaraThread } from '@clara/api-contract'
import { CasesPanel } from '@/components/layout/cases-panel'

const state = vi.hoisted(() => ({
  data: [] as ClaraCaseSummary[],
  isLoading: false,
  isError: false,
  space: undefined as ClaraSpace | undefined,
}))

vi.mock('@/features/cases/use-cases', () => ({
  useThreadCases: () => ({
    data: state.data,
    isLoading: state.isLoading,
    isError: state.isError,
  }),
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  useSpace: () => ({ space: state.space, isLoading: false }),
}))

const thread = {
  id: 'thread-1',
  harnessID: 'harness-1',
  spaceID: 'space-1',
} as ClaraThread

function summary(overrides: Partial<ClaraCaseSummary> = {}): ClaraCaseSummary {
  return {
    id: 'case-1',
    spaceID: 'space-1',
    name: 'Research options',
    description: 'Compare the viable approaches.',
    createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
    createdAt: 1,
    updatedAt: 2,
    explicitThreadCount: 1,
    threadCount: 2,
    logCount: 3,
    ...overrides,
  }
}

function render(stored: Record<string, string> = {}) {
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => stored[key] ?? null } })
  return renderToStaticMarkup(
    <MemoryRouter>
      <CasesPanel thread={thread} spaceID="space-1" />
    </MemoryRouter>
  )
}

/** The header button whose accessible name is Add to case. */
function addButton(html: string) {
  const button = html
    .match(/<button[^>]*>.*?<\/button>/gs)
    ?.find((markup) => markup.includes('Add to case'))
  expect(button).toBeDefined()
  return button ?? ''
}

describe('CasesPanel', () => {
  beforeEach(() => {
    state.data = []
    state.isLoading = false
    state.isError = false
    state.space = { id: 'space-1', name: 'Work', projects: [] } as unknown as ClaraSpace
  })

  afterEach(() => vi.unstubAllGlobals())

  it('lists every containing Case with its details and archive state', () => {
    state.data = [
      summary(),
      summary({
        id: 'case/2',
        name: 'Archived research',
        archivedAt: 4,
        description: '',
        logCount: 1,
      }),
    ]
    const html = render()

    expect(html).toContain('In 2 Cases')
    expect(html).toContain('href="/activity/cases/case-1"')
    expect(html).toContain('Research options')
    expect(html).toContain('Compare the viable approaches.')
    expect(html).toContain('href="/activity/cases/case%2F2"')
    expect(html).toContain('Archived research')
    expect(html).toContain('No description.')
    expect(html).toContain('Archived')
    expect(html).toContain('1 log entry')
    expect(html).toContain('2 linked threads')
    expect(html).toContain('Add to case')
  })

  it('offers the add action when the thread is in no Cases', () => {
    const html = render()

    expect(html).toContain('No Cases yet')
    expect(html).toContain('Group this thread with related work.')
    expect(addButton(html)).toContain('title="Add to case"')
    expect(addButton(html)).not.toContain('disabled=""')
  })

  it('drops the add button and Case list while collapsed', () => {
    const html = render({ 'clara.sidePanelAccordions': JSON.stringify({ cases: false }) })

    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('Add to case')
  })

  it('explains drafts and reports loading and errors', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => null } })
    const draft = renderToStaticMarkup(
      <MemoryRouter>
        <CasesPanel thread={undefined} spaceID="space-1" />
      </MemoryRouter>
    )
    expect(draft).toContain('Cases are available once this thread exists.')
    expect(addButton(draft)).toContain('disabled=""')

    state.isLoading = true
    expect(render()).toContain('Loading Cases…')

    state.isLoading = false
    state.isError = true
    expect(render()).toContain('Could not load Cases for this thread.')
  })
})

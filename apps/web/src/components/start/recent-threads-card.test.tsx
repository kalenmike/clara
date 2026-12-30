import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraCaseSummary, ClaraSpace, ClaraThread } from '@clara/api-contract'
import type { StartThreadMark } from '@/features/threads/use-start-threads'
import { RecentThreadsCard } from '@/components/start/recent-threads-card'

const state = vi.hoisted(() => ({
  recent: [] as (StartThreadMark & { thread: ClaraThread })[],
  cases: [] as ClaraCaseSummary[],
  outboxCount: 0,
  pending: false,
  isError: false,
}))

vi.mock('@/features/threads/use-start-threads', () => ({
  useStartThreads: () => state,
}))

vi.mock('@/features/cases/use-start-cases', () => ({
  useStartCases: () => ({ cases: state.cases }),
}))

const space = { id: 'space-1' } as ClaraSpace

function renderCard(): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <RecentThreadsCard space={space} />
    </MemoryRouter>
  )
}

describe('RecentThreadsCard', () => {
  it('links recent threads and reports work in progress', () => {
    state.recent = [
      {
        thread: {
          id: 'thread-1',
          title: 'First',
          time: { created: Date.now(), updated: Date.now() },
        } as ClaraThread,
        status: 'active',
        unread: true,
        subagentsRunning: false,
      },
    ]
    state.outboxCount = 2
    state.pending = false
    state.isError = false

    const html = renderCard()

    expect(html).toContain('Recent threads')
    expect(html).toContain('href="/s/space-1/t/thread-1"')
    expect(html).toMatch(/aria-label="Running, unread".*First/)
    expect(html).toContain('2 threads in progress')
  })

  it('shows recent cases above recent threads', () => {
    state.cases = [
      {
        id: 'case-1',
        name: '  ',
        updatedAt: Date.now(),
      } as ClaraCaseSummary,
      {
        id: 'case-2',
        name: 'Release follow-up',
        updatedAt: Date.now(),
      } as ClaraCaseSummary,
    ]
    state.recent = [
      {
        thread: {
          id: 'thread-1',
          title: 'First',
          time: { created: Date.now(), updated: Date.now() },
        } as ClaraThread,
        status: 'active',
        unread: false,
        subagentsRunning: false,
      },
    ]
    state.outboxCount = 0
    state.pending = false
    state.isError = false

    const html = renderCard()

    expect(html).toContain('Recent cases')
    expect(html).toContain('href="/activity/cases/case-1"')
    expect(html).toContain('Untitled case')
    expect(html).toContain('href="/activity/cases/case-2"')
    expect(html).toContain('Release follow-up')
    expect(html.indexOf('Recent cases')).toBeLessThan(html.indexOf('Recent threads'))
  })

  it('hides the empty threads section and keeps the progress line', () => {
    state.recent = []
    state.cases = []
    state.outboxCount = 0
    state.pending = false
    state.isError = false

    const html = renderCard()

    expect(html).not.toContain('Recent cases')
    expect(html).not.toContain('Recent threads')
    expect(html).not.toContain('No recent threads yet.')
    expect(html).toContain('No threads in progress.')
  })

  it('keeps the threads header while loading or when loading failed', () => {
    state.recent = []
    state.cases = []
    state.outboxCount = 0
    state.pending = true
    state.isError = false

    const loadingHtml = renderCard()

    expect(loadingHtml).toContain('Recent threads')
    expect(loadingHtml).toContain('Loading recent threads…')
    expect(loadingHtml).toContain('No threads in progress.')

    state.pending = false
    state.isError = true

    const errorHtml = renderCard()

    expect(errorHtml).toContain('Recent threads')
    expect(errorHtml).toContain('Could not load recent threads.')
    expect(errorHtml).toContain('No threads in progress.')
  })
})

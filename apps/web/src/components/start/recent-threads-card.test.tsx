import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraSpace, ClaraThread } from '@clara/api-contract'
import type { StartThreadMark } from '@/features/threads/use-start-threads'
import { RecentThreadsCard } from '@/components/start/recent-threads-card'

const state = vi.hoisted(() => ({
  recent: [] as (StartThreadMark & { thread: ClaraThread })[],
  outboxCount: 0,
  pending: false,
  isError: false,
}))

vi.mock('@/features/threads/use-start-threads', () => ({
  useStartThreads: () => state,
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

  it('shows the empty and idle state', () => {
    state.recent = []
    state.outboxCount = 0
    state.pending = false
    state.isError = false

    const html = renderCard()

    expect(html).toContain('No recent threads yet.')
    expect(html).toContain('No threads in progress.')
  })
})

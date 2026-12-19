import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraHistoryThread } from '@clara/api-contract'
import { HistoryThreadCard } from '@/components/history/history-thread-card'

function historyThread(overrides: Partial<ClaraHistoryThread> = {}): ClaraHistoryThread {
  return {
    threadID: 'thread-1',
    title: 'Planning notes',
    spaceID: 'space-1',
    projectID: 'project-1',
    status: 'ready',
    createdAt: 1,
    updatedAt: 2,
    messageCount: 2,
    latestMessage: { preview: 'finished the plan', author: 'build' },
    ...overrides,
  }
}

function render(
  thread: ClaraHistoryThread,
  href = '/s/space-1/t/thread-1',
  spaceName?: string
): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <HistoryThreadCard thread={thread} href={href} spaceName={spaceName} />
    </MemoryRouter>
  )
}

describe('HistoryThreadCard', () => {
  it('shows the saved title, status, update details, preview, and chat link', () => {
    const html = render(historyThread(), '/s/space-1/t/thread-1', 'Work')

    expect(html).toContain('Planning notes')
    expect(html).toContain('Saved')
    expect(html).toContain('Updated ')
    expect(html).toContain('2 messages')
    expect(html).toContain('finished the plan')
    expect(html).toContain('build:')
    expect(html).toContain('· Work')
    expect(html).toContain('href="/s/space-1/t/thread-1"')
  })

  it('falls back to an untitled label and explains a pending import', () => {
    const html = render(
      historyThread({
        title: undefined,
        status: 'pending',
        messageCount: 0,
        latestMessage: undefined,
      })
    )

    expect(html).toContain('Untitled thread')
    expect(html).toContain('Importing')
    expect(html).toContain('Waiting for the hub to capture this thread.')
  })

  it('surfaces an incomplete capture error or gap', () => {
    const withError = render(
      historyThread({ status: 'incomplete', lastError: 'The log file is corrupt.' })
    )
    expect(withError).toContain('Incomplete')
    expect(withError).toContain('The log file is corrupt.')

    const withGap = render(
      historyThread({ status: 'incomplete', lastError: undefined, gap: 'snapshot_truncated' })
    )
    expect(withGap).toContain('Gap: snapshot_truncated')
  })
})

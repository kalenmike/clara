import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ThreadFindBar } from '@/components/chat/thread-find-bar'

function render(overrides: Partial<Parameters<typeof ThreadFindBar>[0]> = {}) {
  return renderToStaticMarkup(
    <ThreadFindBar
      query="needle"
      onQueryChange={vi.fn()}
      matchCount={3}
      currentIndex={1}
      status="complete"
      focusRequest={0}
      onPrevious={vi.fn()}
      onNext={vi.fn()}
      onClose={vi.fn()}
      {...overrides}
    />
  )
}

describe('ThreadFindBar', () => {
  it('shows the position of the active match and navigation controls', () => {
    const html = render()
    expect(html).toContain('2 of 3')
    expect(html).toContain('aria-label="Find in thread"')
    expect(html).toContain('>Previous match</span>')
    expect(html).toContain('>Next match</span>')
  })

  it('shows no matches with navigation disabled', () => {
    const html = render({ matchCount: 0, currentIndex: -1 })
    expect(html).toContain('No matches')
    expect((html.match(/disabled=""/g) ?? []).length).toBe(2)
  })

  it('distinguishes searching history from a final empty result', () => {
    const html = render({ matchCount: 0, currentIndex: -1, status: 'searching' })
    expect(html).toContain('Searching earlier messages…')
    expect(html).not.toContain('No matches')
    expect(html).toContain('aria-busy="true"')
  })

  it('shows partial results and Retry after a history failure', () => {
    const html = render({ status: 'failed', onRetry: vi.fn() })
    expect(html).toContain('3 found in loaded messages')
    expect(html).toContain('Retry')
  })

  it('does not flash zero of N before the active match is chosen', () => {
    const html = render({ matchCount: 3, currentIndex: -1 })
    expect(html).toContain('3 matches')
    expect(html).not.toContain('0 of 3')
  })

  it('hides the status line while the query is empty', () => {
    const html = render({ query: '', matchCount: 0, currentIndex: -1, status: 'idle' })
    expect(html).not.toContain('role="status"')
  })

  it('offers the starred filter only when the thread has stars', () => {
    expect(render()).not.toContain('Show starred messages only')
    const off = render({ onToggleStarred: vi.fn() })
    expect(off).toContain('aria-label="Show starred messages only"')
    expect(off).toContain('aria-pressed="false"')
    const on = render({ onToggleStarred: vi.fn(), starredOnly: true })
    expect(on).toContain('aria-pressed="true"')
    expect(on).toContain('title="Show all messages"')
  })

  it('reports starred messages loading without a query, then stays quiet', () => {
    const view = { query: '', matchCount: 0, currentIndex: -1, starredOnly: true }
    expect(render({ ...view, status: 'searching' })).toContain('Loading starred messages…')
    expect(render({ ...view, status: 'complete' })).not.toContain('role="status"')
    const failed = render({ ...view, status: 'failed', onRetry: vi.fn() })
    expect(failed).toContain('Couldn’t load earlier starred messages')
    expect(failed).toContain('Retry')
  })
})

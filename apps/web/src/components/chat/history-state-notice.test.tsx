import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessagesHistory } from '@clara/api-contract'
import {
  HistoryConversationFallback,
  HistoryStateNotice,
} from '@/components/chat/history-state-notice'

function history(overrides: Partial<ClaraThreadMessagesHistory> = {}): ClaraThreadMessagesHistory {
  return { source: 'log', status: 'ready', ...overrides }
}

describe('HistoryConversationFallback', () => {
  it('shows an importing state instead of an ordinary empty conversation', () => {
    const html = renderToStaticMarkup(
      <HistoryConversationFallback
        history={history({ status: 'pending' })}
        refreshing={false}
        onRefresh={() => {}}
      />
    )

    expect(html).toContain('Importing saved history')
    expect(html).toContain('Refresh')
    expect(html).not.toContain('No messages')
    expect(html).not.toContain('New message')
  })

  it('shows the incomplete state with its gap and error detail', () => {
    const html = renderToStaticMarkup(
      <HistoryConversationFallback
        history={history({
          status: 'incomplete',
          gap: 'snapshot_truncated',
          lastError: 'The hub snapshot was truncated.',
        })}
        refreshing={false}
        onRefresh={() => {}}
      />
    )

    expect(html).toContain('Saved history is incomplete')
    expect(html).toContain('Gap: snapshot_truncated')
    expect(html).toContain('The hub snapshot was truncated.')
    expect(html).not.toContain('No messages')
  })
})

describe('HistoryStateNotice', () => {
  it('shows a compact incomplete notice with refresh feedback', () => {
    const html = renderToStaticMarkup(
      <HistoryStateNotice
        history={history({
          status: 'incomplete',
          gap: 'snapshot_truncated',
          lastError: 'The hub snapshot was truncated.',
        })}
        refreshing
        onRefresh={() => {}}
      />
    )

    expect(html).toContain('Saved history is incomplete')
    expect(html).toContain('Gap: snapshot_truncated')
    expect(html).toContain('The hub snapshot was truncated.')
    expect(html).toContain('Checking…')
  })

  it('renders nothing for a healthy ready capture', () => {
    expect(
      renderToStaticMarkup(
        <HistoryStateNotice history={history()} refreshing={false} onRefresh={() => {}} />
      )
    ).toBe('')
  })
})

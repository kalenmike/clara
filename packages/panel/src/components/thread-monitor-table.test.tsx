import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PanelThread } from '@clara/shared-types'
import { PeekProvider } from '../lib/peek-context.tsx'
import { ThreadMonitorTable } from './thread-monitor-table.tsx'

const thread: PanelThread = {
  id: 'thread-1',
  harnessID: 'harness-1',
  harnessLabel: 'OpenCode',
  harnessKind: 'opencode',
  title: 'Fix the relay',
  directory: '/work/app',
  state: 'running',
  archived: false,
  snoozed: false,
  automation: false,
  createdAt: '2026-12-30T00:00:00.000Z',
  updatedAt: '2026-12-30T00:00:00.000Z',
}

describe('ThreadMonitorTable', () => {
  it('expands a row from a focusable button', () => {
    const html = renderToStaticMarkup(
      <PeekProvider secrets={[]}>
        <ThreadMonitorTable
          threads={[thread]}
          now={Date.parse('2026-12-30T01:00:00.000Z')}
          empty="None"
        />
      </PeekProvider>
    )

    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>.*Fix the relay.*<\/button>/)
  })
})

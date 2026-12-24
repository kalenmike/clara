import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { ThreadInfoDock } from '@/components/layout/thread-info-dock'

vi.mock('@/components/layout/thread-info-panel', () => ({
  ThreadInfoPanel: () => <div>Thread info content</div>,
}))

vi.mock('@/features/chat/use-context-usage', () => ({
  useContextUsage: () => ({ percent: 42 }),
}))

vi.mock('@/features/cost/use-thread-cost', () => ({
  useThreadCost: () => ({ value: 1.24, estimated: false }),
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'harness-1',
  location: { directory: '/work/repo' },
  time: { created: 0, updated: 0 },
} as ClaraThread

const SNAPSHOT: ChatSnapshot = {
  messages: [],
  sent: [],
  status: { type: 'idle' },
  cost: 0,
  revision: 0,
  historyRevision: 0,
  hasOlder: false,
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ThreadInfoDock', () => {
  it('renders an open Thread info accordion by default', () => {
    const html = renderToStaticMarkup(<ThreadInfoDock thread={THREAD} snapshot={SNAPSHOT} />)

    expect(html).toContain('aria-label="Thread info"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Thread info</span>')
    expect(html).toContain('Thread info content')
    expect(html).not.toContain('42%')
  })

  it('respects a stored closed state', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) =>
          key === 'clara.sidePanelAccordions' ? JSON.stringify({ threadInfo: false }) : null,
      },
    })
    const html = renderToStaticMarkup(<ThreadInfoDock thread={THREAD} snapshot={SNAPSHOT} />)

    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('Thread info content')
    expect(html).toContain('42% · $1.24')
  })

  it('renders its content without an inner height cap or scroll container', () => {
    const html = renderToStaticMarkup(<ThreadInfoDock thread={THREAD} snapshot={SNAPSHOT} />)

    expect(html).not.toContain('max-h-')
    expect(html).not.toContain('overflow-y-auto')
  })
})

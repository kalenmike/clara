import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { SidebarThreadCard } from '@/components/layout/sidebar-thread-card'
import type { ThreadStatusKind } from '@/features/threads/thread-status'

vi.mock('@clara/ui/components/hover-card', () => ({
  HoverCardContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock('@/features/catalog/use-catalog', () => ({
  useModels: () => ({ data: [] }),
  useProviders: () => ({ data: [] }),
}))

vi.mock('@/features/git/use-git', () => ({
  useGitInfo: () => ({ data: undefined, isPending: false }),
}))

vi.mock('@/features/threads/use-threads', () => ({
  useArchiveThread: () => ({ isPending: false, mutate: vi.fn() }),
  useReopenThread: () => ({ isPending: false, mutate: vi.fn() }),
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'harness-1',
  cost: 0,
  location: { directory: '/work/doggyfood' },
  time: { created: 0, updated: 0 },
} as ClaraThread

function render(status: ThreadStatusKind, unread = false) {
  return renderToStaticMarkup(<SidebarThreadCard thread={THREAD} status={status} unread={unread} />)
}

describe('SidebarThreadCard', () => {
  it('names the thread state under the title', () => {
    const html = render('review')

    expect(html).toContain('Thread Complete')
    expect(html).toContain('aria-label="Thread Complete"')
  })

  it('fills the mark and names unread state', () => {
    const html = render('review', true)

    expect(html).toContain('aria-label="Thread Complete, unread"')
    expect(html).toContain('bg-current')
  })
})

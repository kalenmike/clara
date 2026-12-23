import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { SidebarThreadCard } from '@/components/layout/sidebar-thread-card'
import type { ThreadStatusKind } from '@/features/threads/thread-status'

const git = vi.hoisted(() => ({
  data: undefined as { branch: { current?: string } } | undefined,
  isPending: false,
}))

vi.mock('@clara/ui/components/hover-card', () => ({
  HoverCardContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock('@/features/catalog/use-catalog', () => ({
  useModels: () => ({ data: [] }),
  useProviders: () => ({ data: [] }),
}))

vi.mock('@/features/git/use-git', () => ({
  useGitInfo: () => git,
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
  beforeEach(() => {
    git.data = undefined
    git.isPending = false
  })

  it('shows the active branch in the hover preview', () => {
    git.data = { branch: { current: 'relay-split' } }

    const html = render('idle')

    expect(html).toContain('Branch')
    expect(html).toContain('relay-split')
  })

  it('hides the branch row when the directory has no branch', () => {
    const html = render('idle')

    expect(html).not.toContain('Branch')
  })

  it('marks the branch row while it loads', () => {
    git.isPending = true

    const html = render('idle')

    expect(html).toContain('Branch')
    expect(html).toContain('Loading…')
  })

  it('names the worktree a thread works in without moving to it', () => {
    const html = renderToStaticMarkup(
      <SidebarThreadCard
        thread={{ ...THREAD, worktree: { directory: '/work/repo-worktrees/fix-login' } }}
        status="idle"
      />
    )

    expect(html).toContain('Worktree')
    expect(html).toContain('fix-login')
  })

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

  it('marks a saved hub row as a saved source', () => {
    const html = renderToStaticMarkup(
      <SidebarThreadCard
        thread={{ ...THREAD, saved: true, history: { source: 'log', status: 'ready' } }}
        status="idle"
      />
    )

    expect(html).toContain('Saved on this hub')
  })
})

import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraSession } from '@clara/api-contract'
import { SidebarSessionCard } from '@/components/layout/sidebar-session-card'
import type { SessionStatusKind } from '@/features/sessions/session-status'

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

vi.mock('@/features/sessions/use-sessions', () => ({
  useArchiveSession: () => ({ isPending: false, mutate: vi.fn() }),
  useReopenSession: () => ({ isPending: false, mutate: vi.fn() }),
}))

vi.mock('@/features/sessions/use-wording', () => ({
  useSessionWording: () => ({
    singular: 'Brief',
    lowerSingular: 'brief',
  }),
}))

const SESSION = {
  id: 'session-1',
  harnessID: 'harness-1',
  cost: 0,
  location: { directory: '/work/doggyfood' },
  time: { created: 0, updated: 0 },
} as ClaraSession

function render(status: SessionStatusKind, unread = false) {
  return renderToStaticMarkup(
    <SidebarSessionCard session={SESSION} status={status} unread={unread} />
  )
}

describe('SidebarSessionCard', () => {
  it('names the session state under the title', () => {
    const html = render('review')

    expect(html).toContain('Brief Complete')
    expect(html).toContain('aria-label="Brief Complete"')
  })

  it('fills the mark and names unread state', () => {
    const html = render('review', true)

    expect(html).toContain('aria-label="Brief Complete, unread"')
    expect(html).toContain('bg-current')
  })
})

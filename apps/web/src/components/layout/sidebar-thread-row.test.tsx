import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { SidebarThreadRow } from '@/components/layout/sidebar-thread-row'

vi.mock('@/features/threads/use-threads', () => ({
  useReopenThread: () => ({ isPending: false, mutate: vi.fn() }),
}))

vi.mock('@/features/threads/use-archive-threads', () => ({
  useArchiveThreads: () => ({ mutate: vi.fn() }),
}))

vi.mock('@/features/threads/use-archive-check', () => ({
  useArchiveCheck: () => () => Promise.resolve([]),
}))

vi.mock('@clara/ui/components/hover-card', () => ({
  HoverCard: ({ children }: { children: ReactNode }) => children,
  HoverCardContent: () => null,
  HoverCardTrigger: ({ children }: { children: ReactNode }) => (
    <span data-hover-trigger="">{children}</span>
  ),
}))

const THREAD = {
  id: 'thread-1',
  harnessProjectID: 'harness-project-1',
  spaceID: 'space-1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: Date.now(), updated: Date.now() },
  location: { directory: '/work/doggyfood' },
} as ClaraThread

function render({
  projectLabel,
  thread = THREAD,
  supportsHover = false,
  dimmed = false,
  selected = false,
  swipeOpen = false,
  infoOpen = false,
  waiting = false,
}: {
  projectLabel?: string
  thread?: ClaraThread
  supportsHover?: boolean
  dimmed?: boolean
  selected?: boolean
  swipeOpen?: boolean
  infoOpen?: boolean
  waiting?: boolean
} = {}) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SidebarThreadRow
        thread={thread}
        spaceID="space-1"
        selected={selected}
        bulkSelected={false}
        status="idle"
        waiting={waiting}
        unread={false}
        canMarkUnread={false}
        onSelect={vi.fn()}
        onExtend={vi.fn()}
        onContextTarget={vi.fn()}
        contextTargets={[{ thread }]}
        onRequestAction={vi.fn()}
        onRequestDelete={vi.fn()}
        projectLabel={projectLabel}
        supportsHover={supportsHover}
        dimmed={dimmed}
        docked
        swipeOpen={swipeOpen}
        onSwipeOpenChange={vi.fn()}
        infoOpen={infoOpen}
        onInfoOpenChange={vi.fn()}
      />
    </MemoryRouter>
  )
}

describe('SidebarThreadRow', () => {
  it('renders the thread title in the caption variant', () => {
    const html = render({ thread: { ...THREAD, title: 'Small title' } })

    expect(html).toMatch(/data-variant="caption"[^>]*>Small title</)
  })

  it('shows the project label and relative time in order', () => {
    const html = render({ projectLabel: 'doggyfood' })

    expect(html).toContain('doggyfood')
    expect(html.split('·')).toHaveLength(2)
    expect(html).toContain('>now<')
    expect(html.indexOf('doggyfood')).toBeLessThan(html.indexOf('>now<'))
  })

  it('hides the label and separator when no project is known', () => {
    const html = render()

    expect(html).not.toContain('doggyfood')
    expect(html).not.toContain('·')
    expect(html).toContain('>now<')
  })

  it('leaves the thread mode to the info card', () => {
    for (const [kind, label] of [
      ['plan', 'Plan'],
      ['act', 'Act'],
      ['custom', 'Auto'],
    ] as const) {
      const html = render({
        projectLabel: 'doggyfood',
        thread: {
          ...THREAD,
          mode: { kind, label, optionID: kind, planAvailable: true },
        } as ClaraThread,
      })

      expect(html).not.toContain(`${label} mode`)
    }
  })

  it('shortens the update time to match folded messages', () => {
    const updated = Date.now() - 2 * 24 * 60 * 60_000
    const html = render({ thread: { ...THREAD, time: { created: updated, updated } } })

    expect(html).toContain('>2d<')
  })

  it('marks a hub-saved offline row without inventing running state', () => {
    const saved = {
      ...THREAD,
      title: 'Recovered plan',
      saved: true,
      history: { source: 'log', status: 'ready' },
    } as ClaraThread
    const html = render({ thread: saved })

    expect(html).toContain('Recovered plan')
    expect(html).toContain('Saved')
    expect(html).toContain('title="Saved on this hub"')
  })

  it('puts the status details button beside the link, not inside it', () => {
    const html = render()

    expect(html).toContain('aria-label="Thread details"')
    expect(html).toContain('aria-expanded="false"')
    expect(html.indexOf('</a>')).toBeLessThan(html.indexOf('aria-label="Thread details"'))
  })

  it('opens the hover card from the status button only', () => {
    expect(render()).not.toContain('data-hover-trigger')

    const html = render({ supportsHover: true })
    expect(html.match(/data-hover-trigger/g)).toHaveLength(1)
    expect(html).toMatch(/data-hover-trigger=""><button[^>]*aria-label="Thread details"/)
  })

  it('marks the details button expanded while the tapped card is open', () => {
    const html = render({ infoOpen: true })

    expect(html).toContain('aria-expanded="true"')
  })

  it('keeps the swipe action hidden and untabbable until the row is revealed', () => {
    const closed = render()
    expect(closed).toContain('aria-label="Archive thread: Untitled thread"')
    expect(closed).toContain('aria-hidden="true" tabindex="-1"')
    expect(closed).toContain('translate3d(0rem, 0, 0)')

    const open = render({ swipeOpen: true })
    expect(open).toContain('aria-label="Archive thread: Untitled thread"')
    expect(open).not.toContain('aria-hidden="true" tabindex="-1"')
    expect(open).toContain('translate3d(-4.5rem, 0, 0)')
  })

  it('offers quick archive beside the link on hover devices only', () => {
    expect(render()).not.toContain('aria-label="Archive thread"')

    const html = render({ supportsHover: true })
    expect(html).toContain('aria-label="Archive thread"')
    expect(html.indexOf('</a>')).toBeLessThan(html.indexOf('aria-label="Archive thread"'))
  })

  it('dims the text but not the status icon, and restores full contrast when selected', () => {
    const dimmed = render({ dimmed: true })
    expect(dimmed.match(/opacity-55/g)).toHaveLength(2)
    expect(dimmed).toContain('group-hover/thread:opacity-100')

    const selected = render({ dimmed: true, selected: true })
    expect(selected).not.toContain('opacity-55')
    expect(selected.match(/ opacity-100/g)).toHaveLength(2)
  })

  it('offers to reopen an archived thread', () => {
    const archived = { ...THREAD, time: { ...THREAD.time, archived: Date.now() } } as ClaraThread
    const html = render({ thread: archived, supportsHover: true })

    expect(html).toContain('aria-label="Reopen thread"')
    expect(html).not.toContain('aria-label="Archive thread"')
    expect(html).toContain('aria-label="Reopen thread: Untitled thread"')
    expect(html).toContain('>Reopen<')
  })

  it('pulses the thread mark while the thread waits on work beneath it', () => {
    expect(render()).not.toContain('animate-pulse')
    expect(render({ waiting: true })).toContain('animate-pulse')
  })
})

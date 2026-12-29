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

const THREAD = {
  id: 'thread-1',
  harnessProjectID: 'harness-project-1',
  spaceID: 'space-1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: Date.now(), updated: Date.now() },
  location: { directory: '/work/doggyfood' },
} as ClaraThread

function render(
  projectLabel?: string,
  thread: ClaraThread = THREAD,
  supportsHover = false,
  dimmed = false,
  selected = false
) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SidebarThreadRow
        thread={thread}
        spaceID="space-1"
        selected={selected}
        bulkSelected={false}
        status="idle"
        unread={false}
        canMarkUnread={false}
        onSelect={vi.fn()}
        onExtend={vi.fn()}
        onContextTarget={vi.fn()}
        contextThreads={[thread]}
        onRequestAction={vi.fn()}
        onRequestDelete={vi.fn()}
        projectLabel={projectLabel}
        supportsHover={supportsHover}
        dimmed={dimmed}
      />
    </MemoryRouter>
  )
}

describe('SidebarThreadRow', () => {
  it('shows the project label and relative time in order', () => {
    const html = render('doggyfood')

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

  it('leaves the thread mode to the hover card', () => {
    for (const [kind, label] of [
      ['plan', 'Plan'],
      ['act', 'Act'],
      ['custom', 'Auto'],
    ] as const) {
      const html = render('doggyfood', {
        ...THREAD,
        mode: { kind, label, optionID: kind, planAvailable: true },
      } as ClaraThread)

      expect(html).not.toContain(`${label} mode`)
    }
  })

  it('shortens the update time to match folded messages', () => {
    const updated = Date.now() - 2 * 24 * 60 * 60_000
    const html = render(undefined, { ...THREAD, time: { created: updated, updated } })

    expect(html).toContain('>2d<')
  })

  it('marks a hub-saved offline row without inventing running state', () => {
    const saved = {
      ...THREAD,
      title: 'Recovered plan',
      saved: true,
      history: { source: 'log', status: 'ready' },
    } as ClaraThread
    const html = render(undefined, saved)

    expect(html).toContain('Recovered plan')
    expect(html).toContain('Saved')
    expect(html).toContain('title="Saved on this hub"')
  })

  it('offers quick archive beside the link on hover devices only', () => {
    expect(render()).not.toContain('Archive thread')

    const html = render(undefined, THREAD, true)
    expect(html).toContain('aria-label="Archive thread"')
    expect(html.indexOf('</a>')).toBeLessThan(html.indexOf('<button'))
  })

  it('dims the text but not the status icon, and restores full contrast when selected', () => {
    const dimmed = render(undefined, THREAD, false, true)
    expect(dimmed.match(/opacity-55/g)).toHaveLength(2)
    expect(dimmed).toContain('group-hover/thread:opacity-100')

    const selected = render(undefined, THREAD, false, true, true)
    expect(selected).not.toContain('opacity-55')
    expect(selected.match(/ opacity-100/g)).toHaveLength(2)
  })

  it('offers to reopen an archived thread', () => {
    const archived = { ...THREAD, time: { ...THREAD.time, archived: Date.now() } } as ClaraThread
    const html = render(undefined, archived, true)

    expect(html).toContain('aria-label="Reopen thread"')
    expect(html).not.toContain('Archive thread')
  })
})

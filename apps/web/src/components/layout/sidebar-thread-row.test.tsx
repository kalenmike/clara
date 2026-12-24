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

function render(projectLabel?: string, thread: ClaraThread = THREAD, supportsHover = false) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SidebarThreadRow
        thread={thread}
        spaceID="space-1"
        selected={false}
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
      />
    </MemoryRouter>
  )
}

describe('SidebarThreadRow', () => {
  it('shows the mode icon, project label, and relative time in order', () => {
    const html = render('doggyfood')

    expect(html).toContain('doggyfood')
    expect(html).toContain('·')
    expect(html).toContain('>now<')
    expect(html.indexOf('Plan mode')).toBeLessThan(html.indexOf('doggyfood'))
    expect(html.indexOf('doggyfood')).toBeLessThan(html.indexOf('>now<'))
  })

  it('hides the label and separator when no project is known', () => {
    const html = render()

    expect(html).not.toContain('doggyfood')
    expect(html).not.toContain('·')
    expect(html).toContain('>now<')
  })

  it('shows every mode icon before the project label and relative time', () => {
    const plan = {
      ...THREAD,
      mode: { kind: 'plan', label: 'Plan', optionID: 'plan', planAvailable: true },
    } as ClaraThread
    const planHtml = render('doggyfood', plan)

    expect(planHtml).toContain('title="Plan mode"')
    expect(planHtml).not.toContain('text-primary/80')
    expect(planHtml.indexOf('Plan mode')).toBeLessThan(planHtml.indexOf('doggyfood'))
    expect(planHtml.indexOf('doggyfood')).toBeLessThan(planHtml.indexOf('>now<'))

    const act = {
      ...THREAD,
      mode: { kind: 'act', label: 'Act', optionID: 'build', planAvailable: true },
    } as ClaraThread
    const actHtml = render('doggyfood', act)

    expect(actHtml).toContain('title="Act mode"')
    expect(actHtml).toContain('text-primary/80')
    expect(actHtml.indexOf('Act mode')).toBeLessThan(actHtml.indexOf('doggyfood'))
    expect(actHtml.indexOf('doggyfood')).toBeLessThan(actHtml.indexOf('>now<'))

    const custom = {
      ...THREAD,
      mode: { kind: 'custom', label: 'Auto', optionID: 'auto', planAvailable: true },
    } as ClaraThread
    const customHtml = render('doggyfood', custom)

    expect(customHtml).toContain('title="Auto mode"')
    expect(customHtml).toContain('text-primary/80')
    expect(customHtml.indexOf('Auto mode')).toBeLessThan(customHtml.indexOf('doggyfood'))
    expect(customHtml.indexOf('doggyfood')).toBeLessThan(customHtml.indexOf('>now<'))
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

  it('offers to reopen an archived thread', () => {
    const archived = { ...THREAD, time: { ...THREAD.time, archived: Date.now() } } as ClaraThread
    const html = render(undefined, archived, true)

    expect(html).toContain('aria-label="Reopen thread"')
    expect(html).not.toContain('Archive thread')
  })
})

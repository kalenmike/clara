import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraSession } from '@clara/api-contract'
import { SidebarSessionRow } from '@/components/layout/sidebar-session-row'

vi.mock('@/features/sessions/use-wording', () => ({
  useSessionWording: () => ({
    singular: 'Brief',
    plural: 'Briefs',
    lowerSingular: 'brief',
    lowerPlural: 'briefs',
  }),
}))

const SESSION = {
  id: 'session-1',
  harnessProjectID: 'harness-project-1',
  spaceID: 'space-1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: Date.now(), updated: Date.now() },
  location: { directory: '/work/doggyfood' },
} as ClaraSession

function render(directoryLabel?: string) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SidebarSessionRow
        session={SESSION}
        spaceID="space-1"
        selected={false}
        bulkSelected={false}
        status="idle"
        unread={false}
        canMarkUnread={false}
        onSelect={vi.fn()}
        onExtend={vi.fn()}
        onContextTarget={vi.fn()}
        contextSessions={[SESSION]}
        onRequestAction={vi.fn()}
        onRequestDelete={vi.fn()}
        directoryLabel={directoryLabel}
      />
    </MemoryRouter>
  )
}

describe('SidebarSessionRow', () => {
  it('shows the directory label before the relative time', () => {
    const html = render('doggyfood')

    expect(html).toContain('doggyfood')
    expect(html).toContain('·')
    expect(html).toContain('this minute')
  })

  it('hides the label and separator when no directory is known', () => {
    const html = render()

    expect(html).not.toContain('doggyfood')
    expect(html).not.toContain('·')
    expect(html).toContain('this minute')
  })
})

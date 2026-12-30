import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { ComposerTabStrip } from '@/components/chat/composer-tab-strip'
import type { ThreadStatusKind } from '@/features/threads/thread-status'

const state = vi.hoisted(() => ({
  forms: [] as Array<{ id: string }>,
  status: 'plan' as ThreadStatusKind,
  desktop: true,
}))

vi.mock('react-router', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/features/chat/use-composer-tab-status', () => ({
  useComposerTabStatus: () => state.status,
}))
vi.mock('@/features/threads/use-threads', () => ({
  useThread: () => ({
    data: { id: 'thread-1', title: 'A thread', agent: 'plan', time: {}, location: {} },
  }),
}))
vi.mock('@/features/chat/use-forms', () => ({
  useThreadForms: () => ({ data: state.forms }),
}))
vi.mock('@/features/chat/composer-header-slot', () => ({
  ChatToolsSlot: () => null,
  MessageNavSlot: () => null,
}))
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => state.desktop }))

function render(
  tabs = [{ threadID: 'thread-1', spaceID: 'project-1' }],
  selectedThreadID = 'thread-1'
) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <ComposerTabStrip
        tabs={tabs}
        mode="pinned"
        currentThreadID={undefined}
        selectedThreadID={selectedThreadID}
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onToggleExpand={vi.fn()}
        onToggleCollapse={vi.fn()}
      />
    </TooltipProvider>
  )
}

describe('ComposerTabStrip', () => {
  beforeEach(() => {
    state.forms = []
    state.status = 'plan'
    state.desktop = true
  })

  it('shows a ready plan as a status mark without a count badge', () => {
    const html = render()

    expect(html).toContain('Ready for Review')
    expect(html).not.toContain('request waiting')
    expect(html).not.toContain('requests waiting')
  })

  it('still counts waiting question forms', () => {
    state.status = 'question'
    state.forms = [{ id: 'form-1' }, { id: 'form-2' }]

    const html = render()

    expect(html).toContain('2 requests waiting')
  })

  it('offers only the expand control on desktop', () => {
    const html = render()

    expect(html).toContain('Expand composer')
    expect(html).not.toContain('Collapse the composer')
  })

  it('centres a short divider between the tabs and controls', () => {
    const html = render()
    const divider = html.match(/<div class="([^"]*)"><div[^>]*data-slot="separator"[^>]*>/)?.[1]

    expect(html).not.toContain('border-l')
    expect(divider).toContain('h-4')
    expect(divider).toContain('self-center')
  })

  it('tints the selected tab and separates adjacent unselected tabs', () => {
    const html = render(
      [
        { threadID: 'thread-1', spaceID: 'project-1' },
        { threadID: 'thread-2', spaceID: 'project-1' },
        { threadID: 'thread-3', spaceID: 'project-1' },
      ],
      'thread-1'
    )

    expect(html.match(/role="tab"/g)).toHaveLength(3)
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1)
    expect(html.match(/<span class="flex h-4 shrink-0 self-center">/g)).toHaveLength(1)
    expect(html).toContain('aria-selected:bg-primary/10')
  })

  it('keeps the collapse control on the mobile layout', () => {
    state.desktop = false

    const html = render()

    expect(html).toContain('Expand composer')
    expect(html).toContain('Collapse the composer')
  })
})

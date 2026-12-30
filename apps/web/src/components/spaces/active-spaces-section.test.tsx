import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraSpace } from '@clara/api-contract'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import type { SpaceAttentionSummary } from '@/features/spaces/space-attention'
import { ActiveSpacesSection } from '@/components/spaces/active-spaces-section'

const attentionState = vi.hoisted(() => ({
  value: {} as SpaceAttentionSummary & { pending: boolean },
}))

vi.mock('@/features/spaces/use-space-attention', () => ({
  useSpaceAttention: () => attentionState.value,
}))

function makeSpace(overrides: Partial<ClaraSpace> = {}): ClaraSpace {
  return {
    id: 'space-1',
    name: 'Clara',
    time: { created: 1, updated: 2, active: 3 },
    projects: [],
    ...overrides,
  }
}

function render(spaces: readonly ClaraSpace[], open = true, activeSpaceID: string | null = null) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <ActiveSpacesSection
        spaces={spaces}
        activeSpaceID={activeSpaceID}
        onActivate={vi.fn()}
        onOpenSelector={vi.fn()}
        onMove={vi.fn()}
        open={open}
        onOpenChange={vi.fn()}
      />
    </TooltipProvider>
  )
}

describe('ActiveSpacesSection', () => {
  beforeEach(() => {
    attentionState.value = {
      status: null,
      unread: false,
      waiting: false,
      pending: false,
    }
  })

  it('keeps the header and picker when there are no spaces', () => {
    const html = render([])

    expect(html).toContain('Spaces')
    expect(html).toContain('Choose spaces')
    expect(html).toContain('No spaces selected')
  })

  it('renders a single space inside the shared sidebar section body', () => {
    const html = render([makeSpace()])

    expect(html).toContain('data-slot="sidebar-section"')
    expect(html).toContain('data-variant="sidebar"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('Choose spaces')
    expect(html).toContain('Clara')
    expect(html).toContain('cursor-grab')
    expect(html).toContain('data-navigation-item=""')
    expect(html).toContain('aria-keyshortcuts="Alt+1 Alt+ArrowUp Alt+ArrowDown"')
    expect(html).not.toContain('No spaces selected')
  })

  it('numbers shortcuts in the order the spaces are rendered', () => {
    const html = render([
      makeSpace({ id: 'space-1', name: 'First' }),
      makeSpace({ id: 'space-2', name: 'Second' }),
    ])

    expect(html).toContain('aria-keyshortcuts="Alt+1 Alt+ArrowUp Alt+ArrowDown"')
    expect(html).toContain('aria-keyshortcuts="Alt+2 Alt+ArrowUp Alt+ArrowDown"')
    expect(html.indexOf('>First<')).toBeLessThan(html.indexOf('>Second<'))
  })

  it('shows a filled thread mark for unread work', () => {
    attentionState.value = { ...attentionState.value, status: 'review', unread: true }

    const html = render([makeSpace()])

    expect(html).toContain('aria-label="Thread Complete, unread"')
    expect(html).toContain('bg-current')
  })

  it('shows a hollow thread mark for seen work', () => {
    attentionState.value = { ...attentionState.value, status: 'review' }

    const html = render([makeSpace()])

    expect(html).toContain('aria-label="Thread Complete"')
    expect(html).toContain('border-current')
    expect(html).not.toContain('bg-current')
  })

  it('shows no mark for a quiet space or the open one', () => {
    expect(render([makeSpace()])).not.toContain('role="img"')

    attentionState.value = { ...attentionState.value, status: 'review', unread: true }
    expect(render([makeSpace()], true, 'space-1')).not.toContain('role="img"')
  })
})

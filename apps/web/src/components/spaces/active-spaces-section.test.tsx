import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraSpace } from '@clara/api-contract'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { ActiveSpacesSection } from '@/components/spaces/active-spaces-section'

const attentionState = vi.hoisted(() => ({
  value: {
    kind: null as 'error' | 'question' | 'plan' | 'review' | null,
    counts: {} as Partial<Record<'error' | 'question' | 'plan' | 'review', number>>,
    running: 0,
    pending: false,
  },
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

function render(spaces: readonly ClaraSpace[], open = true) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <ActiveSpacesSection
        spaces={spaces}
        activeSpaceID={null}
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
    attentionState.value = { kind: null, counts: {}, running: 0, pending: false }
  })

  it('keeps the header and picker when there are no spaces', () => {
    const html = render([])

    expect(html).toContain('Spaces')
    expect(html).toContain('Choose spaces')
    expect(html).toContain('No spaces selected')
  })

  it('renders a single space inside the collapsible body', () => {
    const html = render([makeSpace()])

    expect(html).toContain('Choose spaces')
    expect(html).toContain('Clara')
    expect(html).toContain('cursor-grab')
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

  it('shows only the attention icon when one item needs attention', () => {
    attentionState.value = {
      kind: 'review',
      counts: { review: 1 },
      running: 0,
      pending: false,
    }

    const html = render([makeSpace()])
    const triggerIndex = html.indexOf('data-slot="tooltip-trigger"')

    expect(triggerIndex).toBeGreaterThan(-1)
    expect(html.indexOf('<svg', triggerIndex)).toBeGreaterThan(triggerIndex)
    expect(html).not.toContain('>1<')
  })

  it('shows the attention count before the icon when multiple items need attention', () => {
    attentionState.value = {
      kind: 'review',
      counts: { review: 3 },
      running: 0,
      pending: false,
    }

    const html = render([makeSpace()])
    const triggerIndex = html.indexOf('data-slot="tooltip-trigger"')
    const countIndex = html.indexOf('>3<')
    const iconIndex = html.indexOf('<svg', triggerIndex)

    expect(triggerIndex).toBeGreaterThan(-1)
    expect(countIndex).toBeGreaterThan(triggerIndex)
    expect(countIndex).toBeLessThan(iconIndex)
  })
})

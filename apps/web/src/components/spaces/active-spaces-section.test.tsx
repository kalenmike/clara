import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraSpace } from '@clara/api-contract'
import { ActiveSpacesSection } from '@/components/spaces/active-spaces-section'

vi.mock('@/features/spaces/use-space-attention', () => ({
  useSpaceAttention: () => ({ kind: null, counts: {}, running: 0, pending: false }),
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
    <ActiveSpacesSection
      spaces={spaces}
      activeSpaceID={null}
      onActivate={vi.fn()}
      onOpenSelector={vi.fn()}
      onMove={vi.fn()}
      open={open}
      onOpenChange={vi.fn()}
    />
  )
}

describe('ActiveSpacesSection', () => {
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
})

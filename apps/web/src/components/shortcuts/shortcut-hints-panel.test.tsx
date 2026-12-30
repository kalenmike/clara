import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ShortcutHintsView } from './shortcut-hints-panel'

describe('ShortcutHintsView', () => {
  it('lists the current level as a non-interactive bottom-center panel', () => {
    const html = renderToStaticMarkup(
      <ShortcutHintsView
        snapshot={{
          active: true,
          path: [],
          items: [
            { key: 'n', label: 'New thread', action: 'new-thread' },
            { key: 'f', label: 'Files', action: 'files' },
          ],
        }}
        bottomOffset={180}
      />
    )

    expect(html).toContain('data-shortcut-hints')
    expect(html).toContain('pointer-events-none fixed inset-x-0 z-[45]')
    expect(html).toContain('calc(env(safe-area-inset-bottom) + 180px)')
    expect(html).toContain('role="region"')
    expect(html).toContain('aria-label="Shortcut hints"')
    expect(html).toContain('Ctrl+Shift+X')
    expect(html).toContain('New thread')
    expect(html).toContain('Files')
    expect(html).toContain('>Esc<')
  })

  it('aligns keys and descriptions in grid columns', () => {
    const html = renderToStaticMarkup(
      <ShortcutHintsView
        snapshot={{
          active: true,
          path: [],
          items: [{ key: 'n', label: 'New thread', action: 'new-thread' }],
        }}
      />
    )

    expect(html).toContain('grid grid-cols-2')
    expect(html).toContain('sm:grid-cols-3')
    expect(html).toContain('grid-cols-[1.5rem_minmax(0,1fr)]')
  })

  it('shows the followed keys as branches descend', () => {
    const html = renderToStaticMarkup(
      <ShortcutHintsView
        snapshot={{
          active: true,
          path: ['f'],
          items: [{ key: 'g', label: 'Git', action: 'git' }],
        }}
      />
    )

    expect(html).toContain('Ctrl+Shift+X')
    expect(html).toContain('›')
    expect(html).toContain('>f<')
    expect(html).toContain('Git')
    expect(html).not.toContain('New thread')
  })
})

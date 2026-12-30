import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ShortcutHintsCard } from './shortcut-hints-card'

const state = vi.hoisted(() => ({ enabled: true }))

vi.mock('@/features/shortcuts/use-shortcut-hints', () => ({
  useShortcutHints: () => ({
    enabled: state.enabled,
    setEnabled: vi.fn(),
  }),
}))

describe('ShortcutHintsCard', () => {
  beforeEach(() => {
    state.enabled = true
  })

  it('offers one switch for showing hints', () => {
    const html = renderToStaticMarkup(<ShortcutHintsCard />)

    expect(html).toContain('id="setting-shortcut-hints"')
    expect(html).toContain('Show shortcut hints')
    expect(html).toContain('data-state="checked"')
  })

  it('reflects the disabled state', () => {
    state.enabled = false
    const html = renderToStaticMarkup(<ShortcutHintsCard />)

    expect(html).toContain('data-state="unchecked"')
  })
})

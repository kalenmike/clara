import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NavigationSettingsCard } from './navigation-settings-card'

const state = vi.hoisted(() => ({ enabled: false }))

vi.mock('@/features/navigation/use-vim-navigation', () => ({
  useVimNavigation: () => ({
    enabled: state.enabled,
    setEnabled: vi.fn(),
  }),
}))

describe('NavigationSettingsCard', () => {
  beforeEach(() => {
    state.enabled = false
  })

  it('offers one Vim navigation switch, off by default', () => {
    const html = renderToStaticMarkup(<NavigationSettingsCard />)

    expect(html).toContain('id="setting-vim-navigation"')
    expect(html).toContain('Use Vim navigation keys')
    expect(html).toContain('data-state="unchecked"')
  })

  it('reflects the enabled state', () => {
    state.enabled = true
    const html = renderToStaticMarkup(<NavigationSettingsCard />)

    expect(html).toContain('data-state="checked"')
  })
})

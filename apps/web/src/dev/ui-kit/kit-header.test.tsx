import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { KitHeader } from './kit-header'
import { KitSettingsFields } from './kit-settings-fields'

const noop = () => {}

const baseProps = {
  themeId: 'default',
  themes: [
    { id: 'default', name: 'Clara' },
    { id: 'nord', name: 'Nord' },
  ],
  onThemeChange: noop,
  radius: 'harness' as const,
  radii: [
    { id: 'sharp' as const, label: 'Sharp' },
    { id: 'harness' as const, label: 'Harness' },
    { id: 'soft' as const, label: 'Soft' },
  ],
  onRadiusChange: noop,
  uiSize: 'large' as const,
  onUiSizeChange: noop,
  dark: false,
  onModeChange: noop,
}

describe('KitHeader', () => {
  it('replaces the inline controls with one settings icon trigger', () => {
    const html = renderToStaticMarkup(
      <KitHeader total={4} visible={4} missingDemos={0} {...baseProps} />
    )

    expect(html).toContain('aria-label="Open UI kit settings"')
    expect(html).toContain('title="UI kit settings"')
    expect(html).not.toContain('aria-label="Color theme"')
    expect(html).not.toContain('aria-label="Corner radius"')
    expect(html).not.toContain('Interface size')
  })
})

describe('KitSettingsFields', () => {
  it('shows mode, color theme, corner radius, and interface size controls', () => {
    const html = renderToStaticMarkup(<KitSettingsFields {...baseProps} />)

    expect(html).toContain('Mode')
    expect(html).toContain('Light')
    expect(html).toContain('Dark')
    expect(html).toContain('Color theme')
    expect(html).toContain('Corner radius')
    expect(html).toContain('Interface size')
    expect(html).toContain('aria-label="Interface size: Large"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('Large')
    expect(html).toContain('data-slot="slider"')
  })
})

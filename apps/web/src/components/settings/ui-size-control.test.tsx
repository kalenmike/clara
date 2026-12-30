import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { saveUiSize } from '@clara/ui/lib/ui-size'
import { UiSizeControl } from './ui-size-control'

afterEach(() => saveUiSize('default'))

describe('UiSizeControl', () => {
  it('opens centered on the default size with word-only labels', () => {
    const html = renderToStaticMarkup(<UiSizeControl />)

    expect(html).toContain('id="setting-ui-size"')
    expect(html).toContain('Interface size')
    expect(html).toContain('This device keeps its own setting.')
    expect(html).toContain('>Smaller</span>')
    expect(html).toContain('>Default</span>')
    expect(html).toContain('>Larger</span>')
    expect(html).toContain('aria-valuemin="0"')
    expect(html).toContain('aria-valuemax="4"')
    expect(html).toContain('aria-label="Interface size: Default"')
    expect(html).not.toContain('100%')
  })

  it('shows the saved size at its slider position', () => {
    saveUiSize('large')
    const html = renderToStaticMarkup(<UiSizeControl />)

    expect(html).toContain('>Large</span>')
    expect(html).toContain('aria-label="Interface size: Large"')
    expect(html).toContain('right:25%')
  })
})

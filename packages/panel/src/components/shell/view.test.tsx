import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { View } from './view.tsx'

describe('View', () => {
  it('renders meta chips beside the title', () => {
    const html = renderToStaticMarkup(
      <View
        id="devices"
        kicker="Hosts"
        title="Devices"
        description="d"
        meta={<span>2 online</span>}
      >
        body
      </View>
    )
    expect(html).toContain('panel-view-title-row')
    expect(html).toContain('id="devices-title"')
    expect(html).toMatch(/<h1[^>]*data-variant="display"[^>]*>Devices<\/h1>/)
    expect(html).toMatch(/data-slot="typography-text" data-variant="micro"/)
    expect(html).toContain('<span>2 online</span>')
  })

  it('renders a bare title without meta', () => {
    const html = renderToStaticMarkup(
      <View id="devices" kicker="Hosts" title="Devices" description="d">
        body
      </View>
    )
    expect(html).not.toContain('panel-view-title-row')
    expect(html).toContain('id="devices-title"')
    expect(html).toContain('>Devices</h1>')
  })
})

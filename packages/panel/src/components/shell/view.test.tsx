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
    expect(html).toContain(
      '<div class="panel-view-title-row"><h1 id="devices-title">Devices</h1><span>2 online</span></div>'
    )
  })

  it('renders a bare title without meta', () => {
    const html = renderToStaticMarkup(
      <View id="devices" kicker="Hosts" title="Devices" description="d">
        body
      </View>
    )
    expect(html).not.toContain('panel-view-title-row')
    expect(html).toContain('<h1 id="devices-title">Devices</h1>')
  })
})

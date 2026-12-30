import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ICON_CATALOG } from './icon-catalog.generated'
import { filterIconCatalog } from './icon-filter'
import { IconsView } from './icons-view'

describe('Icons view', () => {
  it('renders every catalogued icon with its canonical name and source', () => {
    const html = renderToStaticMarkup(<IconsView />)

    expect(html).toContain('id="icons"')
    expect(html).toContain(`${ICON_CATALOG.length} of ${ICON_CATALOG.length} icons`)
    for (const entry of ICON_CATALOG) {
      expect(html).toContain(`data-icon-entry="${entry.name}"`)
      expect(html).toContain(entry.name)
    }
    expect(html).toContain('Shared UI')
    expect(html).toContain('Web')
    expect(html).toContain('Panel')
    expect(html).toContain('Lab')
  })

  it('filters by canonical name or readable label without case sensitivity', () => {
    expect(
      filterIconCatalog(ICON_CATALOG, 'gearsixicon', 'all').map((entry) => entry.name)
    ).toContain('GearSixIcon')
    expect(filterIconCatalog(ICON_CATALOG, 'gear six', 'all').map((entry) => entry.name)).toContain(
      'GearSixIcon'
    )
    expect(filterIconCatalog(ICON_CATALOG, 'definitely-not-an-icon', 'all')).toEqual([])
  })

  it('filters by the surface that imports the icon', () => {
    for (const source of ['shared', 'web', 'panel', 'lab'] as const) {
      const entries = filterIconCatalog(ICON_CATALOG, '', source)
      expect(entries.length).toBeGreaterThan(0)
      expect(entries.every((entry) => entry.sources.includes(source))).toBe(true)
    }
  })
})

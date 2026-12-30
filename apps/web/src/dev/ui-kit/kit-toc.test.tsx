import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { KitCategory } from './categories'
import type { KitEntry } from './discover'
import { KitToc } from './kit-toc'

function entry(id: string, name: string): KitEntry {
  return {
    id,
    name,
    path: `packages/ui/src/components/${id}.tsx`,
    demoPath: `packages/ui/src/components/${id}.demo.tsx`,
    exports: [],
    Demo: null,
    states: [],
  }
}

const GROUPS: KitCategory[] = [
  {
    id: 'primitives',
    label: 'Primitives',
    entries: [entry('button', 'Button')],
  },
  {
    id: 'composites',
    label: 'Composites',
    entries: [entry('alert', 'Alert'), entry('card', 'Card')],
  },
]

type KitTocProps = Parameters<typeof KitToc>[0]

function renderToc(overrides: Partial<KitTocProps> = {}) {
  return renderToStaticMarkup(
    <KitToc
      groups={GROUPS}
      total={3}
      filter={{ kind: 'all' }}
      onFilter={() => {}}
      query=""
      onQueryChange={() => {}}
      {...overrides}
    />
  )
}

describe('KitToc', () => {
  it('renders the search input at the top of the sidebar before the scrolling nav', () => {
    const html = renderToc()

    expect(html).toContain('aria-label="Filter components"')
    expect(html).toContain('placeholder="Filter components or exports"')
    expect(html).toContain('data-slot="input"')

    const inputIndex = html.indexOf('aria-label="Filter components"')
    const navIndex = html.indexOf('aria-label="UI kit sections"')
    const asideEnd = html.indexOf('</aside>')
    expect(html.startsWith('<aside')).toBe(true)
    expect(inputIndex).toBeLessThan(navIndex)
    expect(navIndex).toBeLessThan(asideEnd)
  })

  it('renders view rows directly at the top of the nav', () => {
    const html = renderToc()

    expect(html).toContain('>Typography<')
    expect(html).toContain('>Colors<')
    expect(html).toContain('>Icons<')
    expect(html).not.toContain('>Views<')

    const typographyIndex = html.indexOf('>Typography<')
    const colorsIndex = html.indexOf('>Colors<')
    const iconsIndex = html.indexOf('>Icons<')
    const componentsIndex = html.indexOf('>Components<')
    expect(typographyIndex).toBeLessThan(colorsIndex)
    expect(colorsIndex).toBeLessThan(iconsIndex)
    expect(iconsIndex).toBeLessThan(componentsIndex)
  })

  it('renders a clickable Components row with the total and no All label', () => {
    const html = renderToc()
    const componentsIndex = html.indexOf('>Components<')
    const componentsButtonStart = html.lastIndexOf('<button', componentsIndex)
    const componentsButtonEnd = html.indexOf('</button>', componentsIndex)
    const componentsButton = html.slice(componentsButtonStart, componentsButtonEnd)

    expect(componentsButton).toContain('aria-pressed="true"')
    expect(componentsButton).toContain('>3<')
    expect(html).not.toContain('>All<')

    const filtered = renderToc({
      filter: { kind: 'category', id: 'primitives' },
    })
    const groupIndex = filtered.indexOf('>Primitives<')
    const groupButtonStart = filtered.lastIndexOf('<button', groupIndex)
    const groupButtonEnd = filtered.indexOf('</button>', groupIndex)
    expect(filtered.slice(groupButtonStart, groupButtonEnd)).toContain('aria-pressed="true"')
  })

  it('renders groups with labels and counts and nests their entries beneath them', () => {
    const html = renderToc()

    expect(html).toContain('>Primitives<')
    expect(html).toContain('>Composites<')
    expect(html).toContain('>1<')
    expect(html).toContain('>2<')
    expect(html).toContain('>Button<')
    expect(html).toContain('>Alert<')
    expect(html).toContain('>Card<')

    const primitivesIndex = html.indexOf('>Primitives<')
    const buttonIndex = html.indexOf('>Button<')
    const compositesIndex = html.indexOf('>Composites<')
    const alertIndex = html.indexOf('>Alert<')
    const cardIndex = html.indexOf('>Card<')
    expect(primitivesIndex).toBeLessThan(buttonIndex)
    expect(buttonIndex).toBeLessThan(compositesIndex)
    expect(compositesIndex).toBeLessThan(alertIndex)
    expect(alertIndex).toBeLessThan(cardIndex)
    expect(html).toContain('data-slot="typography-list-item"')
  })

  it('marks the selected group and entry with aria-pressed', () => {
    const groupHtml = renderToc({ filter: { kind: 'category', id: 'composites' } })
    const groupIndex = groupHtml.indexOf('>Composites<')
    const groupButtonStart = groupHtml.lastIndexOf('<button', groupIndex)
    const groupButtonEnd = groupHtml.indexOf('</button>', groupIndex)
    expect(groupHtml.slice(groupButtonStart, groupButtonEnd)).toContain('aria-pressed="true"')

    const itemHtml = renderToc({ filter: { kind: 'item', id: 'card' } })
    const itemIndex = itemHtml.indexOf('>Card<')
    const itemButtonStart = itemHtml.lastIndexOf('<button', itemIndex)
    const itemButtonEnd = itemHtml.indexOf('</button>', itemIndex)
    expect(itemHtml.slice(itemButtonStart, itemButtonEnd)).toContain('aria-pressed="true"')
  })

  it('renders a No matches line for empty groups while keeping the views visible', () => {
    const html = renderToc({ groups: [], total: 0 })

    expect(html).toContain('>No matches<')
    expect(html).toContain('>Components<')
    expect(html).toContain('>Typography<')
    expect(html).toContain('>Colors<')
    expect(html).toContain('>Icons<')
    expect(html.indexOf('>No matches<')).toBeLessThan(html.indexOf('</nav>'))
  })
})

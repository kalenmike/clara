import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { KitDemoState, KitEntry } from './discover'
import { KitCard } from './kit-card'

function entry(overrides: Partial<KitEntry> = {}): KitEntry {
  const Demo = () => <p>Interactive demo</p>
  return {
    id: 'button',
    name: 'Button',
    path: 'packages/ui/src/components/button.tsx',
    demoPath: 'packages/ui/src/components/button.demo.tsx',
    exports: ['Button'],
    Demo,
    states: [],
    ...overrides,
  }
}

function states(): readonly KitDemoState[] {
  const Resting = () => <span>Resting state</span>
  const Disabled = () => <span>Disabled state</span>
  return [
    { label: 'Resting', render: Resting },
    { label: 'Disabled', render: Disabled },
  ]
}

describe('KitCard', () => {
  it('renders the interactive demo without a states section when there are no states', () => {
    const html = renderToStaticMarkup(<KitCard entry={entry()} />)

    expect(html).toContain('Interactive demo')
    expect(html).not.toContain('States')
    expect(html).not.toContain('Flat preview')
    expect(html).not.toContain('inert')
  })

  it('renders flat state previews below the interactive demo', () => {
    const html = renderToStaticMarkup(<KitCard entry={entry({ states: states() })} />)

    expect(html).toContain('Interactive demo')
    expect(html).toContain('States')
    expect(html).toContain('Flat preview')
    expect(html).toContain('Resting')
    expect(html).toContain('Disabled')
    expect(html).toContain('Resting state')
    expect(html).toContain('Disabled state')
    expect(html).toContain('inert=""')
    expect(html).toContain('grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))]')
    expect(html).toContain('xl:col-span-2')
    expect(html.indexOf('Interactive demo')).toBeLessThan(html.indexOf('>States<'))
  })

  it('keeps a single-state card in the regular kit column', () => {
    const html = renderToStaticMarkup(
      <KitCard entry={entry({ states: [{ label: 'Open', render: () => null }] })} />
    )

    expect(html).toContain('States')
    expect(html).not.toContain('xl:col-span-2')
  })
})

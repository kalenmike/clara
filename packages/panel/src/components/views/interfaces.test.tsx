import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PeekProvider } from '../../lib/peek-context.tsx'
import { InterfacesView } from './interfaces.tsx'

function render(): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <InterfacesView active={false} />
    </PeekProvider>
  )
}

describe('InterfacesView', () => {
  it('renders desktop and TUI cards with status fields, options, and actions', () => {
    const html = render()

    expect(html).toContain('id="interfaces-title"')
    expect(html).toContain('Surfaces')
    expect(html).toContain('Clara Desktop')
    expect(html).toContain('Clara Terminal (TUI)')
    expect(html).toContain('Installed')
    expect(html).toContain('Version')
    expect(html).toContain('Platform')
    expect(html).toContain('Path')
    expect(html).toContain('Provenance')
    expect(html).toContain('Registry')
    expect(html).toContain('Base URL')
    expect(html).toContain('Bin directory')
    expect(html).toContain('Install')
    expect(html).toContain('Upgrade')
    expect(html).toContain('Uninstall')
    expect(html).toContain('clara interfaces desktop install')
    expect(html).toContain('clara interfaces tui install')
  })
})

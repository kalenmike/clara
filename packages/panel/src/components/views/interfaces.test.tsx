import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PeekProvider } from '../../lib/peek-context.tsx'
import type { useInterfaces } from '../../lib/use-interfaces.ts'
import { InterfacesView } from './interfaces.tsx'

type State = ReturnType<typeof useInterfaces>

const mock = vi.hoisted(() => ({ state: {} as Partial<State> }))

vi.mock('../../lib/use-interfaces.ts', () => ({
  useInterfaces: () => ({ loading: false, reload: vi.fn(), mutate: vi.fn(), ...mock.state }),
}))

function render(): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <InterfacesView active />
    </PeekProvider>
  )
}

describe('InterfacesView', () => {
  beforeEach(() => {
    mock.state = {}
  })

  it('does not claim an install state before the status loads', () => {
    mock.state = { loading: true }
    const html = render()

    expect(html).toContain('aria-label="Loading installed interfaces"')
    expect(html).not.toContain('Not installed')
  })

  it('reports a failed read without guessing the install state', () => {
    mock.state = {
      error: { message: 'Host actions are off', hints: ['clara interfaces tui status'] },
    } as Partial<State>
    const html = render()

    expect(html).toContain('Host actions are off')
    expect(html).toContain('clara interfaces tui status')
    expect(html).not.toContain('Not installed')
    expect(html).not.toContain('Loading installed interfaces')
  })

  it('renders a card for each interface once loaded', () => {
    mock.state = {
      interfaces: [
        { kind: 'desktop', installed: true, version: '1.2.3', platform: 'linux-x64' },
        { kind: 'tui', installed: false },
      ],
    }
    const html = render()

    expect(html).toContain('id="interfaces-title"')
    expect(html).toContain('Clara Desktop')
    expect(html).toContain('v1.2.3')
    expect(html).toContain('Clara Terminal (TUI)')
    expect(html).toContain('Not installed')
  })
})

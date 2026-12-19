import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PanelSshLink } from '@clara/shared-types'
import { PeekProvider } from '../lib/peek-context.tsx'
import { HostForward } from './host-forward.tsx'

function link(overrides: Partial<PanelSshLink> = {}): PanelSshLink {
  return {
    id: 'link-1',
    name: 'Build host',
    alias: 'build-box',
    remotePort: 8788,
    desired: 'down',
    state: 'stopped',
    reachable: false,
    adapters: [],
    createdAt: '2026-12-31T00:00:00.000Z',
    updatedAt: '2026-12-31T00:00:00.000Z',
    ...overrides,
  }
}

function render(value: PanelSshLink): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <HostForward
        link={value}
        onOpen={() => undefined}
        onClose={() => undefined}
        onRefresh={() => undefined}
        onRemove={() => undefined}
        onStartAdapter={() => undefined}
        onStopAdapter={() => undefined}
      />
    </PeekProvider>
  )
}

describe('HostForward', () => {
  it('shows the reverse forward state, target, and start/stop controls', () => {
    const html = render(link())

    expect(html).toContain('Reverse forward')
    expect(html).toContain('Stopped')
    expect(html).toContain('build-box')
    expect(html).toContain('remote port 8788')
    expect(html).toContain('Start forward')
    expect(html).toContain('Stop forward')
  })

  it('shows a connecting forward without calling it unreachable', () => {
    const html = render(
      link({
        desired: 'up',
        state: 'connecting',
        reachable: false,
      })
    )

    expect(html).toContain('Connecting')
    expect(html).not.toContain('Not reachable')
  })

  it('reports an unreachable open forward with its error', () => {
    const html = render(
      link({
        desired: 'up',
        state: 'error',
        reachable: false,
        error: 'Connection refused',
      })
    )

    expect(html).toContain('Not reachable')
    expect(html).toContain('Connection refused')
  })
})

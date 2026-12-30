import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraConnectionSnapshot } from '@clara/sdk'
import { ConnectionHealth } from '@/components/layout/connection-health'

type HubConnection = Pick<ClaraConnectionSnapshot, 'relayStatus' | 'reconnecting'>
type TransportState = NonNullable<HubConnection['relayStatus']>['state']

const hub = vi.hoisted(() => ({ connection: {} as Record<string, unknown> }))

// `useClaraEvents` is left out on purpose: harness streams must not drive this control.
vi.mock('@clara/sdk-react', () => ({ useClaraConnection: () => hub.connection }))

function render(state: TransportState | null, reconnecting = false) {
  const connection: HubConnection = {
    relayStatus: state ? { state, error: null, agent: null } : null,
    reconnecting,
  }
  hub.connection = { ...connection, reconnect: vi.fn() }
  return renderToStaticMarkup(<ConnectionHealth />)
}

describe('ConnectionHealth', () => {
  it('renders nothing while the hub transport is open', () => {
    expect(render('open')).toBe('')
  })

  it('renders nothing without an installed hub connection', () => {
    expect(render(null)).toBe('')
  })

  it.each(['idle', 'connecting'] as const)('shows progress while the transport is %s', (state) => {
    const html = render(state)
    expect(html).toContain('title="Reconnecting to the hub"')
    expect(html).not.toContain('Retry')
  })

  it('shows progress during a manual reconnect', () => {
    const html = render('open', true)
    expect(html).toContain('title="Reconnecting to the hub"')
    expect(html).toContain('disabled=""')
  })

  it.each(['reconnecting', 'closed'] as const)('offers Retry when it is %s', (state) => {
    const html = render(state)
    expect(html).toContain('title="Reconnect to the hub"')
    expect(html).toContain('Retry')
  })
})

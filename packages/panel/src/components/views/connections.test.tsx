import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PanelControls, PanelSnapshot } from '@clara/shared-types'
import { PeekProvider } from '../../lib/peek-context.tsx'
import { ConnectionsView } from './connections.tsx'

vi.mock('../../features/cloudflare-deployment/loader.tsx', () => ({
  CloudflareRelaySlot: undefined,
}))

function controls(): PanelControls {
  return {
    stopped: false,
    features: [
      { name: 'local', configured: true, desired: true, effective: true },
      { name: 'relay', configured: false, desired: false, effective: false },
      { name: 'push', configured: false, desired: false, effective: false },
      { name: 'opencode', configured: true, desired: true, effective: true },
    ],
    monitoring: { enabled: true },
    sync: { enabled: true, intervalMs: 30_000 },
    orchestration: {
      desired: true,
      effective: true,
      state: 'local',
      url: 'http://127.0.0.1:8792',
    },
    history: { enabled: true, archiveSealDays: 14, retentionDays: 30 },
    cases: {
      enabled: true,
      target: 'thread',
      adapterId: '',
      provider: '',
      model: '',
      userTurnThreshold: 3,
      assistantMessageInterval: 6,
    },
    routing: { workspace: '/tmp/workspace', scopes: [] },
  }
}

function snapshot(): PanelSnapshot {
  return {
    config: {
      localHost: { value: '127.0.0.1', source: 'default' },
      localAccess: { value: 'loopback', source: 'default' },
      localBindHost: { value: '', source: 'none' },
      localPort: { value: 8788, source: 'default' },
      relayUrl: { value: null, source: 'none' },
      relayRoom: { value: null, source: 'none' },
      pairingBaseUrl: { value: 'http://127.0.0.1:8080', source: 'default' },
      vapidSubject: { value: 'https://clara.local', source: 'default' },
    },
    harnesses: [],
    clients: [],
    local: {
      host: '127.0.0.1',
      port: 8788,
      url: 'ws://127.0.0.1:8788',
      connections: 1,
      desired: true,
      active: true,
      effective: true,
    },
    relay: {
      configured: false,
      status: 'disabled',
      desired: false,
      effective: false,
      agentTokenConfigured: false,
    },
    push: {
      enabled: false,
      desired: false,
      effective: false,
      subscriptions: 0,
      failing: 0,
      vapidConfigured: false,
      storageAvailable: true,
    },
    controls: controls(),
    storage: [],
    traffic: {
      enabled: true,
      since: '2026-12-31T00:00:00.000Z',
      windowMs: 60_000,
      warmup: false,
      totals: {
        bytesIn: 0,
        bytesOut: 0,
        framesIn: 0,
        framesOut: 0,
        requests: 0,
        sessionsOpened: 0,
        sessionsClosed: 0,
      },
      rate: {
        windowMs: 60_000,
        bytesInPerSecond: 0,
        bytesOutPerSecond: 0,
        requestsPerMinute: 0,
        errorsPerMinute: 0,
      },
      errors: {
        handshake: 0,
        crypto: 0,
        orphan: 0,
        dropped: 0,
        refused: 0,
        limited: 0,
        upstream: 0,
        expired: 0,
        misrouted: 0,
      },
      peak: { bytesIn: 0, bytesOut: 0, requests: 0, errors: 0 },
      series: [],
      byTransport: {
        local: { bytesIn: 0, bytesOut: 0, framesIn: 0, framesOut: 0, requests: 0 },
        relay: { bytesIn: 0, bytesOut: 0, framesIn: 0, framesOut: 0, requests: 0 },
      },
      spike: [],
    },
  } as unknown as PanelSnapshot
}

function render(): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <ConnectionsView
        snapshot={snapshot()}
        now={Date.parse('2026-12-31T00:00:00.000Z')}
        onChanged={() => undefined}
      />
    </PeekProvider>
  )
}

describe('ConnectionsView', () => {
  it('keeps the network transports, client sync, traffic, and storage', () => {
    const html = render()

    expect(html).toContain('Local transport')
    expect(html).toContain('Relay')
    expect(html).toContain('Push')
    expect(html).toContain('Client sync')
    expect(html).toContain('Services')
    expect(html).toContain('Traffic')
    expect(html).toContain('Storage')
    expect(html).toContain(
      'Loopback, relay, push, client sync, traffic, and storage. Each switch saves immediately.'
    )
  })

  it('no longer renders orchestration, engine routing, cases, or retained history', () => {
    const html = render()

    expect(html).not.toContain('Orchestration')
    expect(html).not.toContain('Engine routing')
    expect(html).not.toContain('Case management')
    expect(html).not.toContain('Retained thread history')
  })
})

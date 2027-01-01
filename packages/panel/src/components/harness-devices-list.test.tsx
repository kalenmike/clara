import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostResourceMetrics, PanelHarness, PanelSshLink } from '@clara/shared-types'
import { HostResourceDevice } from '@clara/ui/patterns/host-resources'
import type { HubHost } from '../lib/harness-devices.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { PeekProvider } from '../lib/peek-context.tsx'
import type { SshLinksState } from '../lib/use-ssh-links.ts'
import { HarnessDevicesList } from './harness-devices-list.tsx'

const NOW = Date.parse('2026-12-06T10:00:30.000Z')

const sshLinks: SshLinksState = {
  links: [],
  loading: false,
  error: undefined,
  pending: undefined,
  reload: () => undefined,
  remove: async () => true,
  open: async () => true,
  close: async () => true,
  refresh: async () => true,
  startAdapter: async () => true,
  stopAdapter: async () => true,
}

function harness(overrides: Partial<PanelHarness> & { harnessId: string }): PanelHarness {
  return {
    id: overrides.harnessId,
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'local',
    online: true,
    requiredProtocolVersion: 2,
    outdated: false,
    credentialConfigured: true,
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  }
}

function sample(overrides: Partial<HostResourceMetrics> = {}): HostResourceMetrics {
  return {
    sampledAt: '2026-12-06T10:00:00.000Z',
    platform: 'linux',
    arch: 'x64',
    cpu: {
      cores: 2,
      hostCores: 8,
      usagePercent: 80,
      source: 'cgroup',
      load1: 1.2,
      load5: 0.9,
      load15: 0.5,
    },
    memory: {
      totalBytes: 4 * 1024 ** 3,
      freeBytes: 2 * 1024 ** 3,
      usedPercent: 50,
      source: 'cgroup',
      hostTotalBytes: 16 * 1024 ** 3,
    },
    disks: [
      {
        label: 'workspace',
        path: '/srv/data',
        totalBytes: 100 * 1024 ** 3,
        freeBytes: 40 * 1024 ** 3,
        usedPercent: 60,
      },
    ],
    ...overrides,
  }
}

function renderCard(harnesses: PanelHarness[], links: PanelSshLink[] = [], hub?: HubHost): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <HarnessDevicesList
        harnesses={harnesses}
        clients={[]}
        enabled
        sshLinks={{ ...sshLinks, links }}
        hub={hub}
        now={NOW}
        onChanged={() => undefined}
      />
    </PeekProvider>
  )
}

function buttonTag(html: string, label: string): string {
  return html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? ''
}

function isDisabled(tag: string): boolean {
  return /\sdisabled(?:=""|\s|>)/.test(tag)
}

function sshLink(overrides: Partial<PanelSshLink> = {}): PanelSshLink {
  return {
    id: 'link-1',
    name: 'Build host',
    alias: 'build-box',
    remotePort: 8788,
    desired: 'down',
    state: 'stopped',
    reachable: false,
    adapters: [],
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  }
}

describe('HarnessDevicesList', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders host identity, resource bars, adapter cards, and masked disk paths', () => {
    const stored = new Map([['clara.panel.peek', 'masked']])
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => void stored.set(key, value),
      },
    })

    const html = renderCard([
      harness({
        harnessId: 'one',
        host: { hostname: 'build-box', installMethod: 'ssh' },
        resources: sample(),
      }),
    ])

    expect(html).toContain('build-box')
    expect(html).toContain('ssh')
    expect(html).toContain('container')
    expect(html).toContain('2 of 8 cores')
    expect(html).toContain('80%')
    expect(html).toContain('2.0 GB / 4.0 GB')
    expect(html).toContain('60 GB / 100 GB')
    expect(html).toContain('Load 1.2 · 0.9 · 0.5')
    expect(html).toContain('Host memory 16 GB')
    expect(html).toContain('bg-status-warning')
    expect(html).toContain('OpenCode adapter')
    expect(html).not.toContain('device online')
    expect(html).toContain('Settings for OpenCode')
    expect(html).toContain('Runner on build-box')
    expect(html.lastIndexOf('Runner on build-box')).toBeGreaterThan(
      html.lastIndexOf('OpenCode adapter')
    )
    expect(html).toContain(PEEK_MASK)
    expect(html).not.toContain('/srv/data')
  })

  it('marks offline and error devices with a status dot instead of a notice', () => {
    const offline = renderCard([
      harness({
        harnessId: 'offline',
        online: false,
        host: { hostname: 'build-box', installMethod: 'ssh' },
        resources: sample(),
      }),
    ])
    expect(offline).toContain('data-status="offline"')
    expect(offline).toContain('bg-status-danger')
    expect(offline).not.toContain('No adapter on this host is connected.')
    expect(offline).not.toContain('aria-label="CPU')

    const error = renderCard([
      harness({
        harnessId: 'error',
        host: { hostname: 'build-box', installMethod: 'ssh' },
      }),
    ])
    expect(error).toContain('data-status="error"')
    expect(error).toContain('Error: an adapter is online but has not reported a resource sample')
    expect(error).not.toContain('aria-label="CPU')
  })

  it('gives each device and the forgotten adapters their own card', () => {
    const html = renderCard([
      harness({ harnessId: 'one', host: { hostname: 'build-box', installMethod: 'ssh' } }),
      harness({ harnessId: 'two', host: { hostname: 'mac-mini', installMethod: 'local' } }),
      harness({
        harnessId: 'gone',
        online: false,
        forgottenAt: '2026-12-06T09:00:00.000Z',
        host: { hostname: 'old-box', installMethod: 'ssh' },
      }),
    ])

    expect(html).toContain('aria-label="Devices"')
    expect(html.match(/data-slot="card"/g)).toHaveLength(3)
    expect(html).toContain('Forgotten')
    expect(html).not.toContain('Machines running each adapter')
  })

  it('shows the empty state in a card when nothing is paired', () => {
    const html = renderCard([])
    expect(html).toContain('No harness adapter is paired yet.')
    expect(html.match(/data-slot="card"/g)).toHaveLength(1)
  })

  it('lists a hub that runs alone with its runner and the pairing hint', () => {
    const html = renderToStaticMarkup(
      <PeekProvider secrets={[]}>
        <HarnessDevicesList
          harnesses={[]}
          clients={[]}
          enabled
          sshLinks={sshLinks}
          hub={{ hostname: 'goose' }}
          now={NOW}
          onChanged={() => undefined}
        />
      </PeekProvider>
    )
    expect(html).toContain('Runner on goose')
    expect(html).toContain('>Hub<')
    expect(html).toContain('No harness adapter is paired yet.')
    expect(html).toContain('data-status="online"')
  })

  it('draws each adapter as a mini card with version, transport, and state', () => {
    const html = renderCard([
      harness({
        harnessId: 'one',
        harnessVersion: '2.1.1',
        adapterVersion: '0.4.0',
        transport: 'relay',
        online: false,
        lastSeenAt: '2026-12-06T09:58:30.000Z',
        host: { hostname: 'build-box', installMethod: 'ssh' },
      }),
    ])

    expect(html).toContain('OpenCode · 2.1.1')
    expect(html).toContain('relay · v0.4.0')
    expect(html).toContain('Offline')
    expect(html).toContain('Last seen · ')
    expect(html).toContain('clara adapters start opencode')
  })

  it('drives an adapter on a reverse forward and starts the forward with it', () => {
    const one = harness({
      harnessId: 'one',
      online: false,
      transport: 'forward',
      host: { hostname: 'build-box', installMethod: 'ssh' },
    })
    const stopped = renderCard(
      [one],
      [
        sshLink({
          adapters: [
            {
              harnessId: 'one',
              kind: 'opencode',
              label: 'OpenCode',
              state: 'stopped',
              online: false,
            },
          ],
        }),
      ]
    )
    expect(stopped).toContain('Reverse forward')
    expect(stopped).toContain('aria-label="Start OpenCode"')
    expect(stopped).toContain('Start the reverse forward, then start this adapter.')

    const running = renderCard(
      [{ ...one, online: true }],
      [
        sshLink({
          desired: 'up',
          state: 'running',
          reachable: true,
          adapters: [
            {
              harnessId: 'one',
              kind: 'opencode',
              label: 'OpenCode',
              state: 'running',
              online: true,
            },
          ],
        }),
      ]
    )
    expect(running).toContain('aria-label="Stop OpenCode"')
  })

  it('puts the reverse forward under the device name, above the resource card', () => {
    const html = renderCard(
      [
        harness({
          harnessId: 'one',
          transport: 'forward',
          host: { hostname: 'build-box', installMethod: 'ssh' },
          resources: sample(),
        }),
      ],
      [
        sshLink({
          desired: 'up',
          state: 'running',
          reachable: true,
          adapters: [
            {
              harnessId: 'one',
              kind: 'opencode',
              label: 'OpenCode',
              state: 'running',
              online: true,
            },
          ],
        }),
      ]
    )
    const name = html.indexOf('build-box')
    const forward = html.indexOf('Reverse forward')
    const resources = html.indexOf('aria-label="Resources"')
    expect(name).toBeGreaterThan(-1)
    expect(forward).toBeGreaterThan(name)
    expect(resources).toBeGreaterThan(forward)
    expect(html).toContain('max-w-[34.5rem]')
    expect(html.indexOf('aria-label="Adapters"')).toBeGreaterThan(resources)
  })

  it('keeps forgotten adapters in their own section', () => {
    const html = renderCard([
      harness({ harnessId: 'gone', online: false, forgottenAt: '2026-12-06T09:00:00.000Z' }),
    ])
    expect(html).toContain('Forgotten')
    expect(html).not.toContain('No harness adapter is paired yet')
  })

  it('enables local lifecycle control for adapters on the hub machine', () => {
    const online = renderCard(
      [
        harness({
          harnessId: 'local',
          online: true,
          host: { hostname: 'goose', installMethod: 'local' },
        }),
      ],
      [],
      { hostname: 'goose' }
    )
    const stopButton = buttonTag(online, 'Stop OpenCode')
    expect(stopButton).toContain('title="Stop this adapter on the hub machine."')
    expect(isDisabled(stopButton)).toBe(false)
    expect(online).not.toContain('clara adapters stop opencode')
    expect(online).not.toContain('clara adapters start opencode')

    const offline = renderCard(
      [
        harness({
          harnessId: 'local',
          online: false,
          host: { hostname: 'goose', installMethod: 'local' },
        }),
      ],
      [],
      { hostname: 'goose' }
    )
    const startButton = buttonTag(offline, 'Start OpenCode')
    expect(startButton).toContain('title="Start this adapter on the hub machine."')
    expect(isDisabled(startButton)).toBe(false)
    expect(offline).not.toContain('clara adapters start opencode')
    expect(offline).not.toContain('clara adapters stop opencode')
  })

  it('keeps the disabled CLI hint for remote adapters without a forward', () => {
    const html = renderCard([
      harness({
        harnessId: 'remote',
        online: true,
        transport: 'relay',
        host: { hostname: 'build-box', installMethod: 'ssh' },
      }),
    ])
    expect(html).toContain('clara adapters stop opencode')
    const stopButton = html.match(/<button[^>]*>Stop<\/button>/)?.[0] ?? ''
    expect(isDisabled(stopButton)).toBe(true)
  })

  it('does not give a forgotten adapter on the hub machine a lifecycle button', () => {
    const html = renderCard(
      [
        harness({
          harnessId: 'gone',
          online: true,
          forgottenAt: '2026-12-06T09:00:00.000Z',
          host: { hostname: 'goose', installMethod: 'local' },
        }),
      ],
      [],
      { hostname: 'goose' }
    )
    expect(html).not.toContain('aria-label="Stop OpenCode"')
    expect(html).not.toContain('aria-label="Start OpenCode"')
    expect(html).not.toContain('clara adapters')
  })

  it('renders lifecycle states on adapter cards and device dots', () => {
    const lifecycle = (
      state: 'online' | 'offline' | 'starting' | 'stopping' | 'error',
      reason?: 'stop_failed'
    ) => ({
      state,
      desired: 'running' as const,
      ...(reason ? { reason } : {}),
      since: '2026-12-06T00:00:00.000Z',
    })

    const offline = renderCard([
      harness({
        harnessId: 'off',
        online: true,
        host: { hostname: 'offline-host', installMethod: 'ssh' },
        lifecycle: lifecycle('offline'),
      }),
    ])
    expect(offline).toContain('>Offline<')
    expect(offline).toContain('data-status="stopped"')
    expect(offline).toContain('bg-muted-foreground')
    expect(offline).not.toContain('bg-status-danger')
    expect(offline).toContain('aria-label="Start OpenCode"')
    expect(offline).not.toContain('aria-label="Stop OpenCode"')

    const starting = renderCard([
      harness({
        harnessId: 'starting',
        online: false,
        host: { hostname: 'starting-host', installMethod: 'ssh' },
        lifecycle: lifecycle('starting'),
      }),
    ])
    expect(starting).toContain('Starting…')
    expect(starting).toContain('data-status="starting"')
    expect(starting).not.toContain('bg-status-danger')

    const stopping = renderCard([
      harness({
        harnessId: 'stopping',
        online: true,
        host: { hostname: 'stopping-host', installMethod: 'ssh' },
        lifecycle: lifecycle('stopping'),
      }),
    ])
    expect(stopping).toContain('Stopping…')
    expect(stopping).toContain('data-status="stopping"')

    const errored = renderCard([
      harness({
        harnessId: 'error',
        online: false,
        host: { hostname: 'error-host', installMethod: 'ssh' },
        lifecycle: lifecycle('error', 'stop_failed'),
      }),
    ])
    expect(errored).toContain('>Error<')
    expect(errored).toContain('The stop command failed.')
    expect(errored).toContain('data-status="error"')
    expect(errored).toContain('bg-status-danger')
  })

  it('offers both Start and Stop for a lifecycle error on the hub machine', () => {
    const html = renderCard(
      [
        harness({
          harnessId: 'local',
          online: false,
          host: { hostname: 'goose', installMethod: 'local' },
          lifecycle: {
            state: 'error',
            desired: 'running',
            reason: 'start_failed',
            since: '2026-12-06T00:00:00.000Z',
          },
        }),
      ],
      [],
      { hostname: 'goose' }
    )
    expect(isDisabled(buttonTag(html, 'Start OpenCode'))).toBe(false)
    expect(isDisabled(buttonTag(html, 'Stop OpenCode'))).toBe(false)
    expect(html).toContain('The start command failed.')
  })

  it('keeps forward lifecycle control on a hub device when a forward exists', () => {
    const html = renderCard(
      [
        harness({
          harnessId: 'one',
          online: false,
          transport: 'forward',
          host: { hostname: 'goose', installMethod: 'local' },
        }),
      ],
      [
        sshLink({
          adapters: [
            {
              harnessId: 'one',
              kind: 'opencode',
              label: 'OpenCode',
              state: 'stopped',
              online: false,
            },
          ],
        }),
      ],
      { hostname: 'goose' }
    )
    expect(html).toContain('aria-label="Start OpenCode"')
    expect(html).toContain('Start the reverse forward, then start this adapter.')
    expect(html).not.toContain('Start this adapter on the hub machine.')
  })
})

describe('HostResourceDevice', () => {
  it('shows normal disk paths when unmasked and supports custom titles', () => {
    const html = renderToStaticMarkup(
      <HostResourceDevice
        hostname="runner"
        connectionType="local"
        status="online"
        resources={sample()}
        now={NOW}
        masked={false}
        formatSampleAge={() => 'sampled moments ago'}
      />
    )

    expect(html).toContain('title="sampled moments ago"')
    expect(html).toContain('workspace: /srv/data (60%)')
    expect(html).not.toContain(PEEK_MASK)
  })

  it('lets a surface format disk titles directly', () => {
    const html = renderToStaticMarkup(
      <HostResourceDevice
        hostname="runner"
        connectionType="local"
        status="online"
        resources={sample()}
        now={NOW}
        formatDiskPath={(disk) => `mount ${disk.label}`}
      />
    )

    expect(html).toContain('workspace: mount workspace (60%)')
    expect(html).not.toContain('/srv/data')
  })
})

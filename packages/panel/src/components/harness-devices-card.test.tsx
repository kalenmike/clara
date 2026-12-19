import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HostResourceMetrics, PanelHarness } from '@clara/shared-types'
import { HostResourceDevice } from '@clara/ui/patterns/host-resources'
import { PEEK_MASK } from '../lib/peek.ts'
import { PeekProvider } from '../lib/peek-context.tsx'
import type { SshLinksState } from '../lib/use-ssh-links.ts'
import { HarnessDevicesCard } from './harness-devices-card.tsx'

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

function renderCard(harnesses: PanelHarness[]): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <HarnessDevicesCard harnesses={harnesses} sshLinks={sshLinks} now={NOW} />
    </PeekProvider>
  )
}

describe('HarnessDevicesCard', () => {
  it('renders host identity, resource bars, adapter marks, and masked disk paths', () => {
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
    expect(html).toContain('OpenCode · opencode')
    expect(html).toContain(PEEK_MASK)
    expect(html).not.toContain('/srv/data')
  })

  it('shows the offline and error failure states when no live sample is available', () => {
    const offline = renderCard([
      harness({
        harnessId: 'offline',
        online: false,
        host: { hostname: 'build-box', installMethod: 'ssh' },
        resources: sample(),
      }),
    ])
    expect(offline).toContain('Offline')
    expect(offline).toContain('No adapter on this host is connected.')
    expect(offline).not.toContain('role="progressbar"')

    const error = renderCard([
      harness({
        harnessId: 'error',
        host: { hostname: 'build-box', installMethod: 'ssh' },
      }),
    ])
    expect(error).toContain('Error')
    expect(error).toContain('An adapter is online but has not reported a resource sample.')
    expect(error).not.toContain('role="progressbar"')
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

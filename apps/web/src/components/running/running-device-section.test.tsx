import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type {
  ClaraHostResourceMetrics,
  ClaraRunningHarness,
  ClaraRunningTool,
  ClaraSpace,
} from '@clara/api-contract'
import type { RunningDevice, RunningThreadItem } from '@/features/running/running-tools'
import { RunningDeviceSection } from './running-device-section'

const NOW = Date.parse('2026-12-06T10:00:30.000Z')

const harness: ClaraRunningHarness = {
  harnessID: 'harness-a',
  kind: 'opencode',
  label: 'Dev box',
  hostInfo: { hostname: 'build-box', installMethod: 'ssh' },
  online: true,
  ok: true,
  createdAt: 1,
}

const resources: ClaraHostResourceMetrics = {
  sampledAt: '2026-12-06T10:00:00.000Z',
  platform: 'linux',
  arch: 'x64',
  cpu: {
    cores: 2,
    hostCores: 8,
    usagePercent: 80,
    source: 'cgroup',
  },
  memory: {
    totalBytes: 4 * 1024 ** 3,
    freeBytes: 2 * 1024 ** 3,
    usedPercent: 50,
    source: 'cgroup',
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
}

const device: RunningDevice = {
  key: 'host:build-box:ssh',
  hostname: 'build-box',
  normalizedHostname: 'build-box',
  connectionType: 'ssh',
  status: 'online',
  harnesses: [harness],
  resources,
  isHubMachine: true,
  isLocalMachine: false,
}

const tool: ClaraRunningTool = {
  id: 'cmd-1',
  harnessID: 'harness-a',
  thread: {
    id: 'thread-1',
    title: 'Fix the build',
    harnessProjectID: 'hp',
    spaceID: 's1',
    projectID: 'p1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    location: { directory: '/repo' },
  },
  name: 'bash',
  kind: 'command',
  status: 'running',
  command: 'pnpm test --watch',
  startedAt: 1_000,
  updatedAt: 1_000,
}

const spacesByID = new Map<string, ClaraSpace>([
  [
    's1',
    {
      id: 's1',
      name: 'Clara',
      time: { created: 1, updated: 2, active: 3 },
      projects: [
        {
          id: 'p1',
          spaceID: 's1',
          canonical: '/repo',
          name: 'Repo',
          time: { created: 1, updated: 2 },
          locations: [],
        },
      ],
    },
  ],
])

function render(tools: ClaraRunningTool[], showEmptyText = false): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <RunningDeviceSection
        device={device}
        tools={tools}
        harnesses={[harness]}
        spacesByID={spacesByID}
        now={NOW}
        showEmptyText={showEmptyText}
      />
    </MemoryRouter>
  )
}

describe('RunningDeviceSection', () => {
  it('renders the host card, resources, and flat running rows with Space/Project context', () => {
    const html = render([tool])

    expect(html).toContain('build-box')
    expect(html).toContain('ssh')
    expect(html).toContain('container')
    expect(html).toContain('2 of 8 cores')
    expect(html).toContain('80%')
    expect(html).toContain('2.0 GB / 4.0 GB')
    expect(html).toContain('60 GB / 100 GB')
    expect(html).toContain('pnpm test --watch')
    expect(html).toContain('Clara · Repo')
    expect(html).toContain('Dev box · build-box · SSH')
    expect(html).not.toContain('No running activity on this device.')
  })

  it('shows a subtle empty line under a device card with no rows', () => {
    const html = render([], true)

    expect(html).toContain('build-box')
    expect(html).toContain('No running activity on this device.')
    expect(html).not.toContain('pnpm test --watch')
  })

  it('shows the error state when an online adapter has no resource sample', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RunningDeviceSection
          device={{ ...device, status: 'error', resources: undefined }}
          tools={[]}
          harnesses={[harness]}
          spacesByID={spacesByID}
          now={NOW}
        />
      </MemoryRouter>
    )

    expect(html).toContain('data-status="error"')
    expect(html).toContain('Error: an adapter is online but has not reported a resource sample')
  })

  it('identifies the local machine card in combined scopes', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RunningDeviceSection
          device={{ ...device, isLocalMachine: true }}
          tools={[]}
          harnesses={[harness]}
          spacesByID={spacesByID}
          now={NOW}
        />
      </MemoryRouter>
    )

    expect(html).toContain('This machine')
  })

  it('renders running Thread rows with device and Space/Project context', () => {
    const item: RunningThreadItem = {
      harnessID: 'harness-a',
      thread: tool.thread,
      device,
      isSubagent: false,
    }
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RunningDeviceSection
          device={device}
          threads={[item]}
          harnesses={[harness]}
          spacesByID={spacesByID}
          now={NOW}
        />
      </MemoryRouter>
    )

    expect(html).toContain('Fix the build')
    expect(html).toContain('build-box · Clara · Repo')
    expect(html).toContain('href="/s/s1/t/thread-1"')
    expect(html).toContain('Running')
    expect(html).not.toContain('Subagent')
  })

  it('uses Thread-specific empty copy under a device card', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RunningDeviceSection
          device={device}
          threads={[]}
          harnesses={[harness]}
          spacesByID={spacesByID}
          now={NOW}
          showEmptyText
        />
      </MemoryRouter>
    )

    expect(html).toContain('No running Threads on this device.')
    expect(html).not.toContain('No running activity on this device.')
  })
})

import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraRunningTool, ClaraThread } from '@clara/api-contract'
import type { RunningDevice, RunningThreadItem } from '@/features/running/running-tools'
import { RunningDeviceList } from './running-device-list'

const localDevice: RunningDevice = {
  key: 'host:laptop:local',
  hostname: 'laptop',
  normalizedHostname: 'laptop',
  connectionType: 'local',
  status: 'online',
  harnesses: [],
  isHubMachine: false,
  isLocalMachine: true,
}

const remoteDevice: RunningDevice = {
  key: 'host:build-box:ssh',
  hostname: 'build-box',
  normalizedHostname: 'build-box',
  connectionType: 'ssh',
  status: 'online',
  harnesses: [],
  isHubMachine: true,
  isLocalMachine: false,
}

const deviceByHarnessID = new Map<string, RunningDevice>([
  ['local', localDevice],
  ['remote', remoteDevice],
])

const thread: ClaraThread = {
  id: 'thread-1',
  title: 'Fix the build',
  harnessProjectID: 'hp',
  spaceID: 's1',
  projectID: 'p1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  location: { directory: '/repo' },
}

const tool: ClaraRunningTool = {
  id: 'cmd-1',
  harnessID: 'local',
  thread,
  name: 'bash',
  kind: 'command',
  status: 'running',
  command: 'pnpm test',
  startedAt: 1_000,
  updatedAt: 1_000,
}

const threadItem: RunningThreadItem = {
  harnessID: 'local',
  thread,
  device: localDevice,
  isSubagent: false,
}

describe('RunningDeviceList', () => {
  it('renders combined local and remote devices in one list with the local machine identified', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RunningDeviceList
          view="commands"
          devices={[localDevice, remoteDevice]}
          tools={[tool]}
          deviceByHarnessID={deviceByHarnessID}
          harnesses={[]}
          spacesByID={new Map()}
          now={5_000}
          showEmptyText
        />
      </MemoryRouter>
    )

    expect(html).toContain('laptop')
    expect(html).toContain('build-box')
    expect(html).toContain('This machine')
    expect(html.indexOf('laptop')).toBeLessThan(html.indexOf('build-box'))
    expect(html).toContain('pnpm test')
    expect(html).toContain('No running activity on this device.')
  })

  it('renders Thread rows per device and Thread-specific empty copy for other devices', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RunningDeviceList
          view="threads"
          devices={[localDevice, remoteDevice]}
          threads={[threadItem]}
          deviceByHarnessID={deviceByHarnessID}
          harnesses={[]}
          spacesByID={new Map()}
          now={5_000}
          showEmptyText
        />
      </MemoryRouter>
    )

    expect(html).toContain('Fix the build')
    expect(html).toContain('laptop')
    expect(html).toContain('No running Threads on this device.')
    expect(html).not.toContain('No running activity on this device.')
  })
})

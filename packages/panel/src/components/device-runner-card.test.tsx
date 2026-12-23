import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraHarnessRunnerStatus } from '@clara/api-contract'
import type { PanelHarness } from '@clara/shared-types'
import type { HarnessDevice } from '../lib/harness-devices.ts'
import { PeekProvider } from '../lib/peek-context.tsx'
import { DeviceRunnerCardView } from './device-runner-card.tsx'

const NOW = Date.parse('2026-12-06T10:00:30.000Z')

function device(online = true): HarnessDevice {
  const harness: PanelHarness = {
    id: 'a',
    harnessId: 'a',
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'local',
    online,
    requiredProtocolVersion: 2,
    outdated: false,
    credentialConfigured: true,
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  }
  return {
    key: 'host:build-box:ssh',
    hostname: 'build-box',
    connectionType: 'ssh',
    harnesses: [harness],
    forwards: [],
    status: online ? 'online' : 'offline',
  }
}

function render(
  target: HarnessDevice,
  status?: ClaraHarnessRunnerStatus,
  pending?: 'start' | 'stop'
): string {
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <DeviceRunnerCardView
        device={target}
        loading={false}
        now={NOW}
        onDetails={() => undefined}
        onReload={() => undefined}
        onAction={() => undefined}
        {...(status ? { status } : {})}
        {...(pending ? { pending } : {})}
      />
    </PeekProvider>
  )
}

describe('DeviceRunnerCardView', () => {
  it('shows a running runner with its pid, workspaces, and a Stop button', () => {
    const html = render(device(), {
      state: 'running',
      enabled: true,
      pid: 42,
      startedAt: Date.parse('2026-12-06T10:00:00.000Z'),
      workspaces: ['/work/app', '/work/api'],
      consumers: 1,
      owner: 'opencode',
    })
    expect(html).toContain('sm:w-[17rem]')
    expect(html).toContain('Runner on build-box')
    expect(html).toContain('Running')
    expect(html).toContain('pid 42 · opencode')
    expect(html).toContain('2 workspaces · 1 consumer')
    expect(html).toContain('Started · ')
    expect(html).toContain('Stop the runner on build-box')
  })

  it('offers Start for a stopped runner', () => {
    const html = render(device(), { state: 'stopped', enabled: false, workspaces: [] })
    expect(html).toContain('Stopped')
    expect(html).toContain('Not running')
    expect(html).toContain('Start the runner on build-box')
  })

  it('disables the button on an offline device', () => {
    const html = render(device(false))
    expect(html).toContain('Offline')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Start<\/button>/)
    expect(html).not.toContain('Refresh the runner status')
  })

  it('shows progress while an action runs', () => {
    const html = render(device(), { state: 'running', enabled: true, workspaces: [] }, 'stop')
    expect(html).toContain('Stopping…')
  })

  it('opens details on every runner but blocks Start and Stop on the hub machine', () => {
    const hub = { ...device(), hub: { hostname: 'build-box' } }
    const running = render(hub, { state: 'running', enabled: true, pid: 42, workspaces: [] })
    expect(running).toContain('Runner details for build-box')
    expect(running).toMatch(/<button[^>]*disabled[^>]*>Stop<\/button>/)
    expect(running).toContain('clara runners stop')
    expect(running).not.toContain('Stop the runner on build-box')

    const other = render(device(), { state: 'running', enabled: true, workspaces: [] })
    expect(other).toContain('Runner details for build-box')
    expect(other).toContain('Stop the runner on build-box')
  })
})

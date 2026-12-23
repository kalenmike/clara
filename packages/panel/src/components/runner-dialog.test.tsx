import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ClaraApiError } from '@clara/api-client'
import type { ClaraHarnessRunnerStatus } from '@clara/api-contract'
import type { HarnessDevice } from '../lib/harness-devices.ts'
import { PeekProvider } from '../lib/peek-context.tsx'
import type { RunnerDetails } from '../lib/runner-details.ts'
import type { RunnerDetailsState } from '../lib/use-runner-details.ts'
import { RunnerDetailsBody } from './runner-dialog.tsx'

const NOW = Date.parse('2026-12-23T10:00:00.000Z')

const device: HarnessDevice = {
  key: 'host:build-box:ssh',
  hostname: 'build-box',
  connectionType: 'ssh',
  harnesses: [],
  forwards: [],
  status: 'online',
}

const details: RunnerDetails = {
  engine: { url: 'http://127.0.0.1:41000', reachable: true, error: null, route: 'proxy' },
  device: {
    managed: { pid: 42, startedAt: NOW - 60_000, workspaces: [] },
    lock: null,
    consumers: [],
    desired: [{ path: '/work/app' }],
    disabled: ['/work/old'],
    log: '/data/runner.log',
  },
  runners: [],
}

function render(
  state: Partial<RunnerDetailsState>,
  options: { device?: HarnessDevice; status?: ClaraHarnessRunnerStatus } = {}
): string {
  const report: RunnerDetailsState = {
    details: { loading: false },
    logs: { loading: false },
    available: true,
    loadDetails: () => undefined,
    loadLogs: () => undefined,
    stopWorkspace: async () => true,
    invalidate: () => undefined,
    ...state,
  }
  return renderToStaticMarkup(
    <PeekProvider secrets={[]}>
      <RunnerDetailsBody
        device={options.device ?? device}
        status={options.status}
        report={report}
        now={NOW}
        onStopWorkspace={() => undefined}
      />
    </PeekProvider>
  )
}

describe('RunnerDetailsBody', () => {
  it('shows an adapter runner with its own engine URL and workspace controls', () => {
    const html = render({ details: { value: details, loadedAt: NOW, loading: false } })
    expect(html).toContain('http://127.0.0.1:41000')
    expect(html).toContain('through the hub')
    expect(html).toContain('pid 42')
    expect(html).toContain('Stop workspace /work/app')
    expect(html).not.toContain('Stop workspace /work/old')
    expect(html).toContain('runner start --workspace /work/old')
    expect(html).toContain('Show logs')
    expect(html).not.toContain('Hub control')
  })

  it('adds the hub control rows on the hub machine', () => {
    const value: RunnerDetails = {
      ...details,
      hub: { enabled: true, base: '/work/base', wanted: [] },
      managers: { supervisorPid: 10, managerPid: null },
    }
    const html = render(
      { details: { value, loading: false } },
      { device: { ...device, hub: { hostname: 'build-box' } } }
    )
    expect(html).toContain('Hub control')
    expect(html).toContain('supervisor pid 10')
    expect(html).toContain('clara runners start --workspace /work/old')
  })

  it('falls back to the basic status of an older adapter', () => {
    const html = render(
      {
        details: {
          loading: false,
          error: new ClaraApiError(409, 'runner_unsupported', 'Update the adapter.'),
        },
      },
      { status: { state: 'running', enabled: true, pid: 7, workspaces: ['/work/app'] } }
    )
    expect(html).toContain('Update the adapters on this device')
    expect(html).toContain('pid 7')
    expect(html).not.toContain('Stop workspace')
    expect(html).not.toContain('Show logs')
  })

  it('keeps cached details beside a failed refresh and explains an offline device', () => {
    const failed = render({
      details: { value: details, loading: false, error: new Error('timed out') },
    })
    expect(failed).toContain('timed out')
    expect(failed).toContain('/work/app')
    expect(render({ available: false })).toContain('No adapter on this device is online')
  })
})

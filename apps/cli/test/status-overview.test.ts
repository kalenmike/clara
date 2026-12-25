import { afterEach, describe, expect, it } from 'vitest'
import { applyColorChoice } from '../src/ui/color.ts'
import {
  adapterDetailColumns,
  deviceDetailColumns,
  renderAdaptersDetail,
  renderDevicesDetail,
  renderServicesDetail,
  serviceDetailColumns,
  serviceEndpoint,
} from '../src/status/details.ts'
import {
  STATUS_SCHEMA_VERSION,
  buildStatusSnapshot,
  compareVersion,
  summarizeStatus,
  type AdapterSeed,
  type DeviceSeed,
  type ServiceSeed,
  type StatusSnapshot,
} from '../src/status/snapshot.ts'
import { displayWidth, renderStatusOverview } from '../src/status/summary.ts'
import { renderTable } from '../src/ui/table.ts'

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')

function service(name: ServiceSeed['name'], overrides: Partial<ServiceSeed> = {}): ServiceSeed {
  return {
    name,
    desired: name === 'hub',
    state: 'running',
    url: `http://127.0.0.1:${name === 'hub' ? 8792 : 8789}`,
    port: name === 'hub' ? 8792 : 8789,
    managed: true,
    version: '1.2.3',
    ...overrides,
  }
}

function device(device: string, overrides: Partial<DeviceSeed> = {}): DeviceSeed {
  return {
    key: device,
    device,
    runtime: 'host',
    connected: true,
    version: '1.2.3',
    ...overrides,
  }
}

function adapter(kind: string, overrides: Partial<AdapterSeed> = {}): AdapterSeed {
  return {
    key: kind,
    kind,
    device: 'hub',
    runtime: 'host',
    state: 'running',
    expectedVersion: '2.0.0',
    version: '1.2.3',
    ...overrides,
  }
}

function baseInput() {
  return {
    version: '1.2.3',
    services: [
      service('hub'),
      service('engine'),
      service('lab'),
      service('panel'),
      service('web'),
      service('voice'),
    ],
    devices: [device('hub', { runner: 'live' })],
    adapters: [adapter('opencode', { expectedVersion: '1.2.3' })],
  }
}

function snapshotWith(
  overrides: Partial<Parameters<typeof buildStatusSnapshot>[0]>
): StatusSnapshot {
  return buildStatusSnapshot({ ...baseInput(), ...overrides })
}

beforeEachColorNever()

afterEach(() => applyColorChoice('never'))

function beforeEachColorNever(): void {
  // Color choice is global process state in the CLI helpers.
  applyColorChoice('never')
}

describe('status snapshot drift and summary', () => {
  it('reproduces the planned active-only example from synthetic rows', () => {
    const snapshot = buildStatusSnapshot({
      version: '1.2.3',
      services: [
        service('hub'),
        service('engine'),
        service('lab'),
        service('panel'),
        service('web'),
        service('voice'),
      ],
      devices: [
        device('hub', { runner: 'live', version: '1.0.0' }),
        device('very-long-device-host-name', {
          runtime: 'container (docker)',
          connected: true,
          adapterOnline: true,
          version: '1.1.0',
        }),
        device('offline-a', { connected: false, version: '1.0.0' }),
        device('offline-b', { connected: false, version: '1.1.0' }),
        device('offline-c', { connected: false, version: '1.0.0' }),
      ],
      adapters: [
        adapter('opencode', { state: 'running', device: 'studio' }),
        adapter('claude', { state: 'stopped', expectedVersion: '2.0.0' }),
        adapter('pi', { state: 'stopped', expectedVersion: '2.0.0' }),
        adapter('remote-a', { state: 'unknown', expectedVersion: '2.0.0' }),
        adapter('remote-b', { state: 'stopped', expectedVersion: '2.0.0' }),
        adapter('remote-c', { state: 'stopped', expectedVersion: '2.0.0' }),
      ],
    })

    expect(snapshot.schemaVersion).toBe(STATUS_SCHEMA_VERSION)
    expect(summarizeStatus(snapshot)).toEqual(snapshot.summary)
    expect(snapshot.summary).toMatchObject({
      hub: { running: true, state: 'running' },
      services: { running: 5, total: 5 },
      devices: { connected: 2, total: 5 },
      adapters: { running: 1, total: 6 },
      drift: { services: 0, devices: 5, adapters: 6, total: 11 },
    })
    expect(snapshot.services).toHaveLength(6)
    expect(snapshot.devices).toHaveLength(5)
    expect(snapshot.adapters).toHaveLength(6)
    // All adapters differ from their installed expectation, even though the
    // actual version equals the command version.
    expect(snapshot.adapters.every((row) => row.drift)).toBe(true)
    expect(snapshot.adapters[0]?.expectedVersion).toBe('2.0.0')
    expect(snapshot.adapters[0]?.actualVersion).toBe('1.2.3')

    const overview = renderStatusOverview(snapshot)
    expect(overview.split('\n')[0]).toContain('hub host · up')
    expect(overview).toContain('Clara 1.2.3')
    expect(overview).toContain('hub host')
    expect(overview).toContain('SERVICES 5/5 running')
    expect(overview).toContain('DEVICES 2/5 connected')
    expect(overview).toContain('ADAPTERS 1/6 running')
    expect(overview).toContain('http://127.0.0.1:8789')
    expect(overview).toContain('very-long-device-host-name')
    expect(overview).toContain('container (docker)')
    expect(overview).toContain('studio')
    expect(overview).not.toContain('offline-a')
    expect(overview).not.toContain('remote-a')
    expect(overview).toContain('Drift: services (none) · devices 5 · adapters 6')
  })

  it('keeps full counts and drift across hidden rows while rendering only up resources', () => {
    const snapshot = buildStatusSnapshot({
      version: '1.2.3',
      services: [
        service('hub'),
        service('engine'),
        service('lab', { state: 'stopped', version: '1.0.0' }),
        service('panel'),
        service('web', { state: 'failed' }),
        service('voice', { state: 'stopped' }),
      ],
      devices: [
        device('hub', { runner: 'live' }),
        device('down-one', { connected: false, version: '1.0.0' }),
      ],
      adapters: [
        adapter('opencode', { state: 'running', expectedVersion: '1.2.3' }),
        adapter('claude', { state: 'stopped', expectedVersion: '2.0.0' }),
      ],
    })

    expect(snapshot.summary).toMatchObject({
      services: { running: 2, total: 5 },
      devices: { connected: 1, total: 2 },
      adapters: { running: 1, total: 2 },
      drift: { services: 1, devices: 1, adapters: 1 },
    })
    const overview = renderStatusOverview(snapshot)
    expect(overview).toContain('SERVICES 2/5 running')
    expect(overview).not.toMatch(/\blab\b/)
    expect(overview).not.toMatch(/\bweb\b/)
    expect(overview).not.toContain('down-one')
    expect(overview).not.toContain('claude')
    expect(overview).toContain('Drift: services 1 · devices 1 · adapters 1')
  })

  it('aligns every section second column with one visible label width', () => {
    const snapshot = buildStatusSnapshot({
      version: '1.2.3',
      services: [
        service('hub'),
        service('engine'),
        service('lab'),
        service('panel'),
        service('web'),
      ],
      devices: [device('a-very-long-device-name-that-would-push-columns', { runner: 'live' })],
      adapters: [adapter('opencode', { expectedVersion: '1.2.3' })],
    })
    const lines = renderStatusOverview(snapshot).split('\n')
    const rowLines = lines.filter((line) => line.startsWith('  '))
    const labels = snapshot.services
      .filter((row) => row.name !== 'hub')
      .map((row) => row.name)
      .concat(snapshot.devices.filter((row) => row.connected).map((row) => row.device))
      .concat(snapshot.adapters.filter((row) => row.running).map((row) => row.kind))
    const width = Math.max(...labels.map((label) => displayWidth(label)))
    for (const line of rowLines) {
      // Two-space indent, padded label, two-space separator, then the value.
      expect(line.slice(2 + width + 2).trim().length).toBeGreaterThan(0)
      expect(line.charAt(2 + width)).toBe(' ')
      expect(line.charAt(2 + width + 1)).toBe(' ')
    }

    applyColorChoice('always')
    const colored = renderStatusOverview(snapshot)
    expect(colored).toContain('\u001b[')
    for (const line of colored.split('\n').filter((entry) => entry.startsWith('  '))) {
      const plain = line.replace(ANSI, '')
      expect(plain.slice(2 + width + 2).trim().length).toBeGreaterThan(0)
      expect(plain.charAt(2 + width)).toBe(' ')
      expect(plain.charAt(2 + width + 1)).toBe(' ')
    }
  })

  it('treats unknown versions as not drift and uses adapter expectations', () => {
    expect(compareVersion(undefined, '1.2.3').drift).toBe(false)
    expect(compareVersion('-', '1.2.3').drift).toBe(false)
    expect(compareVersion('', '1.2.3').drift).toBe(false)
    expect(compareVersion('1.2.3', undefined).drift).toBe(false)
    expect(compareVersion('1.2.3', '0.0.0').drift).toBe(false)
    expect(compareVersion('1.2.3', '1.2.3').drift).toBe(false)
    expect(compareVersion('1.0.0', '1.2.3').drift).toBe(true)

    const snapshot = buildStatusSnapshot({
      version: '9.9.9',
      services: [service('hub', { version: '9.9.9' }), service('engine', { version: '9.9.9' })],
      devices: [
        device('unknown-device', { connected: false, version: undefined }),
        device('old-device', { connected: false, version: '1.0.0' }),
      ],
      adapters: [
        adapter('matching', { expectedVersion: '1.0.0', version: '1.0.0' }),
        adapter('no-expectation', { expectedVersion: undefined, version: '9.9.9' }),
        adapter('old-adapter', { expectedVersion: '2.0.0', version: '9.9.9' }),
      ],
    })
    expect(snapshot.summary.drift).toMatchObject({
      services: 0,
      devices: 1,
      adapters: 1,
    })
    expect(snapshot.services.find((row) => row.name === 'engine')?.drift).toBe(false)
    // The adapter expectation is installed package version, not the CLI version.
    expect(snapshot.adapters.find((row) => row.kind === 'matching')?.drift).toBe(false)
    expect(snapshot.adapters.find((row) => row.kind === 'no-expectation')?.drift).toBe(false)
    expect(snapshot.adapters.find((row) => row.kind === 'old-adapter')?.drift).toBe(true)
  })
})

describe('status overview formatting', () => {
  it('shows a red down hub-server and active-only sections when down', () => {
    const snapshot = snapshotWith({
      services: [service('hub', { state: 'stopped' }), service('engine', { state: 'stopped' })],
      devices: [device('hub', { connected: false, version: '1.2.3' })],
      adapters: [],
    })
    const overview = renderStatusOverview(snapshot)
    expect(overview.split('\n')[0]).toContain('hub host · down')
    expect(overview).not.toContain(' hub host · up')
    expect(overview).toContain('SERVICES 0/5 running')
    expect(overview).toContain('DEVICES 0/1 connected')
    expect(overview).toContain('ADAPTERS 0/0 running')
    expect(overview).toContain('Drift: services (none) · devices (none) · adapters (none)')
  })

  it('uses the highest-priority non-loopback bind endpoint', () => {
    const entry = service('engine', {
      url: 'http://127.0.0.1:8789',
      bindHost: '10.0.0.5',
      port: 8789,
    })
    const snapshot = snapshotWith({
      services: [service('hub'), entry],
    })
    expect(serviceEndpoint(snapshot.services[1]!)).toBe('http://10.0.0.5:8789')
    const overview = renderStatusOverview(snapshot)
    expect(overview).toContain('http://10.0.0.5:8789')
    expect(overview).not.toContain('http://127.0.0.1:8789')
  })

  it('colors up green and down red when color is enabled', () => {
    applyColorChoice('always')
    const up = renderStatusOverview(snapshotWith({}))
    expect(up).toContain('\u001b[32m')
    expect(up).not.toContain('\u001b[31m')
    const down = renderStatusOverview(
      snapshotWith({
        services: [service('hub', { state: 'stopped' }), service('engine', { state: 'stopped' })],
      })
    )
    expect(down).toContain('\u001b[31m')

    const details = renderServicesDetail(
      snapshotWith({
        services: [service('hub', { state: 'failed' }), service('engine', { state: 'stopped' })],
      })
    )
    expect(details).toContain('\u001b[31m')

    applyColorChoice('never')
    expect(renderStatusOverview(snapshotWith({}))).not.toMatch(ANSI)
  })

  it('shows expected and actual versions with markers in detailed tables', () => {
    const snapshot = snapshotWith({
      services: [
        service('hub'),
        service('engine', { version: '1.0.0' }),
        service('lab', { version: '1.2.3' }),
        service('panel', { state: 'stopped', version: '1.0.0' }),
        service('web'),
      ],
      devices: [
        device('old-device', { runner: 'live', version: '1.0.0' }),
        device('current-device', { runner: 'live', version: '1.2.3' }),
      ],
      adapters: [
        adapter('opencode', { expectedVersion: '2.0.0', version: '1.2.3' }),
        adapter('claude', {
          state: 'stopped',
          expectedVersion: '1.0.0',
          version: '1.0.0',
        }),
      ],
    })

    const services = renderServicesDetail(snapshot)
    expect(services).toContain('EXPECTED')
    expect(services).toContain('1.0.0*')
    expect(services).toContain('1.2.3')
    expect(services).toContain('panel')
    expect(services).toContain('stopped')

    const devices = renderDevicesDetail(snapshot)
    expect(devices).toContain('CONNECTION')
    expect(devices).toContain('EXPECTED')
    expect(devices).toContain('1.0.0*')
    expect(devices).toContain('current-device')

    const adapters = renderAdaptersDetail(snapshot)
    expect(adapters).toContain('DEVICE')
    expect(adapters).toContain('EXPECTED')
    expect(adapters).toContain('2.0.0')
    expect(adapters).toContain('1.2.3*')
    expect(adapters).toContain('stopped')

    // Column definitions stay pure and reusable.
    expect(renderTable(snapshot.services, serviceDetailColumns())).toContain('SERVICE')
    expect(renderTable(snapshot.devices, deviceDetailColumns())).toContain('DEVICE')
    expect(renderTable(snapshot.adapters, adapterDetailColumns())).toContain('ADAPTER')
  })
})

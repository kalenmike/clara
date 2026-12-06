import { beforeEach, describe, expect, it } from 'vitest'
import type { ServiceStatus } from '../src/service/lifecycle.ts'
import {
  endpointNote,
  formatVersion,
  runnerStateCell,
  statusColumns,
  versionNote,
} from '../src/service/status-view.ts'
import { applyColorChoice } from '../src/ui/color.ts'
import { renderTable } from '../src/ui/table.ts'

const expected = { version: '0.2.0', protocol: 4 }

function service(overrides: Partial<ServiceStatus> = {}): ServiceStatus {
  return {
    name: 'hub',
    state: 'running',
    pid: 4321,
    url: 'http://127.0.0.1:8790',
    port: 8790,
    uptimeMs: 65_000,
    restarts: 0,
    managed: true,
    ...overrides,
  }
}

beforeEach(() => applyColorChoice('never'))

describe('status columns', () => {
  it('shows the version and protocol a service reports', () => {
    const [header, row] = renderTable(
      [service({ version: '0.2.0', protocol: 4 })],
      statusColumns(expected)
    ).split('\n')
    expect(header).toContain('VERSION')
    expect(header).toContain('PROTOCOL')
    expect(row).toContain('0.2.0')
    expect(row).toMatch(/\s4\s/)
  })

  it('leaves unknown values blank instead of guessing', () => {
    const row = renderTable([service()], statusColumns(expected)).split('\n')[1]
    expect(row).toMatch(/\s-\s+-\s/)
  })

  it('marks and explains an endpoint chosen from a wildcard bind', () => {
    const services = [service({ url: 'http://192.168.1.20:8790', wildcardBind: true })]
    const row = renderTable(services, statusColumns(expected)).split('\n')[1]
    expect(row).toContain('http://192.168.1.20:8790*')
    expect(endpointNote(services)).toContain('listening on all interfaces')
  })

  it('marks a service that differs from this command', () => {
    const table = renderTable([service({ version: '0.1.0', protocol: 3 })], statusColumns(expected))
    expect(table.split('\n')[1]).toContain('0.1.0*')
    expect(table.split('\n')[1]).toContain('3*')
  })

  it('explains a version mismatch and how to switch the stack', () => {
    const note = versionNote([service({ version: '0.1.0' })], expected.version)
    expect(note).toContain('different build')
    expect(note).toContain('clara restart')
  })

  it('has no version note when every service matches', () => {
    expect(versionNote([service({ version: expected.version })], expected.version)).toBeUndefined()
  })

  it('matches a dev-tagged build of this command', () => {
    const dev = { version: '0.1.0-dev+abc1234', protocol: 4 }
    const row = renderTable(
      [service({ version: dev.version, protocol: 4 })],
      statusColumns(dev)
    ).split('\n')[1]
    expect(row).toContain('0.1.0-dev+abc1234')
    expect(row).not.toContain('0.1.0-dev+abc1234*')
  })
})

describe('formatVersion', () => {
  it('marks a version that differs from this command', () => {
    expect(formatVersion('0.1.0', '0.2.0')).toBe('0.1.0*')
  })

  it('leaves a matching version alone', () => {
    expect(formatVersion('0.2.0', '0.2.0')).toBe('0.2.0')
  })

  it('does not judge an unknown command version', () => {
    expect(formatVersion('0.1.0', '0.0.0')).toBe('0.1.0')
  })

  it('leaves a missing version as a dash', () => {
    expect(formatVersion(undefined, '0.2.0')).toBe('-')
    expect(formatVersion('-', '0.2.0')).toBe('-')
  })
})

describe('runnerStateCell', () => {
  it('leaves a missing runner as a dash', () => {
    expect(runnerStateCell(undefined)).toBe('-')
  })

  it('labels a live runner', () => {
    expect(runnerStateCell('live')).toContain('live')
  })
})

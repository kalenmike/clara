import { describe, expect, it } from 'vitest'
import { harnessHostSummary, resolveHostIDs, type HarnessHost } from '../src/host.ts'

describe('harnessHostSummary', () => {
  it('returns the machine hostname for a local adapter', () => {
    expect(harnessHostSummary({ hostname: 'build-box', installMethod: 'local' })).toBe('build-box')
  })

  it('adds the install path for SSH and Docker', () => {
    expect(harnessHostSummary({ hostname: 'prod', installMethod: 'ssh' })).toBe('prod · SSH')
    expect(harnessHostSummary({ hostname: '3f2a1b', installMethod: 'docker' })).toBe(
      '3f2a1b · Docker'
    )
  })

  it('falls back to a container label when the hostname is missing', () => {
    expect(harnessHostSummary({ container: { runtime: 'docker' }, installMethod: 'docker' })).toBe(
      'container · Docker'
    )
  })

  it('returns undefined without a host report', () => {
    expect(harnessHostSummary(undefined)).toBeUndefined()
    expect(harnessHostSummary({} as HarnessHost)).toBeUndefined()
  })
})

describe('resolveHostIDs', () => {
  const group = (hosts: Record<string, HarnessHost | undefined>) =>
    Object.fromEntries(
      resolveHostIDs(Object.entries(hosts).map(([id, host]) => ({ id, ...(host ? { host } : {}) })))
    )

  it('groups adapters by device ID whatever their hostname or install method', () => {
    const ids = group({
      a: { deviceID: 'd1', hostname: 'mac.local', installMethod: 'local' },
      b: { deviceID: 'd1', hostname: 'mac.lan', installMethod: 'ssh' },
      c: { deviceID: 'd2', hostname: 'mac.local', installMethod: 'local' },
    })
    expect(ids.a).toBe(ids.b)
    expect(ids.c).not.toBe(ids.a)
  })

  it('keeps a container apart from the machine whose config it mounts', () => {
    const ids = group({
      machine: { deviceID: 'd1', hostname: 'box' },
      container: { deviceID: 'd1', hostname: '3f2a1b', container: { runtime: 'docker' } },
    })
    expect(ids.machine).not.toBe(ids.container)
  })

  it('joins an older adapter to the one matching device', () => {
    const ids = group({ next: { deviceID: 'd1', hostname: 'box' }, older: { hostname: 'box' } })
    expect(ids.older).toBe(ids.next)
  })

  it('does not guess between two devices that share a hostname', () => {
    const ids = group({
      a: { deviceID: 'd1', hostname: 'box' },
      b: { deviceID: 'd2', hostname: 'box' },
      older: { hostname: 'box' },
    })
    expect(new Set(Object.values(ids)).size).toBe(3)
  })

  it('falls back to hostname and install method, then to the adapter', () => {
    const ids = group({
      a: { hostname: 'box', installMethod: 'local' },
      b: { hostname: 'box' },
      ssh: { hostname: 'box', installMethod: 'ssh' },
      unknown: undefined,
    })
    expect(ids.a).toBe(ids.b)
    expect(ids.ssh).not.toBe(ids.a)
    expect(ids.unknown).toBe('harness:unknown')
  })
})

import { describe, expect, it } from 'vitest'
import type {
  PanelAgentInfo,
  PanelHarness,
  PanelRegistryPackage,
  PanelSnapshot,
} from '@clara/shared-types'
import {
  filterStorePackages,
  packageCurrentVersion,
  packageUpdate,
  storeSectionUpdates,
} from './store.ts'

function harness(overrides: Partial<PanelHarness> = {}): PanelHarness {
  return {
    id: 'harness-a',
    harnessId: 'harness-a',
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'local',
    online: true,
    requiredProtocolVersion: 2,
    protocolVersion: 2,
    outdated: false,
    credentialConfigured: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function pkg(overrides: Partial<PanelRegistryPackage> = {}): PanelRegistryPackage {
  return {
    registryId: 'official',
    provider: 'clara',
    section: 'adapters',
    product: 'opencode',
    name: 'OpenCode adapter',
    latestVersion: '0.2.0',
    versions: ['0.2.0'],
    sourceCount: 1,
    priority: 100,
    trusted: true,
    signed: true,
    stale: false,
    ...overrides,
  }
}

function agent(version: string): PanelAgentInfo {
  return {
    version,
    protocol: 2,
    startedAt: '2026-01-01T00:00:00.000Z',
    uptimeMs: 1_000,
    pid: 1,
    node: '22',
    platform: 'linux',
    arch: 'x64',
    memoryRssBytes: 1,
    configPath: '/home/clara/.config/clara/config.json',
    configDir: '/home/clara/.config/clara',
    pairedDevices: 0,
    stopped: false,
    container: false,
  }
}

function snapshot(overrides: Partial<PanelSnapshot> = {}): PanelSnapshot {
  return {
    agent: agent('0.1.0'),
    harnesses: [],
    ...overrides,
  } as unknown as PanelSnapshot
}

const packages = [
  pkg({
    section: 'adapters',
    product: 'opencode',
    name: 'OpenCode adapter',
    description: 'Connects the OpenCode harness',
  }),
  pkg({
    section: 'themes',
    product: 'midnight',
    name: 'Midnight',
    description: 'Dark palette for the web client',
  }),
]

describe('filterStorePackages', () => {
  it('matches name, description, and product id case-insensitively', () => {
    expect(filterStorePackages(packages, 'all', 'opencode')).toEqual([packages[0]])
    expect(filterStorePackages(packages, 'all', 'palette')).toEqual([packages[1]])
    expect(filterStorePackages(packages, 'all', 'MIDNIGHT')).toEqual([packages[1]])
  })

  it('returns every package for a blank search and filters by section', () => {
    expect(filterStorePackages(packages, 'all', '   ')).toEqual(packages)
    expect(filterStorePackages(packages, 'themes', '')).toEqual([packages[1]])
    expect(filterStorePackages(packages, 'adapters', 'midnight')).toEqual([])
  })
})

describe('packageCurrentVersion', () => {
  it('reads the hub version for core packages', () => {
    expect(
      packageCurrentVersion(
        pkg({ section: 'core', product: 'clara' }),
        snapshot({ agent: agent('1.2.3') })
      )
    ).toBe('1.2.3')
  })

  it('picks the newest non-forgotten adapter that reports a version', () => {
    const current = packageCurrentVersion(
      pkg(),
      snapshot({
        harnesses: [
          harness({
            id: 'old',
            harnessId: 'old',
            adapterVersion: '0.1.0',
            lastSeenAt: '2026-01-01T00:00:00.000Z',
          }),
          harness({
            id: 'new',
            harnessId: 'new',
            adapterVersion: '0.2.0',
            lastSeenAt: '2026-01-03T00:00:00.000Z',
          }),
          harness({
            id: 'forgotten',
            harnessId: 'forgotten',
            adapterVersion: '0.3.0',
            lastSeenAt: '2026-01-05T00:00:00.000Z',
            forgottenAt: '2026-01-06T00:00:00.000Z',
          }),
          harness({
            id: 'missing',
            harnessId: 'missing',
            lastSeenAt: '2026-01-06T00:00:00.000Z',
          }),
        ],
      })
    )
    expect(current).toBe('0.2.0')
  })

  it('falls back to updatedAt when an adapter never reported lastSeenAt', () => {
    const current = packageCurrentVersion(
      pkg(),
      snapshot({
        harnesses: [
          harness({
            id: 'seen',
            harnessId: 'seen',
            adapterVersion: '0.1.0',
            lastSeenAt: '2026-01-02T00:00:00.000Z',
          }),
          harness({
            id: 'updated',
            harnessId: 'updated',
            adapterVersion: '0.2.0',
            updatedAt: '2026-01-04T00:00:00.000Z',
          }),
        ],
      })
    )
    expect(current).toBe('0.2.0')
  })

  it('returns undefined for sections without a detectable version', () => {
    expect(packageCurrentVersion(pkg({ section: 'themes' }), snapshot())).toBeUndefined()
    expect(packageCurrentVersion(pkg(), snapshot())).toBeUndefined()
  })
})

describe('packageUpdate', () => {
  it('compares adapters and core against their latest versions', () => {
    const snap = snapshot({
      agent: agent('1.0.0'),
      harnesses: [harness({ adapterVersion: '0.1.0' })],
    })

    expect(packageUpdate(pkg({ latestVersion: '0.2.0' }), snap)).toEqual({
      current: '0.1.0',
      available: true,
    })
    expect(
      packageUpdate(pkg({ section: 'core', product: 'clara', latestVersion: '2.0.0' }), snap)
    ).toEqual({ current: '1.0.0', available: true })
  })

  it('never reports an update without a current version or for other sections', () => {
    expect(packageUpdate(pkg({ latestVersion: '0.2.0' }), snapshot())).toEqual({ available: false })
    expect(packageUpdate(pkg({ section: 'themes', latestVersion: '9.9.9' }), snapshot())).toEqual({
      available: false,
    })
  })

  it('follows the newest lower-priority release and never badges a downgrade', () => {
    const snap = snapshot({
      harnesses: [harness({ adapterVersion: '0.2.0' })],
    })
    const updated = pkg({
      registryId: 'dev',
      priority: 10,
      latestVersion: '0.3.0',
      publishedAt: '2026-01-02T00:00:00.000Z',
      sourceCount: 2,
    })
    expect(packageUpdate(updated, snap)).toEqual({ current: '0.2.0', available: true })
    expect(
      packageUpdate(updated, snapshot({ harnesses: [harness({ adapterVersion: '0.4.0' })] }))
    ).toEqual({ current: '0.4.0', available: false })
  })

  it('uses install and publish timestamps for development builds', () => {
    const snap = snapshot({
      harnesses: [
        harness({
          adapterVersion: '0.2.0-dev+abc',
          adapterInstalledAt: '2026-01-01T00:00:00.000Z',
        }),
      ],
    })
    expect(
      packageUpdate(
        pkg({
          latestVersion: '0.2.0-dev+def',
          publishedAt: '2026-01-02T00:00:00.000Z',
        }),
        snap
      )
    ).toEqual({ current: '0.2.0-dev+abc', available: true })
  })
})

describe('storeSectionUpdates', () => {
  it('counts updates per section and ignores unknown current versions', () => {
    const counts = storeSectionUpdates(
      [
        pkg({ section: 'adapters', product: 'opencode', latestVersion: '0.2.0' }),
        pkg({ section: 'adapters', product: 'claude', latestVersion: '9.0.0' }),
        pkg({ section: 'core', product: 'clara', latestVersion: '2.0.0' }),
        pkg({ section: 'themes', product: 'midnight', latestVersion: '9.0.0' }),
      ],
      snapshot({
        agent: agent('1.0.0'),
        harnesses: [harness({ adapterVersion: '0.1.0' })],
      })
    )

    expect(counts).toEqual({
      core: 1,
      interfaces: 0,
      adapters: 1,
      plugins: 0,
      themes: 0,
    })
  })
})

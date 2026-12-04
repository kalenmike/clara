import { describe, expect, it } from 'vitest'
import {
  parseRegistryMasterIndex,
  parseRegistryPackageManifest,
  parseRegistryProviderIndex,
  parseRegistrySectionIndex,
  parseRegistryVersionManifest,
  RegistryValidationError,
} from '../src/schema.ts'

const ref = { url: 'core/index.json', sha256: 'a'.repeat(64) }

describe('registry schemas', () => {
  it('parses a master index with optional sections and normalizes hashes', () => {
    const master = parseRegistryMasterIndex({
      schemaVersion: 1,
      sections: { core: { url: ref.url, sha256: 'A'.repeat(64) } },
    })
    expect(master.sections.core?.sha256).toBe('a'.repeat(64))
    expect(master.sections.adapters).toBeUndefined()
  })

  it('requires core and rejects unknown sections', () => {
    expect(() => parseRegistryMasterIndex({ schemaVersion: 1, sections: {} })).toThrow(
      /index\.sections\.core is required/
    )
    expect(() => parseRegistryMasterIndex({ schemaVersion: 1, sections: { tools: ref } })).toThrow(
      /is not a registry section/
    )
  })

  it('keeps core provider-less and provider sections package-scoped', () => {
    const core = parseRegistrySectionIndex({
      schemaVersion: 1,
      section: 'core',
      packages: { 'theme-default': ref },
    })
    expect(core.provider).toBeUndefined()
    expect(() =>
      parseRegistrySectionIndex({
        schemaVersion: 1,
        section: 'core',
        provider: 'clara',
        packages: {},
      })
    ).toThrow(/provider must be absent for core/)

    const section = parseRegistrySectionIndex({
      schemaVersion: 1,
      section: 'adapters',
      providers: { clara: ref },
    })
    expect(section.providers?.clara).toEqual(ref)
    expect(() =>
      parseRegistrySectionIndex({ schemaVersion: 1, section: 'adapters', packages: {} })
    ).toThrow(/needs a provider/)
  })

  it('parses provider metadata and its section refs', () => {
    const provider = parseRegistryProviderIndex({
      schemaVersion: 1,
      provider: { id: 'clara', name: 'Clara', homepage: 'https://clara.test' },
      sections: { adapters: ref },
    })
    expect(provider.provider.name).toBe('Clara')
    expect(provider.sections.adapters).toEqual(ref)
    expect(() =>
      parseRegistryProviderIndex({
        schemaVersion: 1,
        provider: { id: 'clara', name: 'Clara' },
        sections: { core: ref },
      })
    ).toThrow(/not a provider section/)
  })

  it('parses package and version manifests with artifacts, themes, and plugins', () => {
    const manifest = parseRegistryPackageManifest({
      schemaVersion: 1,
      section: 'adapters',
      provider: 'clara',
      product: 'opencode',
      name: 'OpenCode',
      latest: '1.2.3',
      versions: { '1.2.3': ref },
    })
    expect(manifest.provider).toBe('clara')
    expect(manifest.latest).toBe('1.2.3')
    expect(() =>
      parseRegistryPackageManifest({
        schemaVersion: 1,
        section: 'adapters',
        provider: 'clara',
        product: 'opencode',
        name: 'OpenCode',
        latest: '2.0.0',
        versions: { '1.2.3': ref },
      })
    ).toThrow(/package\.latest must name a listed version/)

    const version = parseRegistryVersionManifest({
      schemaVersion: 1,
      section: 'plugins',
      provider: 'clara',
      product: 'notify',
      version: '1.0.0',
      artifacts: {
        'linux-x64': {
          url: 'plugin.tar.gz',
          sha256: 'b'.repeat(64),
          size: 12,
        },
      },
      install: { url: 'install.sh', sha256: 'c'.repeat(64) },
      themes: [
        {
          file: 'themes/night.json',
          sha256: 'd'.repeat(64),
          id: 'night',
          name: 'Night',
          variant: 'dark',
        },
      ],
      plugins: [
        {
          id: 'notify',
          target: 'linux-x64',
          url: 'plugins/notify.js',
          sha256: 'e'.repeat(64),
          size: 10,
        },
      ],
    })
    expect(version.artifacts?.['linux-x64']?.size).toBe(12)
    expect(version.themes?.[0]?.variant).toBe('dark')
    expect(version.plugins?.[0]?.target).toBe('linux-x64')
  })

  it('rejects unsafe theme paths and invalid artifact sizes', () => {
    expect(() =>
      parseRegistryVersionManifest({
        schemaVersion: 1,
        section: 'themes',
        provider: 'clara',
        product: 'night',
        version: '1.0.0',
        themes: [{ file: '../secret.json', sha256: 'a'.repeat(64) }],
      })
    ).toThrow(RegistryValidationError)
    expect(() =>
      parseRegistryVersionManifest({
        schemaVersion: 1,
        section: 'core',
        product: 'theme',
        version: '1.0.0',
        artifacts: { 'linux-x64': { url: 'a', sha256: 'a'.repeat(64), size: 0 } },
      })
    ).toThrow(/positive integer/)
  })

  it('rejects provider fields on core and missing fields on provider packages', () => {
    expect(() =>
      parseRegistryVersionManifest({
        schemaVersion: 1,
        section: 'core',
        provider: 'clara',
        product: 'theme',
        version: '1.0.0',
      })
    ).toThrow(/provider must be absent for core/)
    expect(() =>
      parseRegistryPackageManifest({
        schemaVersion: 1,
        section: 'adapters',
        product: 'opencode',
        name: 'OpenCode',
        versions: { '1.0.0': ref },
      })
    ).toThrow(/package\.provider/)
  })
})

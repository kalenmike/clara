import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  isValidPublicKey,
  parseRegistryMasterIndex,
  verifyDetachedSignature,
} from '@clara/registry'
import { checkRegistry } from '../src/check.ts'
import { coreReleaseFrom } from '../src/materials.ts'
import { parseInstallerProjection } from '../src/installers.ts'
import { buildFixtureRegistry, TEST_BASE_URL, THEMES_DIR } from './helpers.ts'
import { createFixtureReleaseHistory, createFixtureReleases } from '../src/fixtures.ts'

describe('registry generation', () => {
  it('writes the complete v1 tree', () => {
    const fixture = buildFixtureRegistry()
    try {
      for (const file of [
        'index.html',
        '_headers',
        '_redirects',
        'v1/index.json',
        'v1/index.json.sig',
        'v1/public-key.txt',
        'v1/core/index.json',
        'v1/core/index.json.sig',
        'v1/core/install.json',
        'v1/core/install.json.sig',
        'v1/install',
        'v1/install.ps1',
        'v1/core/clara/index.json',
        'v1/core/clara/0.1.0.json',
        'v1/core/clara/0.2.0.json',
        'v1/interfaces/index.json',
        'v1/adapters/index.json',
        'v1/plugins/index.json',
        'v1/themes/index.json',
        'v1/providers/clara/index.json',
        'v1/providers/clara/interfaces/index.json',
        'v1/providers/clara/interfaces/desktop/0.1.0.json',
        'v1/providers/clara/interfaces/desktop/0.2.0.json',
        'v1/providers/clara/interfaces/tui/index.json',
        'v1/providers/clara/interfaces/tui/0.1.0.json',
        'v1/providers/clara/interfaces/tui/0.2.0.json',
        'v1/providers/clara/adapters/opencode/index.json',
        'v1/providers/clara/adapters/opencode/0.1.0.json',
        'v1/providers/clara/adapters/opencode/0.2.0.json',
        'v1/providers/clara/adapters/opencode/0.2.1.json',
        'v1/providers/clara/adapters/opencode/0.2.1/install.sh',
        'v1/providers/clara/adapters/claude/0.3.0.json',
        'v1/providers/clara/adapters/pi/0.1.1.json',
        'v1/providers/clara/themes/aurora/index.json',
      ]) {
        expect(existsSync(join(fixture.dir, file)), file).toBe(true)
      }
    } finally {
      fixture.cleanup()
    }
  })

  it('signs the master, core index, and installer projection', () => {
    const fixture = buildFixtureRegistry()
    try {
      const publicKey = readFileSync(join(fixture.dir, 'v1/public-key.txt'), 'utf8').trim()
      expect(isValidPublicKey(publicKey)).toBe(true)
      for (const rel of ['index.json', 'core/index.json', 'core/install.json']) {
        const bytes = readFileSync(join(fixture.dir, 'v1', rel))
        const signature = readFileSync(join(fixture.dir, 'v1', `${rel}.sig`), 'utf8')
        expect(verifyDetachedSignature(bytes, signature, publicKey), rel).toBe(true)
      }
    } finally {
      fixture.cleanup()
    }
  })

  it('builds a valid hash chain', () => {
    const fixture = buildFixtureRegistry()
    try {
      const result = checkRegistry({ dir: fixture.dir, baseUrl: TEST_BASE_URL })
      expect(result.problems).toEqual([])
      expect(result.packageCount).toBe(13)
      expect(result.versionCount).toBe(20)
    } finally {
      fixture.cleanup()
    }
  })

  it('projects the latest core artifacts into the installer document', () => {
    const fixture = buildFixtureRegistry()
    try {
      const projection = parseInstallerProjection(
        JSON.parse(readFileSync(join(fixture.dir, 'v1/core/install.json'), 'utf8'))
      )
      expect(projection.version).toBe('0.2.0')
      expect(Object.keys(projection.artifacts)).toHaveLength(8)
      const shell = readFileSync(join(fixture.dir, 'v1/install'), 'utf8')
      const powershell = readFileSync(join(fixture.dir, 'v1/install.ps1'), 'utf8')
      expect(shell).toContain('core/install.json')
      expect(shell).toContain(TEST_BASE_URL)
      expect(shell).not.toContain('__CLARA_')
      expect(powershell).toContain(TEST_BASE_URL)
      expect(powershell).not.toContain('__CLARA_')
    } finally {
      fixture.cleanup()
    }
  })

  it('publishes every version newest-first with a stable latest', () => {
    const fixture = buildFixtureRegistry()
    try {
      const core = JSON.parse(
        readFileSync(join(fixture.dir, 'v1/core/clara/index.json'), 'utf8')
      ) as { latest: string; versions: Record<string, { url: string }> }
      expect(core.latest).toBe('0.2.0')
      expect(Object.keys(core.versions)).toEqual(['0.2.0', '0.1.0'])

      const olderCore = JSON.parse(
        readFileSync(join(fixture.dir, 'v1/core/clara/0.1.0.json'), 'utf8')
      ) as { install?: unknown }
      const latestCore = JSON.parse(
        readFileSync(join(fixture.dir, 'v1/core/clara/0.2.0.json'), 'utf8')
      ) as { install?: unknown }
      expect(olderCore.install).toBeUndefined()
      expect(latestCore.install).toBeDefined()

      const adapter = JSON.parse(
        readFileSync(join(fixture.dir, 'v1/providers/clara/adapters/opencode/index.json'), 'utf8')
      ) as { latest: string; versions: Record<string, { url: string }> }
      expect(adapter.latest).toBe('0.2.1')
      expect(Object.keys(adapter.versions)).toEqual(['0.2.1', '0.2.0', '0.1.0'])
      for (const version of Object.keys(adapter.versions)) {
        expect(
          existsSync(
            join(fixture.dir, `v1/providers/clara/adapters/opencode/${version}/install.sh`)
          ),
          version
        ).toBe(true)
      }

      const siteCore = fixture.result.packages.find((entry) => entry.section === 'core')
      expect(siteCore?.version).toBe('0.2.0')
      expect(siteCore?.versions).toEqual(['0.2.0', '0.1.0'])
      expect(siteCore?.installPath).toBe('install')
    } finally {
      fixture.cleanup()
    }
  })

  it('includes prereleases in history without letting them become latest', () => {
    const history = createFixtureReleaseHistory({ coreVersions: ['0.2.0', '0.3.0-rc.1'] })
    const fixture = buildFixtureRegistry({ core: history.core.map(coreReleaseFrom) })
    try {
      const core = JSON.parse(
        readFileSync(join(fixture.dir, 'v1/core/clara/index.json'), 'utf8')
      ) as { latest: string; versions: Record<string, { url: string }> }
      expect(core.latest).toBe('0.2.0')
      expect(Object.keys(core.versions)).toEqual(['0.3.0-rc.1', '0.2.0'])
      const projection = parseInstallerProjection(
        JSON.parse(readFileSync(join(fixture.dir, 'v1/core/install.json'), 'utf8'))
      )
      expect(projection.version).toBe('0.2.0')
    } finally {
      fixture.cleanup()
    }
  })

  it('publishes the sample theme with a hashed file reference', () => {
    const fixture = buildFixtureRegistry()
    try {
      const version = JSON.parse(
        readFileSync(join(fixture.dir, 'v1/providers/clara/themes/aurora/1.0.0.json'), 'utf8')
      ) as { themes: Array<{ file: string; sha256: string }> }
      expect(version.themes).toHaveLength(1)
      const file = version.themes[0]!
      expect(file.file).toBe('1.0.0/themes/aurora.json')
      const bytes = readFileSync(join(fixture.dir, 'v1/providers/clara/themes/aurora', file.file))
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(file.sha256)
      expect(readFileSync(join(THEMES_DIR, 'aurora.json')).equals(bytes)).toBe(true)
    } finally {
      fixture.cleanup()
    }
  })

  it('writes a readable package index and cache headers', () => {
    const fixture = buildFixtureRegistry()
    try {
      const html = readFileSync(join(fixture.dir, 'index.html'), 'utf8')
      const rootUrl = TEST_BASE_URL.replace(/\/v1$/, '')
      expect(html).not.toContain('<script')
      expect(html).toContain(`${rootUrl}/install`)
      for (const section of ['Core', 'Interfaces', 'Harness adapters', 'Plugins', 'Themes']) {
        expect(html).toContain(section)
      }
      const headers = readFileSync(join(fixture.dir, '_headers'), 'utf8')
      expect(headers).toContain('/v1/index.json')
      expect(headers).toContain('Cache-Control: no-cache')
      expect(headers).toContain('Content-Type: application/json')
      expect(headers).toContain('/v1/core/clara/0.2.0.json')
      expect(headers).toContain('immutable')
      const redirects = readFileSync(join(fixture.dir, '_redirects'), 'utf8')
      expect(redirects).toContain('/install /v1/install')
      expect(redirects).toContain('/install.ps1 /v1/install.ps1')
      expect(redirects).not.toContain('/release')
      expect(redirects).not.toContain('/adapters')
    } finally {
      fixture.cleanup()
    }
  })

  it('renders every version while keeping the stable latest', () => {
    const fixture = buildFixtureRegistry()
    try {
      const html = readFileSync(join(fixture.dir, 'index.html'), 'utf8')
      const coreRow = /<tr><td><strong>clara<\/strong>.*?<\/tr>/s.exec(html)?.[0] ?? ''
      expect(coreRow).toContain('<td><code>0.2.0</code></td>')
      expect(coreRow).toContain('2 versions')
      expect(coreRow).toContain('/v1/core/clara/0.1.0.json')
      expect(coreRow).toContain('/v1/core/clara/0.2.0.json')

      const adapterRow = /<tr><td><strong>opencode<\/strong>.*?<\/tr>/s.exec(html)?.[0] ?? ''
      expect(adapterRow).toContain('<td><code>0.2.1</code></td>')
      expect(adapterRow).toContain('3 versions')
      for (const version of ['0.1.0', '0.2.0', '0.2.1']) {
        expect(adapterRow).toContain(`/v1/providers/clara/adapters/opencode/${version}.json`)
      }
    } finally {
      fixture.cleanup()
    }
  })

  it('publishes the terminal interface for every platform', () => {
    const fixture = buildFixtureRegistry()
    try {
      const manifest = JSON.parse(
        readFileSync(join(fixture.dir, 'v1/providers/clara/interfaces/tui/0.2.0.json'), 'utf8')
      ) as { product: string; artifacts: Record<string, { url: string }> }
      expect(manifest.product).toBe('tui')
      expect(Object.keys(manifest.artifacts)).toHaveLength(8)
      expect(manifest.artifacts['linux-x64']?.url).toContain('clara-tui-linux-x64')
      expect(manifest.artifacts['win32-arm64']?.url).toContain('clara-tui-win32-arm64.exe')
    } finally {
      fixture.cleanup()
    }
  })

  it('rejects an asset without a digest', () => {
    const releases = createFixtureReleases()
    const asset = releases.core.assets[0]!
    releases.core.assets[0] = { ...asset, digest: undefined }
    expect(() => coreReleaseFrom(releases.core)).toThrow(/SHA-256 digest/)
  })

  it('accepts a minimal master index parse', () => {
    const fixture = buildFixtureRegistry()
    try {
      const master = parseRegistryMasterIndex(
        JSON.parse(readFileSync(join(fixture.dir, 'v1/index.json'), 'utf8'))
      )
      expect(Object.keys(master.sections)).toHaveLength(5)
    } finally {
      fixture.cleanup()
    }
  })
})

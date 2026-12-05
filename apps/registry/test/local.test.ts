import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkRegistry } from '../src/check.ts'
import { buildLocalRegistry } from '../src/local.ts'
import { THEMES_DIR, TEMPLATES_DIR } from './helpers.ts'

const BASE_URL = 'http://127.0.0.1:8799/v1'
const ADAPTER_KINDS = ['opencode', 'claude', 'pi'] as const
type LocalAdapterKind = (typeof ADAPTER_KINDS)[number]

function localFixture(versions: Partial<Record<LocalAdapterKind, string>> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'clara-registry-local-'))
  const adaptersDir = join(root, 'adapters')
  const outDir = join(root, 'out')
  for (const kind of ADAPTER_KINDS) {
    const version = versions[kind] ?? '0.1.0'
    const directory = join(adaptersDir, kind)
    mkdirSync(directory, { recursive: true })
    for (const target of ['linux-x64', 'darwin-arm64']) {
      writeFileSync(
        join(directory, `clara-adapter-${kind}-v${version}-${target}.tar.gz`),
        `${kind}:${target}`
      )
    }
  }
  return {
    root,
    adaptersDir,
    outDir,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

describe('local registry mode', () => {
  it('builds a partial unsigned registry from local archives', () => {
    const fixture = localFixture()
    try {
      const result = buildLocalRegistry({
        adaptersDir: fixture.adaptersDir,
        themesDir: THEMES_DIR,
        templatesDir: TEMPLATES_DIR,
        outDir: fixture.outDir,
        baseUrl: BASE_URL,
      })
      expect(result.themeCount).toBe(7)
      expect(result.adapterVersions).toEqual({ opencode: '0.1.0', claude: '0.1.0', pi: '0.1.0' })

      const master = JSON.parse(readFileSync(join(fixture.outDir, 'v1/index.json'), 'utf8')) as {
        sections: Record<string, unknown>
      }
      expect(Object.keys(master.sections).sort()).toEqual(['adapters', 'core', 'themes'])
      expect(
        JSON.parse(readFileSync(join(fixture.outDir, 'v1/core/index.json'), 'utf8')).packages
      ).toEqual({})
      expect(() => readFileSync(join(fixture.outDir, 'v1/public-key.txt'))).toThrow()

      const version = JSON.parse(
        readFileSync(
          join(fixture.outDir, 'v1/providers/clara/adapters/opencode/0.1.0.json'),
          'utf8'
        )
      ) as { artifacts: Record<string, { url: string }> }
      expect(version.artifacts['linux-x64']!.url).toBe(
        `${BASE_URL}/artifacts/adapters/opencode/clara-adapter-opencode-v0.1.0-linux-x64.tar.gz`
      )
      expect(version.artifacts['win32-x64']).toBeUndefined()

      const installer = readFileSync(
        join(fixture.outDir, 'v1/providers/clara/adapters/opencode/0.1.0/install.sh'),
        'utf8'
      )
      expect(installer).toContain(BASE_URL)
      expect(installer).not.toContain('__ARTIFACT_CASES__')

      const checked = checkRegistry({ dir: fixture.outDir, local: true, baseUrl: BASE_URL })
      expect(checked.problems).toEqual([])
    } finally {
      fixture.cleanup()
    }
  })

  it('keeps each adapter kind on its own version', () => {
    const fixture = localFixture({ opencode: '0.1.0', claude: '0.2.0', pi: '0.3.0' })
    try {
      const result = buildLocalRegistry({
        adaptersDir: fixture.adaptersDir,
        themesDir: THEMES_DIR,
        templatesDir: TEMPLATES_DIR,
        outDir: fixture.outDir,
        baseUrl: BASE_URL,
      })
      expect(result.adapterVersions).toEqual({
        opencode: '0.1.0',
        claude: '0.2.0',
        pi: '0.3.0',
      })
      for (const [kind, version] of Object.entries(result.adapterVersions)) {
        const manifest = JSON.parse(
          readFileSync(
            join(fixture.outDir, `v1/providers/clara/adapters/${kind}/index.json`),
            'utf8'
          )
        ) as { latest: string; versions: Record<string, unknown> }
        expect(manifest.latest).toBe(version)
        expect(Object.keys(manifest.versions)).toEqual([version])
      }
      expect(
        checkRegistry({ dir: fixture.outDir, local: true, baseUrl: BASE_URL }).problems
      ).toEqual([])
    } finally {
      fixture.cleanup()
    }
  })

  it('allows theme-only local registries', () => {
    const fixture = localFixture()
    try {
      const empty = join(fixture.root, 'empty')
      mkdirSync(empty)
      const result = buildLocalRegistry({
        adaptersDir: empty,
        themesDir: THEMES_DIR,
        templatesDir: TEMPLATES_DIR,
        outDir: fixture.outDir,
        baseUrl: BASE_URL,
      })
      expect(result.themeCount).toBe(7)
      expect(
        checkRegistry({ dir: fixture.outDir, local: true, baseUrl: BASE_URL }).problems
      ).toEqual([])
    } finally {
      fixture.cleanup()
    }
  })

  it('rejects a registry with nothing to publish', () => {
    const fixture = localFixture()
    try {
      const empty = join(fixture.root, 'empty')
      const emptyThemes = join(fixture.root, 'no-themes')
      mkdirSync(empty)
      mkdirSync(emptyThemes)
      expect(() =>
        buildLocalRegistry({
          adaptersDir: empty,
          themesDir: emptyThemes,
          templatesDir: TEMPLATES_DIR,
          outDir: fixture.outDir,
          baseUrl: BASE_URL,
        })
      ).toThrow(/No local adapter archives/)
    } finally {
      fixture.cleanup()
    }
  })
})

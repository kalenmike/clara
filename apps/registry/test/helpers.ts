import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRegistry } from '../src/build.ts'
import { createFixtureReleases } from '../src/fixtures.ts'
import {
  adapterReleaseFrom,
  coreReleaseFrom,
  desktopReleaseFrom,
  tuiReleaseFrom,
} from '../src/materials.ts'
import { loadThemes } from '../src/themes.ts'
import type { BuildRegistryResult } from '../src/types.ts'

export const APP_ROOT = fileURLToPath(new URL('..', import.meta.url))
export const TEMPLATES_DIR = join(APP_ROOT, 'templates')
export const THEMES_DIR = join(APP_ROOT, 'themes/clara')
export const TEST_BASE_URL = 'https://registry.test/v1'

export type FixtureRegistry = {
  dir: string
  keyPair: ReturnType<typeof generateKeyPairSync>
  result: BuildRegistryResult
  cleanup: () => void
}

export function buildFixtureRegistry(
  overrides: Partial<Parameters<typeof buildRegistry>[0]> = {}
): FixtureRegistry {
  const dir = mkdtempSync(join(tmpdir(), 'clara-registry-'))
  const keyPair = generateKeyPairSync('ed25519')
  const releases = createFixtureReleases()
  const result = buildRegistry({
    outDir: dir,
    baseUrl: TEST_BASE_URL,
    core: coreReleaseFrom(releases.core),
    desktop: desktopReleaseFrom(releases.desktop),
    tui: tuiReleaseFrom(releases.tui),
    adapters: adapterReleaseFrom(releases.adapters, ['opencode', 'claude', 'pi']),
    themes: loadThemes(THEMES_DIR),
    signingKey: keyPair.privateKey,
    templatesDir: TEMPLATES_DIR,
    full: true,
    ...overrides,
  })
  return {
    dir,
    keyPair,
    result,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

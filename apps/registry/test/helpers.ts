import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRegistry } from '../src/build.ts'
import { createFixtureReleaseHistory } from '../src/fixtures.ts'
import {
  adapterReleaseFromKind,
  adapterReleasesFromLegacy,
  coreReleaseFrom,
  desktopReleaseFrom,
  tuiReleaseFrom,
} from '../src/materials.ts'
import { loadThemes } from '../src/themes.ts'
import type { AdapterReleaseHistory, BuildRegistryResult } from '../src/types.ts'

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url))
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
  const history = createFixtureReleaseHistory()
  const legacy = history.legacyAdapters.flatMap((release) =>
    adapterReleasesFromLegacy(release, ['opencode', 'claude', 'pi'])
  )
  const adapters: AdapterReleaseHistory = {
    opencode: [
      ...legacy.filter((release) => release.adapters.opencode),
      ...(history.adapters.opencode ?? []).map((release) =>
        adapterReleaseFromKind(release, 'opencode')
      ),
    ],
    claude: [
      ...legacy.filter((release) => release.adapters.claude),
      ...(history.adapters.claude ?? []).map((release) =>
        adapterReleaseFromKind(release, 'claude')
      ),
    ],
    pi: [
      ...legacy.filter((release) => release.adapters.pi),
      ...(history.adapters.pi ?? []).map((release) => adapterReleaseFromKind(release, 'pi')),
    ],
    antigravity: (history.adapters.antigravity ?? []).map((release) =>
      adapterReleaseFromKind(release, 'antigravity')
    ),
  }
  const result = buildRegistry({
    outDir: dir,
    baseUrl: TEST_BASE_URL,
    core: history.core.map(coreReleaseFrom),
    desktop: history.desktop.map(desktopReleaseFrom),
    tui: history.tui.map(tuiReleaseFrom),
    adapters,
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

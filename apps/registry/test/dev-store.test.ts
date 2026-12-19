import { createHash, generateKeyPairSync } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkRegistry } from '../src/check.ts'
import { buildDevStore, type DevStoreState } from '../src/dev-store.ts'
import { TEMPLATES_DIR, THEMES_DIR } from './helpers.ts'
import { verifyDetachedSignature, type RegistryArtifact } from '@clara/registry'

const BASE_URL = 'http://127.0.0.1:8799/v1'

type ChannelInput = {
  version: string
  publishedAt?: string
  artifacts: Record<string, string>
}

type DevStoreInput = {
  core?: ChannelInput
  desktop?: ChannelInput
  tui?: ChannelInput
  adapters?: Record<string, ChannelInput>
}

type VersionManifest = {
  version: string
  publishedAt?: string
  install?: unknown
  artifacts?: Record<string, RegistryArtifact>
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'clara-dev-store-'))
  const artifactsDir = join(root, 'artifacts')
  mkdirSync(artifactsDir)
  const outDir = join(root, 'store')
  return {
    root,
    outDir,
    writeArtifact(name: string, content: string): string {
      const path = join(artifactsDir, name)
      writeFileSync(path, content)
      return path
    },
    writeInput(name: string, input: DevStoreInput): string {
      const path = join(root, name)
      writeFileSync(path, JSON.stringify(input))
      return path
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

function fullInput(fx: ReturnType<typeof fixture>) {
  const sources = {
    core: fx.writeArtifact('clara-0.1.6-dev.123-linux-x64.tar.gz', 'core-archive'),
    desktop: fx.writeArtifact('Clara_0.1.6-dev.123_amd64.AppImage', 'desktop-appimage'),
    tui: fx.writeArtifact('clara-tui-linux-x64', 'tui-binary'),
    opencode: fx.writeArtifact(
      'clara-adapter-opencode-v0.1.0-dev.1-linux-x64.tar.gz',
      'opencode-archive'
    ),
    claude: fx.writeArtifact(
      'clara-adapter-claude-v0.1.0-dev.1-linux-x64.tar.gz',
      'claude-archive'
    ),
    pi: fx.writeArtifact('clara-adapter-pi-v0.1.0-dev.1-linux-x64.tar.gz', 'pi-archive'),
  }
  const input: DevStoreInput = {
    core: {
      version: '0.1.6-dev.123',
      publishedAt: '2026-12-19T00:00:00.000Z',
      artifacts: { 'linux-x64': sources.core },
    },
    desktop: {
      version: '0.1.6-dev.123',
      artifacts: { 'linux-x64': sources.desktop },
    },
    tui: {
      version: '0.1.6-dev.123',
      artifacts: { 'linux-x64': sources.tui },
    },
    adapters: {
      opencode: {
        version: '0.1.0-dev.1',
        artifacts: { 'linux-x64': sources.opencode },
      },
      claude: {
        version: '0.1.0-dev.1',
        artifacts: { 'linux-x64': sources.claude },
      },
      pi: {
        version: '0.1.0-dev.1',
        artifacts: { 'linux-x64': sources.pi },
      },
    },
  }
  return { input, sources }
}

function readVersion(dir: string, rel: string): VersionManifest {
  return JSON.parse(readFileSync(join(dir, 'v1', rel), 'utf8')) as VersionManifest
}

function artifactFor(manifest: VersionManifest, target: string): RegistryArtifact {
  const artifact = manifest.artifacts?.[target]
  if (!artifact) throw new Error(`Missing ${target} artifact`)
  return artifact
}

function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function listFiles(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return []
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((left, right) =>
    left.name.localeCompare(right.name)
  )) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...listFiles(join(dir, entry.name), rel))
    else if (entry.isFile()) files.push(rel)
  }
  return files
}

function stateArtifactFiles(state: DevStoreState): string[] {
  const files = new Set<string>()
  for (const release of [state.core, state.desktop, state.tui]) {
    if (!release) continue
    for (const artifact of Object.values(release.artifacts)) files.add(artifact.file)
  }
  for (const release of Object.values(state.adapters ?? {})) {
    for (const artifact of Object.values(release.artifacts)) files.add(artifact.file)
  }
  return [...files].sort()
}

function expectTempClean(root: string): void {
  const leftovers = readdirSync(root).filter(
    (name) => name.startsWith('.store-staging-') || name.startsWith('.store-backup-')
  )
  expect(leftovers).toEqual([])
}

describe('dev store', () => {
  it('builds a full unsigned registry with every channel from fixture artifacts', () => {
    const fx = fixture()
    try {
      const { input, sources } = fullInput(fx)
      const inputPath = fx.writeInput('input.json', input)
      const result = buildDevStore({
        inputPath,
        outDir: fx.outDir,
        baseUrl: BASE_URL,
        themesDir: THEMES_DIR,
        templatesDir: TEMPLATES_DIR,
        now: new Date('2026-12-19T01:02:03.000Z'),
      })
      expect(result.themeCount).toBe(7)
      expect(result.statePath).toBe(join(fx.outDir, 'dev-store.json'))

      const master = JSON.parse(readFileSync(join(fx.outDir, 'v1/index.json'), 'utf8')) as {
        sections: Record<string, unknown>
      }
      expect(Object.keys(master.sections).sort()).toEqual([
        'adapters',
        'core',
        'interfaces',
        'themes',
      ])
      expect(existsSync(join(fx.outDir, 'dev-store.json'))).toBe(true)
      expect(existsSync(join(fx.outDir, 'v1/dev-store.json'))).toBe(false)

      for (const rel of [
        'v1/public-key.txt',
        'v1/index.json.sig',
        'v1/core/index.json.sig',
        'v1/core/install.json',
        'v1/install',
        'v1/install.ps1',
      ]) {
        expect(existsSync(join(fx.outDir, rel)), rel).toBe(false)
      }
      const provider = JSON.parse(
        readFileSync(join(fx.outDir, 'v1/providers/clara/index.json'), 'utf8')
      ) as { provider: { publicKey?: string } }
      expect(provider.provider.publicKey).toBeUndefined()

      const core = readVersion(fx.outDir, 'core/clara/0.1.6-dev.123.json')
      expect(core.install).toBeUndefined()
      expect(core.publishedAt).toBe('2026-12-19T00:00:00.000Z')
      expect(Object.keys(core.artifacts ?? {})).toEqual(['linux-x64'])
      const coreArtifact = artifactFor(core, 'linux-x64')
      const coreFile = join(fx.outDir, 'v1/artifacts/core/clara-0.1.6-dev.123-linux-x64.tar.gz')
      expect(coreArtifact.url).toBe(
        `${BASE_URL}/artifacts/core/clara-0.1.6-dev.123-linux-x64.tar.gz`
      )
      expect(readFileSync(coreFile).equals(readFileSync(sources.core))).toBe(true)
      expect(coreArtifact.sha256).toBe(sha256(readFileSync(coreFile)))
      expect(coreArtifact.size).toBe(readFileSync(coreFile).length)

      const desktop = readVersion(
        fx.outDir,
        'providers/clara/interfaces/desktop/0.1.6-dev.123.json'
      )
      expect(desktop.artifacts?.['linux-x64']?.url).toBe(
        `${BASE_URL}/artifacts/interfaces/desktop/Clara_0.1.6-dev.123_amd64.AppImage`
      )
      expect(desktop.artifacts?.['win32-x64']).toBeUndefined()

      const tui = readVersion(fx.outDir, 'providers/clara/interfaces/tui/0.1.6-dev.123.json')
      expect(tui.artifacts?.['linux-x64']?.url).toBe(
        `${BASE_URL}/artifacts/interfaces/tui/clara-tui-linux-x64`
      )
      expect(tui.artifacts?.['darwin-arm64']).toBeUndefined()

      for (const kind of ['opencode', 'claude', 'pi'] as const) {
        const adapter = readVersion(fx.outDir, `providers/clara/adapters/${kind}/0.1.0-dev.1.json`)
        expect(adapter.artifacts?.['linux-x64']?.url).toBe(
          `${BASE_URL}/artifacts/adapters/${kind}/clara-adapter-${kind}-v0.1.0-dev.1-linux-x64.tar.gz`
        )
        expect(Object.keys(adapter.artifacts ?? {})).toEqual(['linux-x64'])
      }

      const state = JSON.parse(
        readFileSync(join(fx.outDir, 'dev-store.json'), 'utf8')
      ) as DevStoreState
      expect(state.schemaVersion).toBe(1)
      expect(state.core?.version).toBe('0.1.6-dev.123')
      expect(state.adapters?.opencode?.version).toBe('0.1.0-dev.1')
      expect(stateArtifactFiles(state)).toEqual(
        listFiles(join(fx.outDir, 'v1/artifacts')).map((file) => `artifacts/${file}`)
      )
      for (const artifact of stateArtifactFiles(state)) {
        const bytes = readFileSync(join(fx.outDir, 'v1', artifact))
        const entry = findStateArtifact(state, artifact)
        expect(entry?.sha256).toBe(sha256(bytes))
        expect(entry?.size).toBe(bytes.length)
      }

      const checked = checkRegistry({ dir: fx.outDir, local: true, baseUrl: BASE_URL })
      expect(checked.problems).toEqual([])
      expectTempClean(fx.root)
    } finally {
      fx.cleanup()
    }
  })

  it('replaces only the selected channel and preserves other files and versions', () => {
    const fx = fixture()
    try {
      const { input } = fullInput(fx)
      buildDevStore({
        inputPath: fx.writeInput('full.json', input),
        outDir: fx.outDir,
        baseUrl: BASE_URL,
        themesDir: THEMES_DIR,
        templatesDir: TEMPLATES_DIR,
      })
      const before = JSON.parse(
        readFileSync(join(fx.outDir, 'dev-store.json'), 'utf8')
      ) as DevStoreState
      const coreBytes = readFileSync(
        join(fx.outDir, 'v1/artifacts/core/clara-0.1.6-dev.123-linux-x64.tar.gz')
      )

      const nextTui = fx.writeArtifact('clara-tui-linux-x64-next', 'tui-binary-next')
      buildDevStore({
        inputPath: fx.writeInput('tui.json', {
          tui: {
            version: '0.2.0-dev.5',
            publishedAt: '2026-12-19T05:00:00.000Z',
            artifacts: { 'linux-x64': nextTui },
          },
        }),
        outDir: fx.outDir,
        baseUrl: BASE_URL,
        themesDir: THEMES_DIR,
        templatesDir: TEMPLATES_DIR,
      })

      const after = JSON.parse(
        readFileSync(join(fx.outDir, 'dev-store.json'), 'utf8')
      ) as DevStoreState
      expect(after.tui?.version).toBe('0.2.0-dev.5')
      expect(after.core).toEqual(before.core)
      expect(after.desktop).toEqual(before.desktop)
      expect(after.adapters).toEqual(before.adapters)
      expect(
        readFileSync(
          join(fx.outDir, 'v1/artifacts/core/clara-0.1.6-dev.123-linux-x64.tar.gz')
        ).equals(coreBytes)
      ).toBe(true)

      const tuiIndex = JSON.parse(
        readFileSync(join(fx.outDir, 'v1/providers/clara/interfaces/tui/index.json'), 'utf8')
      ) as { latest: string; versions: Record<string, unknown> }
      expect(tuiIndex.latest).toBe('0.2.0-dev.5')
      expect(Object.keys(tuiIndex.versions)).toEqual(['0.2.0-dev.5'])
      expect(
        existsSync(join(fx.outDir, 'v1/providers/clara/interfaces/tui/0.1.6-dev.123.json'))
      ).toBe(false)
      expect(existsSync(join(fx.outDir, 'v1/artifacts/interfaces/tui/clara-tui-linux-x64'))).toBe(
        false
      )
      expect(
        existsSync(join(fx.outDir, 'v1/artifacts/interfaces/tui/clara-tui-linux-x64-next'))
      ).toBe(true)

      const newTui = readVersion(fx.outDir, 'providers/clara/interfaces/tui/0.2.0-dev.5.json')
      expect(newTui.artifacts?.['linux-x64']?.url).toBe(
        `${BASE_URL}/artifacts/interfaces/tui/clara-tui-linux-x64-next`
      )
      expect(newTui.publishedAt).toBe('2026-12-19T05:00:00.000Z')

      expect(checkRegistry({ dir: fx.outDir, local: true, baseUrl: BASE_URL }).problems).toEqual([])
      expect(stateArtifactFiles(after)).toEqual(
        listFiles(join(fx.outDir, 'v1/artifacts')).map((file) => `artifacts/${file}`)
      )

      const nextOpencode = fx.writeArtifact(
        'clara-adapter-opencode-v0.2.0-dev.9-linux-x64.tar.gz',
        'opencode-archive-next'
      )
      buildDevStore({
        inputPath: fx.writeInput('opencode.json', {
          adapters: {
            opencode: {
              version: '0.2.0-dev.9',
              artifacts: { 'linux-x64': nextOpencode },
            },
          },
        }),
        outDir: fx.outDir,
        baseUrl: BASE_URL,
        themesDir: THEMES_DIR,
        templatesDir: TEMPLATES_DIR,
      })
      const afterAdapter = JSON.parse(
        readFileSync(join(fx.outDir, 'dev-store.json'), 'utf8')
      ) as DevStoreState
      expect(afterAdapter.adapters?.opencode?.version).toBe('0.2.0-dev.9')
      expect(afterAdapter.adapters?.claude).toEqual(before.adapters?.claude)
      expect(afterAdapter.adapters?.pi).toEqual(before.adapters?.pi)
      expect(afterAdapter.tui).toEqual(after.tui)
      expect(
        existsSync(
          join(
            fx.outDir,
            'v1/artifacts/adapters/opencode/clara-adapter-opencode-v0.1.0-dev.1-linux-x64.tar.gz'
          )
        )
      ).toBe(false)
      expect(checkedLocal(fx.outDir)).toEqual([])
      expectTempClean(fx.root)
    } finally {
      fx.cleanup()
    }
  })

  it('signs the store and publishes the signed core installer projection', () => {
    const fx = fixture()
    try {
      const { input } = fullInput(fx)
      const keys = generateKeyPairSync('ed25519')
      const result = buildDevStore({
        inputPath: fx.writeInput('signed.json', input),
        outDir: fx.outDir,
        baseUrl: BASE_URL,
        themesDir: THEMES_DIR,
        templatesDir: TEMPLATES_DIR,
        signingKey: keys.privateKey,
      })
      expect(result.signed).toBe(true)
      expect(result.publicKey).toBeTruthy()
      expect(readFileSync(join(fx.outDir, 'v1/public-key.txt'), 'utf8').trim()).toBe(
        result.publicKey
      )

      const masterBytes = readFileSync(join(fx.outDir, 'v1/index.json'))
      const masterSig = readFileSync(join(fx.outDir, 'v1/index.json.sig'), 'utf8').trim()
      expect(verifyDetachedSignature(masterBytes, masterSig, result.publicKey!)).toBe(true)

      const projectionBytes = readFileSync(join(fx.outDir, 'v1/core/install.json'))
      const projectionSig = readFileSync(join(fx.outDir, 'v1/core/install.json.sig'), 'utf8').trim()
      expect(verifyDetachedSignature(projectionBytes, projectionSig, result.publicKey!)).toBe(true)
      const projection = JSON.parse(projectionBytes.toString('utf8')) as {
        version: string
        artifacts: Record<string, RegistryArtifact>
      }
      expect(projection.version).toBe('0.1.6-dev.123')
      expect(projection.artifacts['linux-x64']?.url).toBe(
        `${BASE_URL}/artifacts/core/clara-0.1.6-dev.123-linux-x64.tar.gz`
      )
      expect(checkedLocal(fx.outDir)).toEqual([])
    } finally {
      fx.cleanup()
    }
  })

  it('leaves the existing store in place when an update fails', () => {
    const fx = fixture()
    try {
      const { input } = fullInput(fx)
      buildDevStore({
        inputPath: fx.writeInput('full.json', input),
        outDir: fx.outDir,
        baseUrl: BASE_URL,
        themesDir: THEMES_DIR,
        templatesDir: TEMPLATES_DIR,
      })
      const before = readFileSync(join(fx.outDir, 'dev-store.json'), 'utf8')
      const brokenInput = fx.writeInput('broken.json', {
        core: {
          version: '0.2.0-dev.1',
          artifacts: { 'linux-x64': join(fx.root, 'missing-artifact.tar.gz') },
        },
      })
      expect(() =>
        buildDevStore({
          inputPath: brokenInput,
          outDir: fx.outDir,
          baseUrl: BASE_URL,
          themesDir: THEMES_DIR,
          templatesDir: TEMPLATES_DIR,
        })
      ).toThrow(/Could not read artifact/)
      expect(readFileSync(join(fx.outDir, 'dev-store.json'), 'utf8')).toBe(before)
      expect(readVersion(fx.outDir, 'core/clara/0.1.6-dev.123.json').version).toBe('0.1.6-dev.123')
      expect(checkedLocal(fx.outDir)).toEqual([])
      expectTempClean(fx.root)
    } finally {
      fx.cleanup()
    }
  })
})

function checkedLocal(dir: string): string[] {
  return checkRegistry({ dir, local: true, baseUrl: BASE_URL }).problems
}

function findStateArtifact(
  state: DevStoreState,
  file: string
): { sha256: string; size: number } | undefined {
  for (const release of [state.core, state.desktop, state.tui]) {
    if (!release) continue
    for (const artifact of Object.values(release.artifacts)) {
      if (artifact.file === file) return artifact
    }
  }
  for (const release of Object.values(state.adapters ?? {})) {
    for (const artifact of Object.values(release.artifacts)) {
      if (artifact.file === file) return artifact
    }
  }
  return undefined
}

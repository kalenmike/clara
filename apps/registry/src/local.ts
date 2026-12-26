import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { sha256Hex } from '@clara/registry'
import { buildRegistry } from './build.ts'
import { loadThemes } from './themes.ts'
import type {
  AdapterKind,
  AdapterReleaseHistory,
  ArtifactMap,
  BuildRegistryResult,
} from './types.ts'

const ADAPTER_KINDS: AdapterKind[] = ['opencode', 'claude', 'pi', 'antigravity', 'codex']

export type LocalBuildOptions = {
  adaptersDir: string
  themesDir: string
  templatesDir: string
  outDir: string
  baseUrl: string
  now?: Date
}

export type LocalBuildResult = BuildRegistryResult & {
  adapterVersions: Partial<Record<AdapterKind, string>>
  themeCount: number
}

/**
 * Build a partial, unsigned registry from locally-built adapter archives and
 * theme files. Core and interfaces are omitted.
 */
export function buildLocalRegistry(options: LocalBuildOptions): LocalBuildResult {
  rmSync(options.outDir, { recursive: true, force: true })
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const adapters: AdapterReleaseHistory = {}
  const adapterVersions: Partial<Record<AdapterKind, string>> = {}

  for (const kind of ADAPTER_KINDS) {
    const archives = localArchives(join(options.adaptersDir, kind), kind)
    if (archives.length === 0) continue
    const versions = new Set(archives.map((archive) => archive.version))
    if (versions.size > 1) {
      throw new Error(
        `Found more than one ${kind} adapter version (${[...versions].join(', ')}). ` +
          'Remove stale archives or pass a single version.'
      )
    }
    const version = archives[0]!.version
    adapterVersions[kind] = version
    const adapterArtifacts: Partial<Record<AdapterKind, ArtifactMap>> = {}
    const artifacts: ArtifactMap = {}
    for (const archive of archives) {
      const targetRel = `artifacts/adapters/${kind}/${archive.name}`
      const targetPath = join(options.outDir, 'v1', targetRel)
      mkdirSync(dirname(targetPath), { recursive: true })
      copyFileSync(archive.path, targetPath)
      artifacts[archive.target] = {
        url: `${baseUrl}/${targetRel}`,
        sha256: sha256Hex(archive.bytes),
        size: archive.bytes.length,
      }
    }
    adapterArtifacts[kind] = artifacts
    adapters[kind] = [
      {
        version,
        tag: `local-${kind}-v${version}`,
        ...(options.now ? { publishedAt: options.now.toISOString() } : {}),
        adapters: adapterArtifacts,
      },
    ]
  }

  const themes = loadThemes(options.themesDir)
  if (Object.keys(adapters).length === 0 && themes.length === 0) {
    throw new Error(
      `No local adapter archives found under ${options.adaptersDir} and no themes in ${options.themesDir}.`
    )
  }

  const result = buildRegistry({
    outDir: options.outDir,
    baseUrl,
    ...(Object.keys(adapters).length > 0 ? { adapters } : {}),
    themes,
    allowUnsigned: true,
    full: false,
    ...(options.now ? { now: options.now } : {}),
    templatesDir: options.templatesDir,
  })
  return { ...result, adapterVersions, themeCount: themes.length }
}

type LocalArchive = {
  name: string
  path: string
  bytes: Buffer
  version: string
  target: string
}

function localArchives(directory: string, kind: AdapterKind): LocalArchive[] {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return []
  }
  const archives: LocalArchive[] = []
  for (const entry of entries
    .filter((candidate) => candidate.isFile())
    .sort((a, b) => a.name.localeCompare(b.name))) {
    const match =
      /^clara-adapter-([a-z]+)-v(.+)-((?:linux|darwin|win32)-[a-z0-9]+(?:-musl)?)\.tar\.gz$/.exec(
        entry.name
      )
    if (!match || match[1] !== kind) continue
    const path = join(directory, entry.name)
    archives.push({
      name: entry.name,
      path,
      bytes: readFileSync(path),
      version: match[2]!,
      target: match[3]!,
    })
  }
  return archives
}

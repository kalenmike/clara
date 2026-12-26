import { randomUUID, type KeyObject } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import {
  REGISTRY_SHA256_PATTERN,
  REGISTRY_TARGET_PATTERN,
  REGISTRY_VERSION_PATTERN,
  assertSafeRelativeFile,
  normalizeRegistryBaseUrl,
  sha256Hex,
  type ProviderRegistrySection,
} from '@clara/registry'
import { buildRegistry } from './build.ts'
import { loadThemes } from './themes.ts'
import { publicKeyBase64 } from './write.ts'
import type {
  AdapterKind,
  AdapterRelease,
  AdapterReleaseHistory,
  ArtifactMap,
  BuildRegistryResult,
  CoreRelease,
} from './types.ts'

const ADAPTER_KINDS: AdapterKind[] = ['opencode', 'claude', 'pi', 'antigravity', 'codex']
const DEV_SECTIONS: ProviderRegistrySection[] = ['interfaces', 'adapters', 'themes']
const STATE_FILE = 'dev-store.json'

type InputChannel = {
  version: string
  publishedAt?: string
  /** Target -> absolute source path. */
  artifacts: Record<string, string>
}

type DevStoreInput = {
  core?: InputChannel
  desktop?: InputChannel
  tui?: InputChannel
  adapters?: Partial<Record<AdapterKind, InputChannel>>
}

type DevStoreArtifact = {
  /** Path under v1, e.g. `artifacts/core/clara-linux-x64.tar.gz`. */
  file: string
  sha256: string
  size: number
}

type DevStoreRelease = {
  version: string
  publishedAt?: string
  artifacts: Record<string, DevStoreArtifact>
}

export type DevStoreState = {
  schemaVersion: 1
  baseUrl: string
  updatedAt: string
  core?: DevStoreRelease
  desktop?: DevStoreRelease
  tui?: DevStoreRelease
  adapters?: Partial<Record<AdapterKind, DevStoreRelease>>
}

export type DevStoreOptions = {
  inputPath: string
  outDir: string
  baseUrl: string
  themesDir: string
  templatesDir: string
  signingKey?: KeyObject
  now?: Date
}

export type DevStoreResult = {
  outDir: string
  statePath: string
  state: DevStoreState
  result: BuildRegistryResult
  themeCount: number
  signed: boolean
  publicKey?: string
}

/**
 * Build or update a local test store. Each supplied channel replaces its
 * previous latest release; channels absent from the input keep their previous
 * release and artifact files. With a signing key the tree is signed and
 * publishes `core/install.json`; without one it stays unsigned. State lives
 * outside `v1` in `dev-store.json`, and the old store is swapped out only after
 * staging builds.
 */
export function buildDevStore(options: DevStoreOptions): DevStoreResult {
  const inputPath = resolve(options.inputPath)
  const input = readDevStoreInput(inputPath)
  const outDir = resolve(options.outDir)
  const baseUrl = normalizeRegistryBaseUrl(options.baseUrl, 'dev store base URL')
  const now = options.now ?? new Date()
  const themes = loadThemes(options.themesDir)
  const parentDir = dirname(outDir)
  mkdirSync(parentDir, { recursive: true })

  const existingState = readStoreState(join(outDir, STATE_FILE))
  const stagingDir = mkdtempSync(join(parentDir, `.${basename(outDir)}-staging-`))
  let swapped = false

  try {
    const nextState: DevStoreState = {
      schemaVersion: 1,
      baseUrl,
      updatedAt: now.toISOString(),
    }

    for (const channel of ['core', 'desktop', 'tui'] as const) {
      if (input[channel]) continue
      const preserved = existingState[channel]
      if (!preserved) continue
      preserveReleaseFiles(stagingDir, outDir, preserved, channel)
      nextState[channel] = cloneRelease(preserved)
    }

    const nextAdapters: Partial<Record<AdapterKind, DevStoreRelease>> = {}
    for (const kind of ADAPTER_KINDS) {
      if (input.adapters?.[kind]) continue
      const preserved = existingState.adapters?.[kind]
      if (!preserved) continue
      preserveReleaseFiles(stagingDir, outDir, preserved, `adapters.${kind}`)
      nextAdapters[kind] = cloneRelease(preserved)
    }

    if (input.core) {
      nextState.core = copyInputChannel(stagingDir, 'artifacts/core', input.core)
    }
    if (input.desktop) {
      nextState.desktop = copyInputChannel(
        stagingDir,
        'artifacts/interfaces/desktop',
        input.desktop
      )
    }
    if (input.tui) {
      nextState.tui = copyInputChannel(stagingDir, 'artifacts/interfaces/tui', input.tui)
    }
    for (const kind of ADAPTER_KINDS) {
      const channel = input.adapters?.[kind]
      if (!channel) continue
      nextAdapters[kind] = copyInputChannel(stagingDir, `artifacts/adapters/${kind}`, channel)
    }
    if (Object.keys(nextAdapters).length > 0) nextState.adapters = nextAdapters

    const core = nextState.core ? [toCoreRelease('core', nextState.core, baseUrl)] : undefined
    const desktop = nextState.desktop
      ? [toCoreRelease('desktop', nextState.desktop, baseUrl)]
      : undefined
    const tui = nextState.tui ? [toCoreRelease('tui', nextState.tui, baseUrl)] : undefined
    const adapters = adapterHistories(nextState.adapters, baseUrl)

    const result = buildRegistry({
      outDir: stagingDir,
      baseUrl,
      ...(core ? { core } : {}),
      ...(desktop ? { desktop } : {}),
      ...(tui ? { tui } : {}),
      ...(adapters ? { adapters } : {}),
      themes,
      ...(options.signingKey ? { signingKey: options.signingKey } : {}),
      allowUnsigned: true,
      full: false,
      sections: DEV_SECTIONS,
      now,
      templatesDir: options.templatesDir,
    })

    writeFileSync(join(stagingDir, STATE_FILE), `${JSON.stringify(nextState, null, 2)}\n`)

    const backupDir = join(parentDir, `.${basename(outDir)}-backup-${randomUUID()}`)
    const hadExisting = existsSync(outDir)
    if (hadExisting) renameSync(outDir, backupDir)
    try {
      renameSync(stagingDir, outDir)
    } catch (cause) {
      if (hadExisting && existsSync(backupDir)) renameSync(backupDir, outDir)
      throw cause
    }
    swapped = true
    if (hadExisting) {
      try {
        rmSync(backupDir, { recursive: true, force: true })
      } catch {
        // The new store is live; a leftover backup is safer than failing the swap.
      }
    }

    return {
      outDir,
      statePath: join(outDir, STATE_FILE),
      state: nextState,
      result,
      themeCount: themes.length,
      signed: Boolean(options.signingKey),
      ...(options.signingKey ? { publicKey: publicKeyBase64(options.signingKey) } : {}),
    }
  } finally {
    if (!swapped && existsSync(stagingDir)) {
      rmSync(stagingDir, { recursive: true, force: true })
    }
  }
}

function copyInputChannel(
  stagingDir: string,
  artifactDir: string,
  channel: InputChannel
): DevStoreRelease {
  const artifacts: Record<string, DevStoreArtifact> = {}
  const destinations = new Map<string, { source: string; bytes: Buffer; sha256: string }>()

  for (const [target, sourcePath] of Object.entries(channel.artifacts).sort(([left], [right]) =>
    left.localeCompare(right)
  )) {
    const file = `${artifactDir}/${basename(sourcePath)}`
    const prior = destinations.get(file)
    if (prior && prior.source !== sourcePath) {
      throw new Error(
        `Artifacts for target ${target} and another target share the file name ${basename(sourcePath)}.`
      )
    }
    let entry = prior
    if (!entry) {
      let bytes: Buffer
      try {
        bytes = readFileSync(sourcePath)
      } catch (cause) {
        throw new Error(`Could not read artifact ${target} at ${sourcePath}: ${message(cause)}`, {
          cause,
        })
      }
      if (bytes.length === 0) {
        throw new Error(`Artifact ${target} at ${sourcePath} is empty.`)
      }
      entry = { source: sourcePath, bytes, sha256: sha256Hex(bytes) }
      destinations.set(file, entry)
      writeArtifactFile(stagingDir, file, bytes)
    }
    artifacts[target] = {
      file,
      sha256: entry.sha256,
      size: entry.bytes.length,
    }
  }

  return {
    version: channel.version,
    ...(channel.publishedAt ? { publishedAt: channel.publishedAt } : {}),
    artifacts,
  }
}

function preserveReleaseFiles(
  stagingDir: string,
  storeDir: string,
  release: DevStoreRelease,
  label: string
): void {
  for (const [target, artifact] of Object.entries(release.artifacts)) {
    const sourcePath = join(storeDir, 'v1', artifact.file)
    let bytes: Buffer
    try {
      bytes = readFileSync(sourcePath)
    } catch (cause) {
      throw new Error(
        `Dev store state references missing ${label} ${target} artifact at v1/${artifact.file}.`,
        { cause }
      )
    }
    if (bytes.length !== artifact.size || sha256Hex(bytes) !== artifact.sha256) {
      throw new Error(
        `Dev store state hash for ${label} ${target} (v1/${artifact.file}) does not match the stored file.`
      )
    }
    writeArtifactFile(stagingDir, artifact.file, bytes)
  }
}

function writeArtifactFile(stagingDir: string, rel: string, bytes: Buffer): void {
  const path = join(stagingDir, 'v1', rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
}

function toCoreRelease(
  channel: 'core' | 'desktop' | 'tui',
  release: DevStoreRelease,
  baseUrl: string
): CoreRelease {
  return {
    version: release.version,
    tag: `dev-${channel}-v${release.version}`,
    ...(release.publishedAt ? { publishedAt: release.publishedAt } : {}),
    artifacts: toArtifactMap(release, baseUrl),
  }
}

function adapterHistories(
  adapters: Partial<Record<AdapterKind, DevStoreRelease>> | undefined,
  baseUrl: string
): AdapterReleaseHistory | undefined {
  if (!adapters) return undefined
  const histories: AdapterReleaseHistory = {}
  for (const kind of ADAPTER_KINDS) {
    const release = adapters[kind]
    if (!release) continue
    const entry: AdapterRelease = {
      version: release.version,
      tag: `dev-adapter-${kind}-v${release.version}`,
      ...(release.publishedAt ? { publishedAt: release.publishedAt } : {}),
      adapters: { [kind]: toArtifactMap(release, baseUrl) },
    }
    histories[kind] = [entry]
  }
  return Object.keys(histories).length > 0 ? histories : undefined
}

function toArtifactMap(release: DevStoreRelease, baseUrl: string): ArtifactMap {
  const artifacts: ArtifactMap = {}
  for (const [target, artifact] of Object.entries(release.artifacts)) {
    artifacts[target] = {
      url: `${baseUrl}/${artifact.file}`,
      sha256: artifact.sha256,
      size: artifact.size,
    }
  }
  return artifacts
}

function cloneRelease(release: DevStoreRelease): DevStoreRelease {
  const artifacts: Record<string, DevStoreArtifact> = {}
  for (const [target, artifact] of Object.entries(release.artifacts)) {
    artifacts[target] = { ...artifact }
  }
  return {
    version: release.version,
    ...(release.publishedAt ? { publishedAt: release.publishedAt } : {}),
    artifacts,
  }
}

function readDevStoreInput(inputPath: string): DevStoreInput {
  let text: string
  try {
    text = readFileSync(inputPath, 'utf8')
  } catch (cause) {
    throw new Error(`Could not read dev store input ${inputPath}: ${message(cause)}`, { cause })
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (cause) {
    throw new Error(`Dev store input ${inputPath} is not valid JSON: ${message(cause)}`, {
      cause,
    })
  }
  return parseInput(value, dirname(inputPath))
}

function parseInput(value: unknown, sourceDir: string): DevStoreInput {
  if (!isRecord(value)) throw new Error('Dev store input must be a JSON object.')
  for (const key of Object.keys(value)) {
    if (!['core', 'desktop', 'tui', 'adapters'].includes(key)) {
      throw new Error(`Unknown dev store input field ${key}.`)
    }
  }
  const input: DevStoreInput = {}
  for (const channel of ['core', 'desktop', 'tui'] as const) {
    if (value[channel] !== undefined) {
      input[channel] = parseInputChannel(value[channel], channel, sourceDir)
    }
  }
  if (value.adapters !== undefined) {
    if (!isRecord(value.adapters)) throw new Error('adapters must be an object.')
    const adapters: Partial<Record<AdapterKind, InputChannel>> = {}
    for (const [kind, entry] of Object.entries(value.adapters)) {
      if (!ADAPTER_KINDS.includes(kind as AdapterKind)) {
        throw new Error(`Unknown adapter kind ${kind}.`)
      }
      adapters[kind as AdapterKind] = parseInputChannel(entry, `adapters.${kind}`, sourceDir)
    }
    if (Object.keys(adapters).length > 0) input.adapters = adapters
  }
  if (
    !input.core &&
    !input.desktop &&
    !input.tui &&
    Object.keys(input.adapters ?? {}).length === 0
  ) {
    throw new Error('Dev store input must supply at least one channel.')
  }
  return input
}

function parseInputChannel(value: unknown, label: string, sourceDir: string): InputChannel {
  if (!isRecord(value)) throw new Error(`${label} must be an object.`)
  for (const key of Object.keys(value)) {
    if (!['version', 'publishedAt', 'artifacts'].includes(key)) {
      throw new Error(`Unknown ${label} field ${key}.`)
    }
  }
  const version = requireString(value.version, `${label}.version`)
  if (!REGISTRY_VERSION_PATTERN.test(version)) {
    throw new Error(`${label}.version is not a valid semver version.`)
  }
  const publishedAt =
    value.publishedAt === undefined
      ? undefined
      : requireString(value.publishedAt, `${label}.publishedAt`)
  if (!isRecord(value.artifacts)) throw new Error(`${label}.artifacts must be an object.`)
  const entries = Object.entries(value.artifacts)
  if (entries.length === 0) throw new Error(`${label}.artifacts must not be empty.`)
  const artifacts: Record<string, string> = {}
  for (const [target, rawPath] of entries) {
    if (!REGISTRY_TARGET_PATTERN.test(target)) {
      throw new Error(`${label}.artifacts.${target} is not a valid target.`)
    }
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      throw new Error(`${label}.artifacts.${target} must be a file path.`)
    }
    const path = rawPath.trim()
    artifacts[target] = isAbsolute(path) ? path : resolve(sourceDir, path)
  }
  return {
    version,
    ...(publishedAt ? { publishedAt } : {}),
    artifacts,
  }
}

function readStoreState(statePath: string): DevStoreState {
  if (!existsSync(statePath)) {
    return { schemaVersion: 1, baseUrl: '', updatedAt: '' }
  }
  let value: unknown
  try {
    value = JSON.parse(readFileSync(statePath, 'utf8'))
  } catch (cause) {
    throw new Error(`Dev store state ${statePath} is not valid JSON: ${message(cause)}`, {
      cause,
    })
  }
  if (!isRecord(value)) throw new Error(`Dev store state ${statePath} must be an object.`)
  if (value.schemaVersion !== 1) {
    throw new Error(`Dev store state ${statePath} schemaVersion must be 1.`)
  }
  const state: DevStoreState = {
    schemaVersion: 1,
    baseUrl: typeof value.baseUrl === 'string' ? value.baseUrl : '',
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
  }
  for (const channel of ['core', 'desktop', 'tui'] as const) {
    if (value[channel] !== undefined) {
      state[channel] = parseStateRelease(value[channel], channel)
    }
  }
  if (value.adapters !== undefined) {
    if (!isRecord(value.adapters)) {
      throw new Error(`Dev store state ${statePath} adapters must be an object.`)
    }
    const adapters: Partial<Record<AdapterKind, DevStoreRelease>> = {}
    for (const [kind, entry] of Object.entries(value.adapters)) {
      if (!ADAPTER_KINDS.includes(kind as AdapterKind)) {
        throw new Error(`Dev store state ${statePath} has unknown adapter kind ${kind}.`)
      }
      adapters[kind as AdapterKind] = parseStateRelease(entry, `adapters.${kind}`)
    }
    state.adapters = adapters
  }
  return state
}

function parseStateRelease(value: unknown, label: string): DevStoreRelease {
  if (!isRecord(value)) throw new Error(`Dev store state ${label} must be an object.`)
  const version = requireString(value.version, `dev-store.${label}.version`)
  if (!REGISTRY_VERSION_PATTERN.test(version)) {
    throw new Error(`dev-store.${label}.version is not a valid semver version.`)
  }
  const publishedAt =
    value.publishedAt === undefined
      ? undefined
      : requireString(value.publishedAt, `dev-store.${label}.publishedAt`)
  if (!isRecord(value.artifacts)) {
    throw new Error(`dev-store.${label}.artifacts must be an object.`)
  }
  const entries = Object.entries(value.artifacts)
  if (entries.length === 0) {
    throw new Error(`dev-store.${label}.artifacts must not be empty.`)
  }
  const artifacts: Record<string, DevStoreArtifact> = {}
  for (const [target, entry] of entries) {
    const path = `dev-store.${label}.artifacts.${target}`
    if (!REGISTRY_TARGET_PATTERN.test(target)) {
      throw new Error(`${path} is not a valid target.`)
    }
    if (!isRecord(entry)) throw new Error(`${path} must be an object.`)
    const rawFile = requireString(entry.file, `${path}.file`)
    let file: string
    try {
      file = assertSafeRelativeFile(rawFile, `${path}.file`)
    } catch (cause) {
      throw new Error(`${path}.file is invalid: ${message(cause)}`, { cause })
    }
    if (!file.startsWith('artifacts/')) {
      throw new Error(`${path}.file must stay under artifacts/.`)
    }
    const sha256 = requireString(entry.sha256, `${path}.sha256`).toLowerCase()
    if (!REGISTRY_SHA256_PATTERN.test(sha256)) {
      throw new Error(`${path}.sha256 must be a SHA-256 digest.`)
    }
    const size = entry.size
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
      throw new Error(`${path}.size must be a positive integer.`)
    }
    artifacts[target] = { file, sha256, size }
  }
  return {
    version,
    ...(publishedAt ? { publishedAt } : {}),
    artifacts,
  }
}

function requireString(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${path} must be a string.`)
  return value.trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

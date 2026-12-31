// Pure helpers for `pnpm task release test` and `pnpm task registry`.
//
// A test release builds only the host target for selected channels into an
// ignored staging directory and refreshes the unsigned local dev store. It
// never bumps manifests, commits, tags, pushes, or dispatches workflows. The
// version helpers, build plan, and registry probe stay independent from the
// process so tests can inject clocks, commits, fetch implementations, and
// version sources.

import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { ADAPTER_KINDS, CLIENT_CHANNELS } from './release-sources.mjs'
import { DEFAULT_REGISTRY_URL } from './release-status.mjs'
import { bumpVersion, compareVersions, normalizeVersion } from './release-version.mjs'

export const TEST_RELEASE_CHANNELS = ['cli', 'desktop', 'tui', 'adapters']
export const TEST_RELEASE_TARGETS = [...CLIENT_CHANNELS, ...ADAPTER_KINDS]
export const TEST_RELEASE_DEFAULT_HOST = '127.0.0.1'
export const TEST_RELEASE_DEFAULT_PORT = 8799
export const TEST_RELEASE_LIVE_TIMEOUT_MS = 3_000
export const TEST_RELEASE_PROBE_TIMEOUT_MS = 1_500

/** Matches `REGISTRY_VERSION_PATTERN` in packages/registry. */
export const REGISTRY_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

export const REGISTRY_MANIFEST_PATHS = {
  cli: 'core/clara/index.json',
  desktop: 'providers/clara/interfaces/desktop/index.json',
  tui: 'providers/clara/interfaces/tui/index.json',
  ...Object.fromEntries(
    ADAPTER_KINDS.map((kind) => [kind, `providers/clara/adapters/${kind}/index.json`])
  ),
}

export const CLI_README =
  'Clara packaged command: run `clara setup` to create the hub owner,\n' +
  'start the stack, and optionally install the login service.\n'

export class TestReleaseUsageError extends Error {
  constructor(message) {
    super(message)
    this.name = 'TestReleaseUsageError'
    this.code = 2
  }
}

/** Parse `release test [channels...]`. */
export function parseTestReleaseArgs(args, { command = 'release test' } = {}) {
  let parsed
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {},
    })
  } catch (error) {
    if (command === 'release test' && args.includes('--serve')) {
      throw new TestReleaseUsageError(
        'release test: --serve was moved to `pnpm task registry`; use that to serve the dev store.'
      )
    }
    throw new TestReleaseUsageError(
      `${command}: ${error instanceof Error ? error.message : String(error)}`
    )
  }

  const { values, positionals } = parsed
  const requested = positionals.length > 0 ? positionals : ['all']
  const channels = normalizeTestChannels(requested, { command })
  const explicitDesktop = positionals.includes('desktop')

  return {
    channels,
    targets: expandTestChannels(channels),
    request: requested,
    explicitDesktop,
    defaulted: positionals.length === 0,
  }
}

const DEV_REGISTRY_SOURCE_ID = 'dev'

export function registryConfigPathForEnv(env = process.env, home = homedir()) {
  const override = env.CLARA_CONFIG_DIR?.trim()
  return join(override ? resolve(override) : join(home, '.config', 'clara'), 'config.json')
}

function wildcardHost(hostname) {
  const host = String(hostname)
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
  return host === '0.0.0.0' || host === '::' || host === '::0'
}

function loopbackDevHost(hostname) {
  const host = String(hostname)
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
  return host === 'localhost' || host === '::1' || host === '127.0.0.1' || host.startsWith('127.')
}

function normalizeDevSourceUrl(value, path = 'registry config') {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new TestReleaseUsageError(
      `dev registry: the dev source URL in ${path} is not a valid URL: ${value}`
    )
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new TestReleaseUsageError(
      `dev registry: the dev source URL in ${path} must not contain credentials, a query, or a fragment.`
    )
  }
  if (url.protocol !== 'http:') {
    throw new TestReleaseUsageError(
      `dev registry: the dev source URL in ${path} must use http:// because the dev registry serves the store over plain HTTP.`
    )
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (wildcardHost(hostname)) {
    throw new TestReleaseUsageError(
      `dev registry: the dev source URL in ${path} must name a concrete host (not ${hostname}); use the host's own IP or hostname.`
    )
  }
  const pathname = url.pathname.replace(/\/+$/, '')
  url.pathname = pathname.endsWith('/v1') ? pathname : `${pathname}/v1`
  url.search = ''
  url.hash = ''
  const baseUrl = url.toString().replace(/\/+$/, '')
  const port = url.port ? Number(url.port) : 80
  if (!Number.isInteger(port) || port <= 0 || port > 65_535) {
    throw new TestReleaseUsageError(
      `dev registry: the dev source URL in ${path} has an invalid port.`
    )
  }
  const loopback = loopbackDevHost(hostname)
  const bindHost = loopback
    ? hostname === '::1'
      ? '::1'
      : '127.0.0.1'
    : hostname.includes(':')
      ? '::'
      : '0.0.0.0'
  const probeHost = loopback
    ? hostname === '::1'
      ? '::1'
      : '127.0.0.1'
    : bindHost === '::'
      ? '::1'
      : '127.0.0.1'
  return { baseUrl, hostname, port, bindHost, probeHost, loopback }
}

/** Parse and validate the dev source from the shared registry config JSON. */
export function parseConfiguredDevSource(config, path = 'registry config') {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new TestReleaseUsageError(`dev registry: ${path} is not a valid registry config.`)
  }
  const registries = config.registries
  if (!registries || typeof registries !== 'object' || Array.isArray(registries)) {
    throw new TestReleaseUsageError(`dev registry: ${path} has no registries.`)
  }
  const dev = registries[DEV_REGISTRY_SOURCE_ID]
  if (!dev || typeof dev !== 'object' || Array.isArray(dev)) {
    throw new TestReleaseUsageError(
      `dev registry: no registry source named "dev" is configured in ${path}. ` +
        'Add a registry called "dev" in the hub panel (Store), or run ' +
        '`clara registry add dev http://<host-ip>:8799/v1 --trusted --no-check`, then try again.'
    )
  }
  if (dev.enabled === false) {
    throw new TestReleaseUsageError(
      `dev registry: the registry source "dev" is disabled in ${path}; enable it before using the dev store.`
    )
  }
  if (typeof dev.url !== 'string' || !dev.url.trim()) {
    throw new TestReleaseUsageError(
      `dev registry: the registry source "dev" in ${path} has no URL.`
    )
  }
  return { ...normalizeDevSourceUrl(dev.url.trim(), path), path, source: dev }
}

export function resolveConfiguredDevSource({
  env = process.env,
  path = registryConfigPathForEnv(env),
  readFileImpl = readFileSync,
} = {}) {
  let text
  try {
    text = readFileImpl(path, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new TestReleaseUsageError(
        `dev registry: no registry source named "dev" is configured in ${path}. ` +
          'Add a registry called "dev" in the hub panel (Store), or run ' +
          '`clara registry add dev http://<host-ip>:8799/v1 --trusted --no-check`, then try again.'
      )
    }
    throw new TestReleaseUsageError(
      `dev registry: could not read registry config ${path}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  let config
  try {
    config = JSON.parse(text)
  } catch (error) {
    throw new TestReleaseUsageError(
      `dev registry: ${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  return parseConfiguredDevSource(config, path)
}

/** Validate and deduplicate high-level channel names in canonical order. */
export function normalizeTestChannels(input, { command = 'release test' } = {}) {
  const values = Array.isArray(input) ? input : [input]
  if (values.length === 0) return [...TEST_RELEASE_CHANNELS]
  const list = []
  let all = false
  for (const raw of values) {
    for (const token of String(raw)
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)) {
      if (token === 'all') {
        all = true
        continue
      }
      if (!TEST_RELEASE_CHANNELS.includes(token)) {
        throw new TestReleaseUsageError(
          `${command}: unknown channel "${token}"; use cli, desktop, tui, adapters, or all.`
        )
      }
      list.push(token)
    }
  }
  if (all || list.length === 0) return [...TEST_RELEASE_CHANNELS]
  const selected = new Set(list)
  return TEST_RELEASE_CHANNELS.filter((channel) => selected.has(channel))
}

/** Expand the high-level `adapters` channel to the three adapter kinds. */
export function expandTestChannels(channels) {
  const normalized = normalizeTestChannels(channels)
  const targets = []
  for (const channel of normalized) {
    if (channel === 'adapters') targets.push(...ADAPTER_KINDS)
    else targets.push(channel)
  }
  return targets
}

/** Detect the host target name shared with the adapter build script. */
export function hostTarget({
  platform = process.platform,
  arch = process.arch,
  musl = false,
} = {}) {
  if (!['linux', 'darwin', 'win32'].includes(platform)) {
    throw new Error(
      `Unsupported host platform "${platform}"; test releases support linux, darwin, and win32.`
    )
  }
  if (!['x64', 'arm64'].includes(arch)) {
    throw new Error(`Unsupported host architecture "${arch}"; use x64 or arm64.`)
  }
  return `${platform}-${arch}${platform === 'linux' && musl ? '-musl' : ''}`
}

export function detectMusl({
  platform = process.platform,
  existsSyncImpl = existsSync,
  spawnSyncImpl = spawnSync,
  report,
} = {}) {
  if (platform !== 'linux') return false
  if (existsSyncImpl('/etc/alpine-release')) return true
  const result = spawnSyncImpl('ldd', ['--version'], { encoding: 'utf8', timeout: 2_000 })
  if (/musl/i.test(`${result.stdout ?? ''}${result.stderr ?? ''}`)) return true
  try {
    const resolved = report ?? process.report?.getReport?.()
    return Boolean(resolved?.header && !resolved.header.glibcVersionRuntime)
  } catch {
    return false
  }
}

export function detectHostTarget({ platform = process.platform, arch = process.arch, musl } = {}) {
  const resolvedMusl = musl ?? (platform === 'linux' ? detectMusl({ platform }) : false)
  return hostTarget({ platform, arch, musl: resolvedMusl })
}

/** Convert a host target such as `win32-x64` to a Bun compile target. */
export function bunTargetFor(target) {
  const text = String(target ?? '').trim()
  if (!/^(?:linux|darwin|win32)-/.test(text)) {
    throw new Error(`Cannot derive a Bun target from "${target}".`)
  }
  return `bun-${text.replace(/^win32-/, 'windows-')}`
}

/** Desktop bundle support for one host target. */
export function desktopSupportForTarget(target) {
  const platform = String(target ?? '').split('-')[0]
  if (platform === 'linux') {
    if (String(target).endsWith('-musl')) {
      return {
        supported: false,
        platform,
        reason: `desktop bundles are not available for musl target ${target}`,
      }
    }
    return {
      supported: true,
      platform,
      bundles: 'appimage',
      artifactLabel: 'clara-desktop binary',
      artifactMatch: /^clara-desktop$/,
    }
  }
  if (platform === 'darwin') {
    return {
      supported: true,
      platform,
      bundles: 'app,dmg',
      artifactLabel: '.dmg installer',
      artifactMatch: /\.dmg$/i,
    }
  }
  if (platform === 'win32') {
    return {
      supported: true,
      platform,
      bundles: 'nsis',
      artifactLabel: '.exe installer',
      artifactMatch: /setup\.exe$/i,
    }
  }
  return {
    supported: false,
    platform,
    reason: 'desktop bundles require Linux, macOS, or Windows',
  }
}

/** Choose one desktop installer file name for the host platform. */
export function selectDesktopInstaller(files, platformOrTarget) {
  const support = desktopSupportForTarget(platformOrTarget)
  if (!support.supported) return undefined
  const matches = [...files]
    .filter((file) => support.artifactMatch.test(String(file)))
    .sort((left, right) => String(left).localeCompare(String(right)))
  return matches[0]
}

function linuxDesktopHostReady(spawnSyncImpl) {
  const result = spawnSyncImpl('pkg-config', ['--exists', 'webkit2gtk-4.1', 'gtk+-3.0'], {
    encoding: 'utf8',
  })
  return !result.error && result.status === 0
}

function desktopDockerReady(spawnSyncImpl) {
  const daemon = spawnSyncImpl('docker', ['version'], { encoding: 'utf8' })
  if (daemon.error || daemon.status !== 0) return false
  const buildx = spawnSyncImpl('docker', ['buildx', 'version'], { encoding: 'utf8' })
  return !buildx.error && buildx.status === 0
}

/**
 * Pick how to build the Linux desktop bundle. A host build uses build-release
 * when the Tauri/WebKit packages are present; otherwise Docker is required.
 * macOS and Windows always build on the host.
 */
export function selectDesktopBuildMode(
  target,
  { platform = process.platform, spawnSyncImpl = spawnSync } = {}
) {
  const support = desktopSupportForTarget(target)
  if (!support.supported) return undefined
  if (support.platform !== 'linux' || platform !== 'linux') return { mode: 'host' }
  if (linuxDesktopHostReady(spawnSyncImpl)) return { mode: 'host' }
  if (desktopDockerReady(spawnSyncImpl)) return { mode: 'docker' }
  throw new Error(
    `Building Clara Desktop on Linux for ${target} needs the Tauri Linux build packages ` +
      '(webkit2gtk-4.1, gtk+-3.0, patchelf, and the desktop bundle dependencies) or a ' +
      'running Docker install with buildx.'
  )
}

/** The stable numeric core of a semver version. */
export function stableCoreVersion(value) {
  const normalized = normalizeVersion(value)
  const match = /^(\d+\.\d+\.\d+)/.exec(normalized)
  if (!match) throw new Error(`Invalid version "${value}".`)
  return match[1]
}

/** Return the stable core for a published version, or undefined for prereleases. */
export function stablePublishedVersion(value) {
  let normalized
  try {
    normalized = normalizeVersion(value)
  } catch {
    return undefined
  }
  const match = /^(\d+\.\d+\.\d+)/.exec(normalized)
  if (!match) return undefined
  const suffix = normalized.slice(match[1].length)
  if (suffix.startsWith('-')) return undefined
  return match[1]
}

function liveVersionList(value) {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value
  if (typeof value === 'string') return [value]
  if (typeof value === 'object') {
    if (value.versions && typeof value.versions === 'object' && !Array.isArray(value.versions)) {
      return Object.keys(value.versions)
    }
    return Object.keys(value)
  }
  return []
}

/** Newest stable version from a list or a manifest `versions` map. */
export function selectStableLiveVersion(value) {
  const candidates = liveVersionList(value)
    .map((version) => stablePublishedVersion(version))
    .filter((version) => version !== undefined)
  if (candidates.length === 0) return undefined
  let best = candidates[0]
  for (const candidate of candidates.slice(1)) {
    if (compareVersions(candidate, best) > 0) best = candidate
  }
  return best
}

/** Max of the local stable core and the newest stable live version. */
export function testVersionBaseline(localVersion, liveVersion) {
  let baseline = stableCoreVersion(localVersion)
  const live =
    typeof liveVersion === 'string' || liveVersion === undefined || liveVersion === null
      ? typeof liveVersion === 'string'
        ? stablePublishedVersion(liveVersion)
        : undefined
      : selectStableLiveVersion(liveVersion)
  if (live && compareVersions(live, baseline) > 0) baseline = live
  return baseline
}

function buildMetadataFor(sha) {
  if (sha === undefined || sha === null) return ''
  const value = String(sha).trim()
  if (!value) return ''
  if (!/^[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*$/.test(value)) {
    throw new Error(`Invalid build metadata "${sha}".`)
  }
  return value
}

function timeStamp(now) {
  const value = now instanceof Date ? now.getTime() : Number(now)
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid test version time "${now}".`)
  }
  return value
}

/**
 * Derive `<next patch>-dev.<timestamp>[+<sha>]` from the local and live
 * baselines. The result sorts above the live stable release and below the next
 * stable patch.
 */
export function deriveTestVersion({ localVersion, liveVersion, now = Date.now(), sha } = {}) {
  if (localVersion === undefined) throw new Error('A local version is required.')
  const baseline = testVersionBaseline(localVersion, liveVersion)
  const next = bumpVersion(baseline, 'patch')
  const metadata = buildMetadataFor(sha)
  const version = `${next}-dev.${timeStamp(now)}${metadata ? `+${metadata}` : ''}`
  if (!REGISTRY_VERSION_PATTERN.test(version)) {
    throw new Error(`Derived test version "${version}" is not valid semver.`)
  }
  return version
}

/** Resolve one target's baseline and test version from provided inputs. */
export function resolveTestVersion({ id, localVersion, liveVersion, now = Date.now(), sha } = {}) {
  const live =
    Array.isArray(liveVersion) || (liveVersion && typeof liveVersion === 'object')
      ? selectStableLiveVersion(liveVersion)
      : typeof liveVersion === 'string'
        ? stablePublishedVersion(liveVersion)
        : undefined
  const baseline = testVersionBaseline(localVersion, live)
  const version = deriveTestVersion({
    localVersion,
    liveVersion: live,
    now,
    sha,
  })
  return {
    ...(id ? { id } : {}),
    localVersion,
    ...(live ? { liveVersion: live } : {}),
    baseline,
    version,
  }
}

/** Resolve versions synchronously from injected local and live sources. */
export function resolveTestVersions({
  targets = TEST_RELEASE_TARGETS,
  localVersions,
  liveVersions = {},
  now = Date.now(),
  sha,
} = {}) {
  const entries = {}
  for (const id of targets) {
    const localVersion = localVersions?.[id]
    if (typeof localVersion !== 'string' || !localVersion) {
      throw new Error(`Missing local version for ${id}.`)
    }
    entries[id] = resolveTestVersion({
      id,
      localVersion,
      liveVersion: liveVersions?.[id],
      now,
      sha,
    })
  }
  const versions = Object.fromEntries(
    Object.entries(entries).map(([id, entry]) => [id, entry.version])
  )
  return { entries, versions }
}

/** Fetch published version lists from the official registry, tolerating failures. */
export async function fetchLiveChannelVersions({
  targets = TEST_RELEASE_TARGETS,
  registryUrl = DEFAULT_REGISTRY_URL,
  fetchImpl = fetch,
  timeoutMs = TEST_RELEASE_LIVE_TIMEOUT_MS,
} = {}) {
  const base = String(registryUrl).replace(/\/+$/, '')
  const versions = {}
  const warnings = []

  await Promise.all(
    targets.map(async (id) => {
      const relative = REGISTRY_MANIFEST_PATHS[id]
      if (!relative) return
      const url = `${base}/${relative}`
      try {
        const response = await fetchImpl(url, {
          headers: { accept: 'application/json', 'user-agent': 'clara-release-test' },
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (response.status === 404) {
          versions[id] = []
          return
        }
        if (!response.ok) {
          versions[id] = []
          warnings.push(`Could not read ${id} from ${base}: HTTP ${response.status}`)
          return
        }
        const payload = await response.json()
        const map = payload && typeof payload === 'object' ? payload.versions : undefined
        if (!map || typeof map !== 'object' || Array.isArray(map)) {
          versions[id] = []
          warnings.push(`Registry manifest for ${id} has no versions map.`)
          return
        }
        versions[id] = Object.keys(map)
      } catch (error) {
        versions[id] = []
        warnings.push(
          `Could not read ${id} from ${base}: ${error instanceof Error ? error.message : String(error)}`
        )
      }
    })
  )

  return { versions, warnings }
}

/**
 * Resolve target versions from local manifests and live registry data.
 * Passing `liveVersions` skips fetching; failed fetches fall back to local.
 */
export async function resolveTestChannelVersions({
  targets = TEST_RELEASE_TARGETS,
  localVersions,
  liveVersions,
  now = Date.now(),
  sha,
  registryUrl = DEFAULT_REGISTRY_URL,
  fetchImpl = fetch,
  timeoutMs = TEST_RELEASE_LIVE_TIMEOUT_MS,
} = {}) {
  let live = liveVersions
  let warnings = []
  if (live === undefined) {
    const fetched = await fetchLiveChannelVersions({
      targets,
      registryUrl,
      fetchImpl,
      timeoutMs,
    })
    live = fetched.versions
    warnings = fetched.warnings
  }
  return {
    ...resolveTestVersions({ targets, localVersions, liveVersions: live, now, sha }),
    warnings,
  }
}

/** Resolve the official release key for a test CLI build, falling back offline. */
export async function resolveOfficialPublicKey({
  env = process.env,
  registryUrl = DEFAULT_REGISTRY_URL,
  fetchImpl = fetch,
  timeoutMs = TEST_RELEASE_LIVE_TIMEOUT_MS,
} = {}) {
  const configured = env.CLARA_RELEASE_PUBLIC_KEY?.trim()
  if (configured) return configured
  const base = String(registryUrl).replace(/\/+$/, '')
  try {
    const response = await fetchImpl(`${base}/public-key.txt`, {
      headers: { accept: 'text/plain', 'user-agent': 'clara-release-test' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return undefined
    const text = (await response.text()).trim()
    return text || undefined
  } catch {
    return undefined
  }
}

/** Filter channels for the host, warning/skipping desktop on implicit runs. */
export function selectTestTargetsForHost({ channels, explicitDesktop = false, target } = {}) {
  const normalized = normalizeTestChannels(channels)
  const support = desktopSupportForTarget(target)
  const warnings = []
  const skipped = []
  let selected = normalized

  if (normalized.includes('desktop') && !support.supported) {
    if (explicitDesktop) {
      throw new Error(
        `Desktop test releases are not supported on ${target}: ${support.reason}. ` +
          'Choose another channel or run on Linux, macOS, or Windows without musl.'
      )
    }
    warnings.push(`Desktop test releases are not supported on ${target}; skipping desktop.`)
    skipped.push('desktop')
    selected = normalized.filter((channel) => channel !== 'desktop')
  }

  return {
    channels: selected,
    targets: expandTestChannels(selected),
    warnings,
    skipped,
    desktop: support,
  }
}

export function stageDirectory(root, { now = Date.now(), pid = process.pid } = {}) {
  const stamp = timeStamp(now)
  return join(root, 'dist', 'test-release', `${stamp}-${pid}`)
}

const STAGE_DIRECTORY_PATTERN = /^(\d+)-(\d+)$/

function parseStageDirectory(name) {
  const match = STAGE_DIRECTORY_PATTERN.exec(name)
  if (!match) return undefined
  return { timestamp: Number(match[1]), pid: Number(match[2]) }
}

/**
 * Delete older `dist/test-release/<timestamp>-<pid>` staging builds, keeping
 * the newest `keep` stages plus `keepDir` when supplied. Non-stage entries are
 * ignored, and individual removal failures are returned instead of thrown.
 */
export function pruneTestReleaseStages(root, { keep = 2, keepDir } = {}) {
  const stagesDir = join(root, 'dist', 'test-release')
  let entries
  try {
    entries = readdirSync(stagesDir, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return { kept: [], removed: [], failed: [] }
    throw error
  }

  const stages = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, order: parseStageDirectory(entry.name) }))
    .filter((stage) => stage.order)
    .sort(
      (left, right) =>
        right.order.timestamp - left.order.timestamp || right.order.pid - left.order.pid
    )

  const limit = Math.max(1, Math.trunc(keep))
  const kept = new Set()
  if (keepDir) {
    const keepName = basename(resolve(keepDir))
    if (stages.some((stage) => stage.name === keepName)) kept.add(keepName)
  }
  for (const stage of stages) {
    if (kept.size >= limit) break
    kept.add(stage.name)
  }

  const removed = []
  const failed = []
  for (const stage of stages) {
    if (kept.has(stage.name)) continue
    try {
      rmSync(join(stagesDir, stage.name), { recursive: true, force: true })
      removed.push(stage.name)
    } catch (error) {
      failed.push({
        name: stage.name,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return {
    kept: stages.filter((stage) => kept.has(stage.name)).map((stage) => stage.name),
    removed,
    failed,
  }
}

function versionValue(versions, id) {
  const value = versions?.[id]
  if (typeof value === 'string' && value) return value
  if (value && typeof value === 'object' && typeof value.version === 'string' && value.version) {
    return value.version
  }
  throw new Error(`Missing version for ${id}.`)
}

function powerShellQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

/**
 * Build a declarative host-only build plan for the selected channels.
 * The plan is pure; `runTestReleasePlan` executes its steps.
 */
export function createTestReleasePlan({
  root,
  stageDir,
  target,
  channels,
  versions,
  now = Date.now(),
  publishedAt,
  explicitDesktop,
  desktopBuild = { mode: 'host' },
  officialPublicKey,
} = {}) {
  if (!root) throw new Error('A repository root is required.')
  if (!stageDir) throw new Error('A staging directory is required.')
  const desktopExplicit =
    explicitDesktop !== undefined
      ? explicitDesktop
      : Array.isArray(channels)
        ? channels.some((channel) =>
            String(channel)
              .split(',')
              .map((value) => value.trim())
              .includes('desktop')
          )
        : channels === 'desktop'
  const selection = selectTestTargetsForHost({
    channels,
    explicitDesktop: desktopExplicit,
    target,
  })
  const effectiveChannels = selection.channels
  const timestamp = timeStamp(now)
  const published = publishedAt ?? new Date(timestamp).toISOString()
  const executable = String(target).startsWith('win32-') ? '.exe' : ''
  const bunTarget = bunTargetFor(target)
  const steps = []
  const store = {}
  let desktop

  if (effectiveChannels.includes('cli')) {
    const version = versionValue(versions, 'cli')
    const coreDir = join(stageDir, 'core')
    const binary = join(coreDir, `clara${executable}`)
    const readme = join(coreDir, 'README.txt')
    const archive = join(
      coreDir,
      String(target).startsWith('win32-') ? `clara-${target}.zip` : `clara-${target}.tar.gz`
    )

    steps.push({
      type: 'writeFile',
      id: 'cli-readme',
      path: readme,
      content: CLI_README,
    })
    steps.push({
      type: 'spawn',
      id: 'cli-build',
      label: 'Building Clara command',
      command: process.execPath,
      args: [
        join(root, 'apps/cli/scripts/build-binary.mjs'),
        '--target',
        bunTarget,
        '--outfile',
        binary,
      ],
      cwd: root,
      env: {
        CLARA_VERSION: version,
        ...(officialPublicKey?.trim()
          ? { CLARA_RELEASE_PUBLIC_KEY: officialPublicKey.trim() }
          : {}),
      },
    })

    if (String(target).startsWith('win32-')) {
      const command =
        `Compress-Archive -Path ${powerShellQuote(binary)},${powerShellQuote(readme)} ` +
        `-DestinationPath ${powerShellQuote(archive)} -Force`
      steps.push({
        type: 'spawn',
        id: 'cli-package',
        label: 'Packaging Clara command archive',
        command: 'powershell.exe',
        args: ['-NoProfile', '-Command', command],
        cwd: root,
      })
    } else {
      steps.push({
        type: 'spawn',
        id: 'cli-package',
        label: 'Packaging Clara command archive',
        command: 'tar',
        args: ['-czf', archive, '-C', coreDir, `clara${executable}`, 'README.txt'],
        cwd: root,
      })
    }

    store.core = { version, publishedAt: published, artifacts: { [target]: archive } }
  }

  if (effectiveChannels.includes('tui')) {
    const version = versionValue(versions, 'tui')
    const tuiDir = join(stageDir, 'tui')
    const outfile = join(tuiDir, `clara-tui${executable}`)
    const artifact = join(tuiDir, `clara-tui-${target}${executable}`)

    steps.push({
      type: 'spawn',
      id: 'tui-build',
      label: 'Building Clara terminal',
      command: process.execPath,
      args: [
        join(root, 'apps/tui/scripts/build-binary.mjs'),
        '--target',
        bunTarget,
        '--outfile',
        outfile,
      ],
      cwd: root,
      env: { CLARA_VERSION: version },
    })
    steps.push({
      type: 'copyFile',
      id: 'tui-collect',
      from: outfile,
      to: artifact,
    })

    store.tui = { version, publishedAt: published, artifacts: { [target]: artifact } }
  }

  if (effectiveChannels.includes('adapters')) {
    const adaptersDir = join(stageDir, 'adapters')
    const adapterStore = {}
    for (const kind of ADAPTER_KINDS) {
      const version = versionValue(versions, kind)
      const archive = join(adaptersDir, kind, `clara-adapter-${kind}-v${version}-${target}.tar.gz`)
      steps.push({
        type: 'spawn',
        id: `adapter-${kind}-build`,
        label: `Building Clara ${kind} adapter`,
        command: process.execPath,
        args: [
          join(root, 'tools/adapters/build.mjs'),
          '--kind',
          kind,
          '--version',
          version,
          '--targets',
          target,
          '--build',
          adaptersDir,
        ],
        cwd: root,
      })
      adapterStore[kind] = {
        version,
        publishedAt: published,
        artifacts: { [target]: archive },
      }
    }
    store.adapters = adapterStore
  }

  if (effectiveChannels.includes('desktop')) {
    const support = selection.desktop
    const version = versionValue(versions, 'desktop')
    const outputDir = join(stageDir, 'desktop')
    const mode = desktopBuild?.mode ?? 'host'
    if (mode !== 'host' && mode !== 'docker') {
      throw new Error(`Unknown desktop build mode "${mode}".`)
    }
    const script =
      mode === 'docker'
        ? join(root, 'apps/desktop/scripts/build-docker.mjs')
        : join(root, 'apps/desktop/scripts/build-release.mjs')

    const args = [script, '--version', version, '--bundles', support.bundles, '--output', outputDir]
    if (mode === 'host' && support.platform === 'linux') args.push('--include-binary')
    steps.push({
      type: 'spawn',
      id: 'desktop-build',
      label:
        mode === 'docker'
          ? 'Building Clara desktop installer in Docker'
          : 'Building Clara desktop installer',
      command: process.execPath,
      args,
      cwd: root,
    })

    desktop = {
      target,
      platform: support.platform,
      bundles: support.bundles,
      outputDir,
      artifactLabel: support.artifactLabel,
      mode,
    }
    store.desktop = { version, publishedAt: published, artifacts: {} }
  }

  return {
    root,
    stageDir,
    target,
    channels: effectiveChannels,
    targets: selection.targets,
    warnings: selection.warnings,
    skipped: selection.skipped,
    desktop,
    steps,
    store,
    publishedAt: published,
  }
}

/** Fill the desktop artifact into a store input assembled by the plan. */
export function createTestStoreInput(plan, { desktopArtifact } = {}) {
  const input = {}
  if (plan.store.core) input.core = plan.store.core
  if (plan.store.desktop) {
    if (!desktopArtifact) {
      throw new Error('The desktop installer artifact is required for the store input.')
    }
    input.desktop = {
      ...plan.store.desktop,
      artifacts: { [plan.target]: desktopArtifact },
    }
  }
  if (plan.store.tui) input.tui = plan.store.tui
  if (plan.store.adapters) input.adapters = plan.store.adapters
  return input
}

export function devStorePaths(root, { baseUrl }) {
  return {
    storeDir: join(root, 'dist', 'dev-registry'),
    themesDir: join(root, 'apps/registry/themes/clara'),
    baseUrl: baseUrl.replace(/\/+$/, ''),
  }
}

export function createDevStoreArgs({ inputPath, storeDir, baseUrl, themesDir }) {
  return [
    '--filter',
    '@clara/registry-site',
    'exec',
    'tsx',
    'src/cli.ts',
    'dev-store',
    '--input',
    inputPath,
    '--out',
    storeDir,
    '--base-url',
    baseUrl,
    '--themes',
    themesDir,
    '--dev-key',
    '--configure-dev',
  ]
}

export function createServeArgs({ storeDir, host, port, publicUrl }) {
  return [
    '--filter',
    '@clara/registry-site',
    'exec',
    'tsx',
    'src/cli.ts',
    'serve',
    '--dir',
    storeDir,
    '--host',
    host,
    '--port',
    String(port),
    ...(publicUrl ? ['--public-url', publicUrl] : []),
  ]
}

function isTimeoutError(error) {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

/**
 * Probe a local dev registry. A 2xx index means it is already serving; any
 * HTTP response outside 2xx means the port is occupied by something else; a
 * connection error means the port is available to start the server.
 */
export async function probeDevRegistry({
  host = TEST_RELEASE_DEFAULT_HOST,
  port = TEST_RELEASE_DEFAULT_PORT,
  fetchImpl = fetch,
  timeoutMs = TEST_RELEASE_PROBE_TIMEOUT_MS,
  expectedIndex,
} = {}) {
  const probeHost = wildcardHost(host)
    ? String(host)
        .replace(/^\[|\]$/g, '')
        .startsWith(':') || String(host).includes('::')
      ? '[::1]'
      : '127.0.0.1'
    : String(host).includes(':') && !String(host).startsWith('[')
      ? `[${host}]`
      : host
  const url = `http://${probeHost}:${port}/v1/index.json`
  let response
  try {
    response = await fetchImpl(url, {
      headers: { accept: 'application/json', 'user-agent': 'clara-release-test' },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    if (isTimeoutError(error)) {
      return {
        state: 'occupied',
        url,
        detail: `the probe timed out after ${timeoutMs}ms`,
      }
    }
    return {
      state: 'available',
      url,
      detail: error instanceof Error ? error.message : String(error),
    }
  }

  const status = typeof response?.status === 'number' ? response.status : undefined
  if (response?.ok === true || (status !== undefined && status >= 200 && status < 300)) {
    if (expectedIndex !== undefined && typeof response.text === 'function') {
      const body = await response.text()
      if (body !== expectedIndex) {
        return {
          state: 'occupied',
          url,
          ...(status !== undefined ? { status } : {}),
          detail: 'a different registry is being served on this port',
        }
      }
    }
    return { state: 'serving', url, ...(status !== undefined ? { status } : {}) }
  }
  return {
    state: 'occupied',
    url,
    ...(status !== undefined ? { status } : {}),
    detail: `HTTP ${status ?? 'response'} is not a usable registry`,
  }
}

export function renderTestReleaseSummary({ plan, entries, storeDir, baseUrl }) {
  const lines = [`Test release target: ${plan.target}`, '', 'Versions:']
  const ids = [...CLIENT_CHANNELS, ...ADAPTER_KINDS].filter((id) => entries[id])
  const width = Math.max(8, ...ids.map((id) => id.length))
  for (const id of ids) {
    const entry = entries[id]
    const baseline =
      entry.liveVersion !== undefined
        ? `local ${entry.localVersion}, live ${entry.liveVersion}`
        : `local ${entry.localVersion}`
    lines.push(`  ${id.padEnd(width)}  ${entry.version}  (${baseline})`)
  }
  for (const warning of plan.warnings ?? []) lines.push('', `Warning: ${warning}`)
  lines.push('', `Stage:  ${plan.stageDir}`)
  lines.push(`Store:  ${storeDir}`)
  lines.push(`URL:    ${baseUrl}`)
  lines.push(
    '',
    'The dev source is configured in the shared CLI config with its local signing key.'
  )
  if (entries.cli) {
    lines.push('', 'Install the test command:')
    lines.push('  clara update --registry dev')
  }
  lines.push('', 'Serve the store with `pnpm task registry`.')
  return lines.join('\n')
}

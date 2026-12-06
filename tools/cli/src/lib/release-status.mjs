// Release status: compare every published artifact with main.
//
// The command reads published GitHub releases, resolves the newest release for
// each channel, and compares its tag with the current main commit through the
// workspace inputs that feed that artifact. The registry packaging paths are
// checked separately so a published release that was never deployed is visible
// too.

import { spawnSync } from 'node:child_process'
import { DEFAULT_REGISTRY_URL as BAKED_REGISTRY_URL } from '../generated/official-url.mjs'
import { ADAPTER_KINDS, CLIENT_CHANNELS, releaseTarget } from './release-sources.mjs'
import { isShippedPath } from './release-paths.mjs'
import { compareVersions, normalizeVersion } from './release-version.mjs'
import { fail } from './router.mjs'
import { git } from './worktree.mjs'

const DEFAULT_GITHUB_API_URL = 'https://api.github.com'

/** Normalize the default so a loopback override without `/v1` still works. */
export function normalizeRegistryUrl(value) {
  const url = new URL(String(value).trim())
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path.endsWith('/v1') ? path : `${path}/v1`
  url.search = ''
  url.hash = ''
  return url.toString().replace(/\/+$/, '')
}

export const DEFAULT_REGISTRY_URL = normalizeRegistryUrl(
  process.env.CLARA_REGISTRY_URL?.trim() || BAKED_REGISTRY_URL
)
const LEGACY_ADAPTER_PREFIX = 'adapters-v'
export const RELEASE_ARTIFACT_IDS = [...CLIENT_CHANNELS, ...ADAPTER_KINDS]

const REGISTRY_PACKAGE_PATHS = {
  cli: 'core/clara/index.json',
  desktop: 'providers/clara/interfaces/desktop/index.json',
  tui: 'providers/clara/interfaces/tui/index.json',
  ...Object.fromEntries(
    ADAPTER_KINDS.map((kind) => [kind, `providers/clara/adapters/${kind}/index.json`])
  ),
}

/** Parse an origin URL or a --repo value into owner/repo. */
export function parseGitHubRepo(value) {
  const text = String(value ?? '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
  if (!text) return undefined
  const match = /github\.com[:/]([^/\s]+)\/([^/\s]+)$/i.exec(text)
  return match ? `${match[1]}/${match[2]}` : undefined
}

export function normalizeRepo(value) {
  const text = String(value ?? '').trim()
  if (!/^[^/\s]+\/[^/\s]+$/.test(text)) {
    fail(`Expected a GitHub repository as owner/repo, received "${text || '(empty)'}".`, 2)
  }
  return text.replace(/\/+$/, '').replace(/\.git$/i, '')
}

/** Version and legacy flag for a tag that belongs to one artifact. */
export function releaseTagInfo(id, tag) {
  const target = releaseTarget(id)
  const prefixes = [target.tagPrefix]
  if (ADAPTER_KINDS.includes(id)) prefixes.push(LEGACY_ADAPTER_PREFIX)

  for (const prefix of prefixes) {
    if (!tag.startsWith(prefix)) continue
    try {
      return {
        version: normalizeVersion(tag.slice(prefix.length)),
        legacy: prefix === LEGACY_ADAPTER_PREFIX,
      }
    } catch {
      return undefined
    }
  }
  return undefined
}

/** Newest published release for one artifact, by semver then publish time. */
export function selectLatestRelease(id, releases) {
  const candidates = []
  for (const release of releases) {
    if (!release || typeof release.tag !== 'string') continue
    const info = releaseTagInfo(id, release.tag)
    if (!info) continue
    candidates.push({ ...release, ...info })
  }

  candidates.sort((left, right) => {
    const byVersion = compareVersions(right.version, left.version)
    if (byVersion !== 0) return byVersion
    if (left.legacy !== right.legacy) return left.legacy ? 1 : -1
    const leftTime = left.publishedAt ? Date.parse(left.publishedAt) : 0
    const rightTime = right.publishedAt ? Date.parse(right.publishedAt) : 0
    if (leftTime !== rightTime) return rightTime - leftTime
    return left.tag.localeCompare(right.tag)
  })

  return candidates[0]
}

/** Normalize a GitHub releases response into the fields the status needs. */
export function parsePublishedReleases(payload) {
  if (!Array.isArray(payload)) {
    throw new Error('GitHub returned a non-array release list.')
  }

  return payload.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    if (entry.draft === true) return []
    if (typeof entry.tag_name !== 'string' || !entry.tag_name) return []
    return [
      {
        tag: entry.tag_name,
        ...(typeof entry.published_at === 'string' ? { publishedAt: entry.published_at } : {}),
        ...(entry.prerelease === true ? { prerelease: true } : {}),
      },
    ]
  })
}

/** Fetch every non-draft release from GitHub, a page at a time. */
export async function fetchPublishedReleases({
  repo,
  token,
  apiUrl = DEFAULT_GITHUB_API_URL,
  fetchImpl = fetch,
}) {
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': 'clara-release-status',
    'x-github-api-version': '2022-11-28',
  }
  if (token) headers.authorization = `Bearer ${token}`

  const releases = []
  for (let page = 1; page <= 20; page += 1) {
    const url = `${apiUrl}/repos/${repo}/releases?per_page=100&page=${page}`
    let response
    try {
      response = await fetchImpl(url, {
        headers,
        signal: AbortSignal.timeout(15_000),
      })
    } catch (cause) {
      throw new Error(
        `Could not reach ${url}: ${cause instanceof Error ? cause.message : String(cause)}`
      )
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      const hint =
        response.status === 401 || response.status === 404
          ? ' Set GITHUB_TOKEN or GH_TOKEN, or run `gh auth login`.'
          : ''
      throw new Error(
        `GitHub API ${response.status} for ${url}.${hint}` +
          (detail.trim() ? `\n${detail.trim()}` : '')
      )
    }

    const batch = await response.json()
    releases.push(...parsePublishedReleases(batch))
    if (!Array.isArray(batch) || batch.length < 100) break
  }

  return releases
}

/** Resolve a GitHub token from the environment or an authenticated gh CLI. */
export function resolveGitHubToken(env = process.env) {
  const configured = env.GITHUB_TOKEN?.trim() || env.GH_TOKEN?.trim()
  if (configured) return configured

  const result = spawnSync('gh', ['auth', 'token'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (result.error || result.status !== 0) return undefined
  return result.stdout.trim() || undefined
}

/** Fetch one registry package manifest and return its published versions. */
async function fetchRegistryPackageVersions({
  id,
  registryUrl = DEFAULT_REGISTRY_URL,
  fetchImpl = fetch,
}) {
  const base = registryUrl.replace(/\/+$/, '')
  const url = `${base}/${REGISTRY_PACKAGE_PATHS[id]}`
  let response
  try {
    response = await fetchImpl(url, {
      headers: { accept: 'application/json', 'user-agent': 'clara-release-status' },
      signal: AbortSignal.timeout(15_000),
    })
  } catch (cause) {
    throw new Error(
      `Could not reach ${url}: ${cause instanceof Error ? cause.message : String(cause)}`
    )
  }

  if (response.status === 404) return { versions: new Set(), missing: true }
  if (!response.ok) {
    throw new Error(`Registry returned ${response.status} for ${url}.`)
  }

  const value = await response.json()
  const versions = value && typeof value === 'object' ? value.versions : undefined
  if (!versions || typeof versions !== 'object' || Array.isArray(versions)) {
    throw new Error(`Registry manifest ${url} has no versions map.`)
  }
  return { versions: new Set(Object.keys(versions)), missing: false }
}

/** Compare the newest released version of every artifact with the registry. */
export async function checkRegistry({
  artifacts,
  registryUrl = DEFAULT_REGISTRY_URL,
  fetchImpl = fetch,
}) {
  const results = await Promise.allSettled(
    RELEASE_ARTIFACT_IDS.map((id) => fetchRegistryPackageVersions({ id, registryUrl, fetchImpl }))
  )

  const packages = new Map()
  const errors = []
  results.forEach((result, index) => {
    const id = RELEASE_ARTIFACT_IDS[index]
    if (result.status === 'fulfilled') packages.set(id, result.value)
    else
      errors.push(
        `${id}: ${result.reason instanceof Error ? result.reason.message : result.reason}`
      )
  })

  const missing = []
  for (const artifact of artifacts) {
    if (!artifact.latest) continue
    const entry = packages.get(artifact.id)
    if (!entry) continue
    if (entry.missing || !entry.versions.has(artifact.latest.version)) {
      missing.push(artifact.id)
    }
  }

  return {
    url: registryUrl,
    state: missing.length > 0 ? 'deploy-required' : errors.length > 0 ? 'unknown' : 'up-to-date',
    missing,
    errors,
  }
}

/** Resolve the ref to compare against main, fetching it when online. */
export function resolveCompareRef(root, requested = 'origin/main', { offline = false } = {}) {
  const warnings = []
  if (!offline) {
    const fetched = git(['fetch', '--tags', '--force', 'origin', 'main'], root, {
      allowFailure: true,
    })
    if (!fetched.ok) {
      warnings.push(`Could not fetch origin/main and tags: ${firstLine(fetched.stderr)}`)
    }
  }

  const candidates = [requested]
  if (requested === 'origin/main') candidates.push('main', 'HEAD')

  for (const candidate of [...new Set(candidates)]) {
    const resolved = git(['rev-parse', '--verify', `${candidate}^{commit}`], root, {
      allowFailure: true,
    })
    if (resolved.ok) {
      return { ref: candidate, commit: resolved.stdout.trim(), warnings }
    }
  }

  throw new Error(`Could not resolve ${requested}. Fetch it or pass --ref <ref>.`)
}

/** Resolve a release tag to the commit it names. */
export function resolveTagCommit(root, tag, { offline = false } = {}) {
  const ref = `refs/tags/${tag}^{commit}`
  let resolved = git(['rev-parse', '--verify', ref], root, { allowFailure: true })
  if (!resolved.ok && !offline) {
    git(['fetch', 'origin', 'tag', tag], root, { allowFailure: true })
    resolved = git(['rev-parse', '--verify', ref], root, { allowFailure: true })
  }
  return resolved.ok ? resolved.stdout.trim() : undefined
}

/** Parse `git log --format=... --name-only` into shipped commits. */
export function parseCommitLog(output) {
  return String(output)
    .split('\x1e')
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) => {
      const lines = part.split(/\r?\n/)
      const header = lines.shift() ?? ''
      const [hash = '', short = '', ...subjectParts] = header.split('\x1f')
      const subject = subjectParts.join('\x1f').trim()
      const files = [...new Set(lines.map((line) => line.trim()).filter(Boolean))]
        .filter(isShippedPath)
        .sort()
      if (files.length === 0) return []
      return [{ hash, short, subject, files }]
    })
}

/** Commits and shipped files after one release tag, for one artifact. */
export function readArtifactChanges(root, base, ref, paths) {
  if (base === ref) return { commits: 0, files: [], recent: [] }

  const result = git(
    ['log', '--format=%x1e%H%x1f%h%x1f%s', '--name-only', `${base}..${ref}`, '--', ...paths],
    root,
    { allowFailure: true }
  )
  if (!result.ok) {
    return {
      commits: 0,
      files: [],
      recent: [],
      error: firstLine(result.stderr),
    }
  }

  const commits = parseCommitLog(result.stdout)
  return {
    commits: commits.length,
    files: [...new Set(commits.flatMap((commit) => commit.files))].sort(),
    recent: commits.slice(0, 5).map(({ short, subject }) => ({ short, subject })),
  }
}

/** Classify one artifact against its latest release and the compared ref. */
export function evaluateArtifact({ id, localVersion, latest, tagCommit, changes }) {
  if (!latest) {
    return {
      state: 'not-released',
      reason: 'No published release was found.',
      command: releaseCommand(id),
    }
  }
  if (!tagCommit) {
    return {
      state: 'unknown',
      reason: `Could not resolve ${latest.tag}.`,
    }
  }
  if (changes.error) {
    return {
      state: 'unknown',
      reason: `Could not compare ${latest.tag}: ${changes.error}`,
    }
  }

  let order
  try {
    order = compareVersions(localVersion, latest.version)
  } catch (error) {
    return {
      state: 'unknown',
      reason: error instanceof Error ? error.message : String(error),
    }
  }

  if (order < 0) {
    return {
      state: 'checkout-behind',
      reason: `Local ${localVersion} is behind ${latest.tag}.`,
      command: 'git pull --ff-only origin main',
    }
  }
  if (order > 0) {
    return {
      state: 'release-required',
      reason: `Local ${localVersion} is ahead of ${latest.tag}.`,
      command: releaseCommand(id),
    }
  }
  if (changes.files.length > 0) {
    return {
      state: 'release-required',
      reason: `${plural(changes.commits, 'commit')} and ${plural(
        changes.files.length,
        'shipped file'
      )} since ${latest.tag}.`,
      command: releaseCommand(id),
    }
  }
  return {
    state: 'up-to-date',
    reason: `Up to date at ${latest.tag}.`,
  }
}

/** Suggest the narrowest release command for one artifact. */
function releaseCommand(id) {
  return ADAPTER_KINDS.includes(id)
    ? `pnpm task release adapters patch --kinds ${id}`
    : `pnpm task release ${id} patch`
}

/** Count the states in a report. */
export function summarize(artifacts) {
  const summary = {
    upToDate: 0,
    releaseRequired: 0,
    notReleased: 0,
    checkoutBehind: 0,
    unknown: 0,
  }
  for (const artifact of artifacts) {
    if (artifact.state === 'up-to-date') summary.upToDate += 1
    else if (artifact.state === 'release-required') summary.releaseRequired += 1
    else if (artifact.state === 'not-released') summary.notReleased += 1
    else if (artifact.state === 'checkout-behind') summary.checkoutBehind += 1
    else summary.unknown += 1
  }
  return summary
}

/** Render the human-readable release status. */
export function renderReleaseStatus(report, { verbose = false } = {}) {
  const lines = ['Clara release status', '']
  lines.push(`Repository:  ${report.repository}`)
  lines.push(`Compare:     ${report.ref} (${report.head})`)
  lines.push(
    `Releases:    ${report.releasesSource === 'local-tags' ? 'local git tags' : 'GitHub published releases'}`
  )
  if (report.warnings?.length) {
    for (const warning of report.warnings) lines.push(`Warning:     ${warning}`)
  }

  const rows = report.artifacts.map((artifact) => ({
    id: artifact.id,
    released: artifact.latest
      ? `${artifact.latest.tag}${artifact.latest.legacy ? ' (legacy)' : ''}`
      : '-',
    local: artifact.localVersion,
    commits: String(artifact.changes.commits),
    state: stateLabel(artifact.state),
  }))
  const idWidth = Math.max('ARTIFACT'.length, ...rows.map((row) => row.id.length))
  const releasedWidth = Math.max('RELEASED'.length, ...rows.map((row) => row.released.length))
  const localWidth = Math.max('LOCAL'.length, ...rows.map((row) => row.local.length))
  const commitWidth = Math.max('COMMITS'.length, ...rows.map((row) => row.commits.length))
  const stateWidth = Math.max('STATE'.length, ...rows.map((row) => row.state.length))

  lines.push('')
  lines.push(
    `${'ARTIFACT'.padEnd(idWidth)}  ${'RELEASED'.padEnd(releasedWidth)}  ${'LOCAL'.padEnd(
      localWidth
    )}  ${'COMMITS'.padEnd(commitWidth)}  ${'STATE'.padEnd(stateWidth)}`
  )
  for (const row of rows) {
    lines.push(
      `${row.id.padEnd(idWidth)}  ${row.released.padEnd(releasedWidth)}  ${row.local.padEnd(
        localWidth
      )}  ${row.commits.padEnd(commitWidth)}  ${row.state.padEnd(stateWidth)}`
    )
  }

  const details = report.artifacts.filter((artifact) => verbose || artifact.state !== 'up-to-date')
  if (details.length > 0) {
    lines.push('', 'Details:')
    for (const artifact of details) {
      lines.push(`  ${artifact.id}: ${artifact.reason}`)
      if (artifact.command) lines.push(`    next: ${artifact.command}`)
      if (verbose && artifact.changes.files.length > 0) {
        lines.push('    files:')
        for (const file of artifact.changes.files.slice(0, 12)) {
          lines.push(`      ${file}`)
        }
        if (artifact.changes.files.length > 12) {
          lines.push(`      ... and ${artifact.changes.files.length - 12} more`)
        }
      }
      if (verbose && artifact.changes.recent.length > 0) {
        lines.push('    commits:')
        for (const commit of artifact.changes.recent) {
          lines.push(`      ${commit.short} ${commit.subject}`)
        }
      }
    }
  }

  if (report.registry) {
    lines.push('', `Registry: ${registryLabel(report.registry)}`)
    if (report.registry.state === 'deploy-required') {
      lines.push('  next: pnpm task deploy registry')
    }
  }

  const summary = report.summary
  const parts = []
  if (summary.upToDate > 0) parts.push(`${summary.upToDate} up to date`)
  if (summary.releaseRequired > 0) parts.push(`${summary.releaseRequired} release required`)
  if (summary.notReleased > 0) parts.push(`${summary.notReleased} never released`)
  if (summary.checkoutBehind > 0) parts.push(`${summary.checkoutBehind} checkout behind`)
  if (summary.unknown > 0) parts.push(`${summary.unknown} unknown`)
  lines.push('', `Summary: ${parts.length > 0 ? parts.join(', ') : 'nothing to report'}.`)

  if (report.artifacts.some((artifact) => artifact.state !== 'up-to-date')) {
    lines.push('Releases publish artifacts only; deploy the registry after publishing.')
  }

  return lines.join('\n')
}

function registryLabel(registry) {
  if (registry.state === 'deploy-required') {
    return `deploy required (${registry.missing.join(', ')} missing)`
  }
  if (registry.state === 'unknown') {
    const detail = registry.errors?.[0] ? `: ${registry.errors[0]}` : ''
    return `unknown (could not read ${registry.url}${detail})`
  }
  if (registry.state === 'skipped') {
    return `not checked (${registry.reason})`
  }
  return 'up to date'
}

function stateLabel(state) {
  return state === 'not-released' ? 'never released' : state.replaceAll('-', ' ')
}

function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function firstLine(value) {
  return String(value ?? '')
    .trim()
    .split(/\r?\n/)[0]
}

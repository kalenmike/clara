/**
 * GitHub release helpers for the registry generator.
 *
 * This mirrors the small surface of `tools/lib/releases.mjs` with types and an
 * injectable fetch so the generator can be tested without network access.
 */

import { compareVersions } from '@clara/registry'
import type { AdapterKind, Release, ReleaseAsset } from './types.ts'

export const ADAPTER_TAG_PREFIX = 'adapters-v'
export const DESKTOP_TAG_PREFIX = 'desktop-v'
export const TUI_TAG_PREFIX = 'tui-v'

/** Tag prefix for one independently released adapter kind. */
export function adapterTagPrefix(kind: AdapterKind): string {
  return `adapter-${kind}-v`
}

export const CLI_PLATFORMS = [
  'linux-x64',
  'linux-arm64',
  'linux-x64-musl',
  'linux-arm64-musl',
  'darwin-x64',
  'darwin-arm64',
  'win32-x64',
  'win32-arm64',
] as const

export const ADAPTER_TARGETS = [
  'linux-x64',
  'linux-arm64',
  'linux-x64-musl',
  'linux-arm64-musl',
  'darwin-x64',
  'darwin-arm64',
  'win32-x64',
  'win32-arm64',
] as const

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export type GitHubOptions = {
  repo: string
  apiUrl?: string
  token?: string
  fetchImpl?: FetchLike
}

export function versionFromTag(tag: string): string | undefined {
  const match = /^(?:adapters-|desktop-|tui-)?v(.+)$/.exec(tag)
  return match?.[1]
}

/** A stable version has no prerelease segment; `+build` metadata is allowed. */
export function isStableVersion(version: string): boolean {
  return version.length > 0 && !version.includes('-')
}

/**
 * Decide whether a tag names a stable version using a channel's version
 * extractor (`versionFromTag` by default, `versionFromAdapterTag` per kind).
 */
export function isStableReleaseTag(
  tag: string,
  versionOf: (tag: string) => string | undefined = versionFromTag
): boolean {
  const version = versionOf(tag)
  return version !== undefined && isStableVersion(version)
}

/** Derive a version from one per-kind adapter tag, e.g. `adapter-opencode-v0.2.1`. */
export function versionFromAdapterTag(kind: AdapterKind, tag: string): string | undefined {
  const prefix = adapterTagPrefix(kind)
  if (!tag.startsWith(prefix)) return undefined
  const version = tag.slice(prefix.length)
  return version || undefined
}

export function isCommandTag(value: string): boolean {
  return /^v\d/.test(value)
}

export function githubToken(): string | undefined {
  return process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim() || undefined
}

/** Fetch the newest published release tag for a prefix, or a command tag. */
export async function fetchLatestReleaseTag(
  options: GitHubOptions & { prefix?: string; label?: string }
): Promise<string> {
  const candidates = await listReleaseCandidates({ ...options, includePrerelease: false })
  if (candidates.length === 0) {
    const prefix = options.prefix ?? ''
    throw new Error(
      `No published ${options.label ?? `${prefix}*`} release was found in ${options.repo}`
    )
  }
  candidates.sort((left, right) => compareReleasesByPublishTime(left.entry, right.entry))
  return candidates[0]!.tag
}

export type FetchReleasesOptions = GitHubOptions & {
  prefix?: string
  /** Include prereleases in the history. Defaults to true. */
  includePrerelease?: boolean
}

/**
 * Fetch every non-draft release whose tag starts with `prefix`, including
 * prereleases. Results keep the GitHub API order; callers that need semantic
 * ordering use `sortReleasesByVersionDescending`.
 */
export async function fetchReleases(options: FetchReleasesOptions): Promise<Release[]> {
  const candidates = await listReleaseCandidates(options)
  const releases: Release[] = []
  for (const { entry, tag } of candidates) {
    const assets = await readAssets(entry, options)
    releases.push({
      tag,
      ...(typeof entry.published_at === 'string' ? { publishedAt: entry.published_at } : {}),
      assets,
    })
  }
  return releases
}

/**
 * Sort releases by semantic version, newest first. The version extractor
 * defaults to the legacy/command/interface tag shapes; pass
 * `versionFromAdapterTag` for per-kind adapter histories.
 */
export function sortReleasesByVersionDescending(
  releases: readonly Release[],
  versionOf: (release: Release) => string | undefined = (release) => versionFromTag(release.tag)
): Release[] {
  return [...releases].sort((left, right) => {
    const leftVersion = versionOf(left)
    const rightVersion = versionOf(right)
    if (leftVersion && rightVersion) {
      const byVersion = compareVersions(rightVersion, leftVersion)
      if (byVersion !== 0) return byVersion
    } else if (leftVersion) {
      return -1
    } else if (rightVersion) {
      return 1
    }
    return left.tag.localeCompare(right.tag)
  })
}

/** Fetch one release by tag. */
export async function fetchRelease(options: GitHubOptions & { tag: string }): Promise<Release> {
  const { repo, apiUrl = 'https://api.github.com', tag } = options
  const value = await githubJson(
    `${apiUrl}/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`,
    options
  )
  if (!isRecord(value)) throw new Error(`GitHub returned a non-object release for ${tag}.`)
  const assets = await readAssets(value, options)
  return {
    tag,
    ...(typeof value.published_at === 'string' ? { publishedAt: value.published_at } : {}),
    assets,
  }
}

async function githubJson(url: string, options: GitHubOptions): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? fetch
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'user-agent': 'clara-registry',
    'x-github-api-version': '2022-11-28',
  }
  if (options.token) headers.authorization = `Bearer ${options.token}`

  let response: Response
  try {
    response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(15_000) })
  } catch (cause) {
    throw new Error(`Could not reach ${url}: ${errorMessage(cause)}`, { cause })
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    const hint =
      response.status === 404
        ? ' Check the tag and --repo; private repositories need GITHUB_TOKEN or GH_TOKEN.'
        : ''
    const body = detail.trim() ? `\n${detail.trim()}` : ''
    throw new Error(`GitHub API ${response.status} for ${url}.${hint}${body}`)
  }
  return response.json()
}

async function readAssets(
  release: Record<string, unknown>,
  options: GitHubOptions
): Promise<ReleaseAsset[]> {
  const listed = Array.isArray(release.assets) ? release.assets : []
  const assets =
    listed.length === 0 || listed.length >= 30 ? await listAssets(release, options) : listed
  return assets.map(normalizeAsset).filter((asset): asset is ReleaseAsset => asset !== undefined)
}

async function listAssets(
  release: Record<string, unknown>,
  options: GitHubOptions
): Promise<unknown[]> {
  const { repo, apiUrl = 'https://api.github.com' } = options
  const url =
    typeof release.id === 'number'
      ? `${apiUrl}/repos/${repo}/releases/${release.id}/assets`
      : typeof release.assets_url === 'string'
        ? release.assets_url
        : undefined
  if (!url) return []
  const assets: unknown[] = []
  const base = url.split('?')[0]!
  for (let page = 1; page <= 20; page += 1) {
    const batch = await githubJson(`${base}?per_page=100&page=${page}`, options)
    if (!Array.isArray(batch) || batch.length === 0) break
    assets.push(...batch)
    if (batch.length < 100) break
  }
  return assets
}

function normalizeAsset(value: unknown): ReleaseAsset | undefined {
  if (!isRecord(value) || typeof value.name !== 'string') return undefined
  return {
    name: value.name,
    ...(typeof value.size === 'number' ? { size: value.size } : {}),
    ...(typeof value.digest === 'string' ? { digest: value.digest } : {}),
    ...(typeof value.browser_download_url === 'string'
      ? { browser_download_url: value.browser_download_url }
      : {}),
  }
}

type ReleaseCandidate = {
  entry: Record<string, unknown>
  tag: string
}

async function listReleaseCandidates(
  options: GitHubOptions & { prefix?: string; includePrerelease?: boolean }
): Promise<ReleaseCandidate[]> {
  const { repo, apiUrl = 'https://api.github.com', prefix = '', includePrerelease = true } = options
  const candidates: ReleaseCandidate[] = []
  for (let page = 1; page <= 20; page += 1) {
    const batch = await githubJson(
      `${apiUrl}/repos/${repo}/releases?per_page=100&page=${page}`,
      options
    )
    if (!Array.isArray(batch) || batch.length === 0) break
    for (const entry of batch) {
      if (!isRecord(entry) || entry.draft === true) continue
      if (entry.prerelease === true && !includePrerelease) continue
      const tag = entry.tag_name
      if (typeof tag !== 'string' || !tag) continue
      if (prefix ? !tag.startsWith(prefix) : !isCommandTag(tag)) continue
      candidates.push({ entry, tag })
    }
    if (batch.length < 100) break
  }
  return candidates
}

function compareReleasesByPublishTime(
  left: Record<string, unknown>,
  right: Record<string, unknown>
): number {
  return (
    releaseTime(right, 'published_at') - releaseTime(left, 'published_at') ||
    releaseTime(right, 'created_at') - releaseTime(left, 'created_at') ||
    String(right.tag_name ?? '').localeCompare(String(left.tag_name ?? ''))
  )
}

function releaseTime(release: Record<string, unknown>, field: string): number {
  const value = release[field]
  if (typeof value !== 'string') return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

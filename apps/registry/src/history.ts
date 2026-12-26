import { sortVersionsDescending } from '@clara/registry'
import {
  adapterReleaseFromKind,
  adapterReleasesFromLegacy,
  coreReleaseFrom,
  desktopReleaseFrom,
  tuiReleaseFrom,
} from './materials.ts'
import {
  ADAPTER_TAG_PREFIX,
  DESKTOP_TAG_PREFIX,
  TUI_TAG_PREFIX,
  isCommandTag,
  versionFromAdapterTag,
  versionFromTag,
} from './releases.ts'
import type {
  AdapterKind,
  AdapterRelease,
  CoreRelease,
  DesktopRelease,
  Release,
  ReleaseHistory,
  TuiRelease,
} from './types.ts'

const ADAPTER_KINDS: AdapterKind[] = ['opencode', 'claude', 'pi', 'antigravity', 'codex']

/** Raw release lists for every channel, as returned by GitHub discovery. */
export type ReleaseHistorySources = {
  core?: readonly Release[]
  desktop?: readonly Release[]
  tui?: readonly Release[]
  adapters?: Partial<Record<AdapterKind, readonly Release[]>>
  legacyAdapters?: readonly Release[]
}

/**
 * Assemble the typed, newest-first history the builder consumes. Per-kind
 * adapter releases win over legacy bundles for the same version, and legacy
 * versions are merged into every kind.
 */
export function assembleReleaseHistory(sources: ReleaseHistorySources = {}): ReleaseHistory {
  const core: CoreRelease[] = orderNewestFirst(
    (sources.core ?? []).filter((release) => isCommandTag(release.tag)).map(coreReleaseFrom)
  )
  const desktop: DesktopRelease[] = orderNewestFirst(
    (sources.desktop ?? [])
      .filter((release) => release.tag.startsWith(DESKTOP_TAG_PREFIX))
      .map(desktopReleaseFrom)
  )
  const tui: TuiRelease[] = orderNewestFirst(
    (sources.tui ?? [])
      .filter((release) => release.tag.startsWith(TUI_TAG_PREFIX))
      .map(tuiReleaseFrom)
  )

  const legacyReleases = (sources.legacyAdapters ?? [])
    .filter(
      (release) =>
        release.tag.startsWith(ADAPTER_TAG_PREFIX) && versionFromTag(release.tag) !== undefined
    )
    .flatMap((release) => adapterReleasesFromLegacy(release, ADAPTER_KINDS))

  const adapters: Partial<Record<AdapterKind, AdapterRelease[]>> = {}
  for (const kind of ADAPTER_KINDS) {
    const perKind = (sources.adapters?.[kind] ?? [])
      .filter((release) => versionFromAdapterTag(kind, release.tag) !== undefined)
      .map((release) => adapterReleaseFromKind(release, kind))
    const legacy = legacyReleases.filter((release) => release.adapters[kind])
    adapters[kind] = orderNewestFirst([...perKind, ...legacy])
  }

  return { core, desktop, tui, adapters }
}

/**
 * Deduplicate by version, keeping the first occurrence, then sort newest-first.
 * Callers put preferred sources before fallback sources.
 */
function orderNewestFirst<T extends { version: string }>(releases: readonly T[]): T[] {
  const byVersion = new Map<string, T>()
  for (const release of releases) {
    if (!byVersion.has(release.version)) byVersion.set(release.version, release)
  }
  return sortVersionsDescending(byVersion.keys()).map((version) => byVersion.get(version)!)
}

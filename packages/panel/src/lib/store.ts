import type {
  PanelHarness,
  PanelRegistryPackage,
  PanelRegistrySection,
  PanelSnapshot,
} from '@clara/shared-types'
import { isAdapterUpdateAvailable } from '@clara/shared-types'

export type StoreSectionFilter = 'all' | PanelRegistrySection

export const STORE_FILTERS: ReadonlyArray<{ value: StoreSectionFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'core', label: 'Core' },
  { value: 'interfaces', label: 'Interfaces' },
  { value: 'adapters', label: 'Adapters' },
  { value: 'themes', label: 'Themes' },
  { value: 'plugins', label: 'Plugins' },
]

/** Every section the Store counts, including ones with no update support. */
const STORE_SECTIONS: PanelRegistrySection[] = [
  'core',
  'interfaces',
  'adapters',
  'plugins',
  'themes',
]

export type PackageUpdate = {
  current?: string
  available: boolean
}

/** Filter by section and search name, description, and product id. */
export function filterStorePackages(
  packages: PanelRegistryPackage[],
  filter: StoreSectionFilter,
  search: string
): PanelRegistryPackage[] {
  const text = search.trim().toLowerCase()
  return packages.filter((pkg) => {
    if (filter !== 'all' && pkg.section !== filter) return false
    if (!text) return true
    return [pkg.name, pkg.description, pkg.product]
      .filter((value): value is string => typeof value === 'string')
      .join(' ')
      .toLowerCase()
      .includes(text)
  })
}

/** The version the hub or a paired adapter currently runs for one package. */
export function packageCurrentVersion(
  pkg: PanelRegistryPackage,
  snapshot: PanelSnapshot
): string | undefined {
  if (pkg.section === 'core') return snapshot.agent.version
  if (pkg.section === 'adapters') {
    return newestAdapterHarness(pkg, snapshot)?.adapterVersion
  }
  return undefined
}

/** Whether a package is behind its latest published version. */
export function packageUpdate(pkg: PanelRegistryPackage, snapshot: PanelSnapshot): PackageUpdate {
  const current = packageCurrentVersion(pkg, snapshot)
  if (pkg.section === 'adapters') {
    const harness = newestAdapterHarness(pkg, snapshot)
    return {
      ...(current ? { current } : {}),
      available: isAdapterUpdateAvailable({
        current,
        latest: pkg.latestVersion,
        currentAt: harness?.adapterInstalledAt,
        latestAt: pkg.publishedAt,
      }),
    }
  }
  if (pkg.section === 'core') {
    return {
      ...(current ? { current } : {}),
      available: isAdapterUpdateAvailable({ current, latest: pkg.latestVersion }),
    }
  }
  return { ...(current ? { current } : {}), available: false }
}

/** Count the packages with an available update in each section. */
export function storeSectionUpdates(
  packages: PanelRegistryPackage[],
  snapshot: PanelSnapshot
): Record<PanelRegistrySection, number> {
  const counts = Object.fromEntries(STORE_SECTIONS.map((section) => [section, 0])) as Record<
    PanelRegistrySection,
    number
  >
  for (const pkg of packages) {
    if (packageUpdate(pkg, snapshot).available) counts[pkg.section] += 1
  }
  return counts
}

/**
 * The newest non-forgotten adapter for a package, ignoring connections that
 * never reported a version. Timestamps order the candidates so a re-paired
 * adapter wins over an older stale record.
 */
function newestAdapterHarness(
  pkg: PanelRegistryPackage,
  snapshot: PanelSnapshot
): PanelHarness | undefined {
  return snapshot.harnesses
    .filter(
      (harness) =>
        harness.kind === pkg.product && !harness.forgottenAt && Boolean(harness.adapterVersion)
    )
    .sort((left, right) => harnessTimestamp(right) - harnessTimestamp(left))[0]
}

function harnessTimestamp(harness: PanelHarness): number {
  const value = Date.parse(harness.lastSeenAt ?? harness.updatedAt)
  return Number.isFinite(value) ? value : 0
}

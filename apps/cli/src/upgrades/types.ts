import type { RegistryCandidate, RegistrySet } from '@clara/registry'
import type { UpdateCheck } from '@clara/release'
import type { InterfaceKind } from '../release/interfaces.ts'

type UpgradeKind = 'core' | 'interface' | 'adapter'

export type UpgradeCheck = {
  kind: UpgradeKind
  name: string
  installed: string
  latest?: string
  available: boolean
  /** The active registry candidate is older than the installed version. */
  downgrade?: boolean
  source?: string
  sourceUrl?: string
  error?: string
  /** Extra context such as why a container adapter is not auto-upgraded. */
  note?: string
}

export type UpgradeEntry = UpgradeCheck & {
  candidate?: RegistryCandidate
  coreCheck?: UpdateCheck
  interfaceKind?: InterfaceKind
  adapterTarget?: string
}

export type UpgradePlan = {
  entries: UpgradeEntry[]
  set: RegistrySet
}

export type UpgradeReport = UpgradeCheck & {
  status: 'upgraded' | 'downgraded' | 'up-to-date' | 'failed' | 'skipped'
  from?: string
  to?: string
  /** Warnings an adapter reported while it was upgraded. */
  warnings?: string[]
  /** Why an upgraded adapter did not start. */
  startError?: string
}

export type UpgradeCheckReport = {
  schemaVersion: 1
  allUpToDate: boolean
  upgrades: UpgradeCheck[]
  components: UpgradeCheck[]
}

export function publicCheck(entry: UpgradeCheck): UpgradeCheck {
  return {
    kind: entry.kind,
    name: entry.name,
    installed: entry.installed,
    available: entry.available,
    ...(entry.downgrade ? { downgrade: true } : {}),
    ...(entry.latest !== undefined ? { latest: entry.latest } : {}),
    ...(entry.source !== undefined ? { source: entry.source } : {}),
    ...(entry.sourceUrl !== undefined ? { sourceUrl: entry.sourceUrl } : {}),
    ...(entry.error !== undefined ? { error: entry.error } : {}),
    ...(entry.note !== undefined ? { note: entry.note } : {}),
  }
}

export function checkReport(entries: readonly UpgradeCheck[]): UpgradeCheckReport {
  const components = entries.map(publicCheck)
  const upgrades = components.filter((entry) => entry.available)
  return {
    schemaVersion: 1,
    allUpToDate: components.every((entry) => !entry.available && !entry.downgrade && !entry.error),
    upgrades,
    components,
  }
}

export function componentLabel(entry: Pick<UpgradeCheck, 'kind' | 'name'>): string {
  if (entry.kind === 'core') return 'clara'
  if (entry.kind === 'interface') return entry.name
  return `adapter ${entry.name}`
}

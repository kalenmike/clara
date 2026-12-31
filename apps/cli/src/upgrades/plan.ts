import { compareVersions, latestCandidate, type RegistrySet } from '@clara/registry'
import { checkForUpdate, readInstallInfo } from '@clara/release'
import { ADAPTER_KINDS, type AdapterKind } from '../adapters/registry.ts'
import { checkAdapterUpgrade } from '../adapters/install.ts'
import { readAdapterRecords } from '../adapters/state.ts'
import { resolvePaths, type ClaraPaths } from '../paths.ts'
import { createRegistrySet } from '../registry/set.ts'
import { desktopStatus } from '../release/desktop.ts'
import { resolveInterfaceCandidate, type InterfaceKind } from '../release/interfaces.ts'
import { tuiStatus } from '../release/tui.ts'
import { version } from '../version.ts'
import { assertRegistrySelection, coreSourceForCandidate, errorText } from './registry.ts'
import type { UpgradeEntry, UpgradePlan } from './types.ts'

export type UpgradePlanOptions = {
  paths?: ClaraPaths
  registryId?: string
  set?: RegistrySet
}

/** Inspect the installed core without downloading it. */
async function checkCoreUpgrade(options: {
  paths: ClaraPaths
  set: RegistrySet
  registryId?: string
}): Promise<UpgradeEntry> {
  const installed = readInstallInfo(options.paths)?.version ?? version()
  try {
    const resolution = await options.set.resolve({
      ...(options.registryId ? { registry: options.registryId } : {}),
      section: 'core',
      product: 'clara',
    })
    const candidate = latestCandidate(resolution.candidates)
    if (!candidate) {
      throw new Error(
        `The registry${options.registryId ? ` source "${options.registryId}"` : ''} does not publish ` +
          'core/clara. Run `clara registry list` to inspect sources.'
      )
    }
    const source = coreSourceForCandidate(candidate.source)
    const check = await checkForUpdate({
      paths: options.paths,
      fallbackVersion: version(),
      baseUrl: source.url,
      ...(source.publicKey ? { publicKey: source.publicKey } : {}),
    })
    const comparison = compareVersions(candidate.version, check.current)
    return {
      kind: 'core',
      name: 'clara',
      installed: check.current,
      latest: candidate.version,
      available: comparison > 0,
      ...(comparison < 0 ? { downgrade: true } : {}),
      source: candidate.source,
      sourceUrl: source.url,
      coreCheck: check,
    }
  } catch (cause) {
    return {
      kind: 'core',
      name: 'clara',
      installed,
      available: false,
      error: errorText(cause),
    }
  }
}

export function interfaceInstalledVersion(
  kind: InterfaceKind,
  paths: ClaraPaths
): string | undefined {
  return kind === 'desktop'
    ? desktopStatus(paths.configDir).version
    : tuiStatus(paths.configDir).version
}

/** Compare one installed interface with the newest candidate in the registry. */
export async function checkInterfaceUpgrade(
  kind: InterfaceKind,
  options: {
    paths: ClaraPaths
    set: RegistrySet
    registryId?: string
    baseUrl?: string
  }
): Promise<UpgradeEntry> {
  const installed = interfaceInstalledVersion(kind, options.paths) ?? '0.0.0'
  try {
    const resolution = await resolveInterfaceCandidate(kind, {
      set: options.set,
      latest: true,
      ...(options.registryId ? { registryId: options.registryId } : {}),
      ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
    })
    const candidate = resolution.candidate
    const comparison = compareVersions(candidate.version, installed)
    return {
      kind: 'interface',
      name: kind,
      installed,
      latest: candidate.version,
      available: comparison > 0,
      ...(comparison < 0 ? { downgrade: true } : {}),
      source: candidate.source,
      sourceUrl: candidate.sourceUrl,
      candidate,
      interfaceKind: kind,
    }
  } catch (cause) {
    return {
      kind: 'interface',
      name: kind,
      installed,
      available: false,
      error: errorText(cause),
      interfaceKind: kind,
    }
  }
}

/** Build the read-only check plan shared by `update` and `upgrade`. */
export async function collectUpgradePlan(options: UpgradePlanOptions = {}): Promise<UpgradePlan> {
  const paths = options.paths ?? resolvePaths()
  assertRegistrySelection(options.registryId)
  if (options.registryId) coreSourceForCandidate(options.registryId)
  const set = options.set ?? createRegistrySet()
  const entries: UpgradeEntry[] = []

  entries.push(
    await checkCoreUpgrade({
      paths,
      set,
      ...(options.registryId ? { registryId: options.registryId } : {}),
    })
  )

  for (const kind of ['desktop', 'tui'] as const) {
    if (interfaceInstalledVersion(kind, paths) === undefined) continue
    entries.push(
      await checkInterfaceUpgrade(kind, {
        paths,
        set,
        ...(options.registryId ? { registryId: options.registryId } : {}),
      })
    )
  }

  const state = readAdapterRecords(paths)
  for (const kind of ADAPTER_KINDS) {
    const record = state.adapters[kind]
    if (!record) continue
    try {
      const check = await checkAdapterUpgrade(
        kind,
        { registry: set, paths },
        { ...(options.registryId ? { registryId: options.registryId } : {}) }
      )
      entries.push({
        kind: 'adapter',
        name: kind,
        installed: check.installed,
        available: check.available,
        ...(check.downgrade ? { downgrade: true } : {}),
        ...(check.latest !== undefined ? { latest: check.latest } : {}),
        ...(check.source !== undefined ? { source: check.source } : {}),
        ...(check.sourceUrl !== undefined ? { sourceUrl: check.sourceUrl } : {}),
        ...(check.note !== undefined ? { note: check.note } : {}),
        ...(check.error !== undefined ? { error: check.error } : {}),
        ...(check.candidate ? { candidate: check.candidate } : {}),
      })
    } catch (cause) {
      entries.push({
        kind: 'adapter',
        name: kind,
        installed: record.version,
        available: false,
        error: errorText(cause),
      })
    }
  }

  return { entries, set }
}

/** Check one adapter by kind, including when it is not installed. */
export async function collectAdapterEntry(
  kind: AdapterKind,
  options: UpgradePlanOptions = {}
): Promise<UpgradeEntry> {
  const paths = options.paths ?? resolvePaths()
  assertRegistrySelection(options.registryId)
  const set = options.set ?? createRegistrySet()
  const record = readAdapterRecords(paths).adapters[kind]
  if (!record) throw new Error(`The ${kind} adapter is not installed.`)
  try {
    const check = await checkAdapterUpgrade(
      kind,
      { registry: set, paths },
      { ...(options.registryId ? { registryId: options.registryId } : {}) }
    )
    return {
      kind: 'adapter',
      name: kind,
      installed: check.installed,
      available: check.available,
      ...(check.downgrade ? { downgrade: true } : {}),
      ...(check.latest !== undefined ? { latest: check.latest } : {}),
      ...(check.source !== undefined ? { source: check.source } : {}),
      ...(check.sourceUrl !== undefined ? { sourceUrl: check.sourceUrl } : {}),
      ...(check.note !== undefined ? { note: check.note } : {}),
      ...(check.error !== undefined ? { error: check.error } : {}),
      ...(check.candidate ? { candidate: check.candidate } : {}),
    }
  } catch (cause) {
    return {
      kind: 'adapter',
      name: kind,
      installed: record.version,
      available: false,
      error: errorText(cause),
    }
  }
}

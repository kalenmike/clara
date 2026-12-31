import type {
  AdapterInstallJob,
  AdapterInstallJobInput,
  AdapterInstallOffer,
  AdapterInstallOfferInput,
  PanelHarness,
  PanelInstallInfo,
  PanelInstallManifest,
  PanelInstallRegistryCandidate,
  PanelInstallRegistryEntry,
  PanelInstallTargets,
} from '@clara/shared-types'
import { compareVersions, isAdapterUpdateAvailable } from '@clara/shared-types'
import { getPanelHubClient } from './hub-api.ts'

/**
 * Reads the registry status. Pass `refresh` for a user-initiated check so the
 * hub re-reads the manifests instead of answering from its cache.
 */
export async function fetchInstallInfo(
  options: { refresh?: boolean } = {}
): Promise<PanelInstallInfo> {
  // The hub contract widens the registry provider to a string; the hub only
  // ever publishes the `clara` provider that the panel's legacy type names.
  return (await getPanelHubClient().install.info(
    options.refresh ? { refresh: true } : undefined
  )) as unknown as PanelInstallInfo
}

/** Issue a one-time adapter pairing plus the command and desktop deep link. */
export async function createAdapterOffer(
  input: AdapterInstallOfferInput
): Promise<AdapterInstallOffer> {
  return getPanelHubClient().harness.pairing.create(input)
}

/** Discover the SSH hosts and Docker containers the hub machine can install into. */
export async function fetchInstallTargets(): Promise<PanelInstallTargets> {
  return getPanelHubClient().install.targets()
}

/**
 * The harness kinds installed on the hub machine. An older hub cannot tell, and
 * the picker works without it, so a failure means nothing was detected.
 */
export async function fetchDetectedHarnesses(): Promise<string[]> {
  try {
    const { harnesses } = await getPanelHubClient().install.harnesses()
    return harnesses.filter((harness) => harness.installed).map((harness) => harness.kind)
  } catch {
    return []
  }
}

/** Start an adapter install job on the hub machine. */
export async function startInstallJob(input: AdapterInstallJobInput): Promise<AdapterInstallJob> {
  return getPanelHubClient().install.startJob(input)
}

/** Read one adapter install job and its log. */
export async function fetchInstallJob(id: string): Promise<AdapterInstallJob> {
  return getPanelHubClient().install.job({ id })
}

/** Request cancellation of a running adapter install job. */
export async function cancelInstallJob(id: string): Promise<void> {
  await getPanelHubClient().install.cancelJob({ id })
}

/** The most recent time the hub read the registry, for the checked status line. */
export function registryCheckedAt(info: PanelInstallInfo | undefined): string | undefined {
  if (info?.registry.checkedAt) return info.registry.checkedAt

  let latest: number | undefined
  let value: string | undefined
  for (const entry of info?.registry.entries ?? []) {
    const time = new Date(entry.checkedAt).getTime()
    if (Number.isNaN(time)) continue
    if (latest === undefined || time > latest) {
      latest = time
      value = entry.checkedAt
    }
  }
  return value
}

function installEntry(
  info: PanelInstallInfo | undefined,
  kind: string
): PanelInstallRegistryEntry | undefined {
  return info?.registry.entries.find((item) => item.kind === kind)
}

/** Every source that published a usable adapter release for this harness. */
export function installCandidates(
  info: PanelInstallInfo | undefined,
  kind: string
): PanelInstallRegistryCandidate[] {
  return [...(installEntry(info, kind)?.candidates ?? [])].sort(
    (left, right) =>
      left.registryId.localeCompare(right.registryId) || right.version.localeCompare(left.version)
  )
}

/** The candidate the hub selected, or the one the panel asked for. */
export function installCandidate(
  info: PanelInstallInfo | undefined,
  kind: string,
  registryId?: string
): PanelInstallRegistryCandidate | undefined {
  const entry = installEntry(info, kind)
  if (!entry) return undefined
  if (registryId) return entry.candidates.find((item) => item.registryId === registryId)
  return entry.candidates.find((item) => item.selected)
}

export function installManifest(
  info: PanelInstallInfo | undefined,
  kind: string,
  registryId?: string
): PanelInstallManifest | undefined {
  const candidate = installCandidate(info, kind, registryId)
  if (candidate) return candidate.manifest
  if (registryId) return undefined
  const entry = installEntry(info, kind)
  return entry?.ok ? entry.manifest : undefined
}

export function registryError(
  info: PanelInstallInfo | undefined,
  kind: string
): string | undefined {
  return installEntry(info, kind)?.error
}

export function registryCommand(
  info: PanelInstallInfo | undefined,
  kind: string,
  code: string,
  registryId?: string
): string | undefined {
  const manifest = installManifest(info, kind, registryId)
  if (!manifest) return undefined
  return `curl -fsSL ${manifest.install} | ${registryEnv(info, kind, registryId)}sh -s -- --pair ${code}`
}

/**
 * A no-CLI recovery command for an adapter that is already paired. It reuses
 * the saved pairing, so no new code is needed, and records the registry for
 * the next self-update.
 */
export function adapterRepairCommand(
  info: PanelInstallInfo | undefined,
  kind: string,
  registryId?: string
): string | undefined {
  const manifest = installManifest(info, kind, registryId)
  if (!manifest) return undefined
  return `curl -fsSL ${manifest.install} | ${registryEnv(info, kind, registryId)}sh -s -- --reuse-pairing`
}

/** The newest candidate across every source, regardless of source priority. */
function newestInstallCandidate(
  entry: PanelInstallRegistryEntry | undefined
): PanelInstallRegistryCandidate | undefined {
  return [...(entry?.candidates ?? [])].sort((left, right) =>
    compareVersions(right.version, left.version)
  )[0]
}

/** The newest published manifest across every source for update checks. */
function newestInstallManifest(
  info: PanelInstallInfo | undefined,
  kind: string
): PanelInstallManifest | undefined {
  const entry = installEntry(info, kind)
  if (!entry) return undefined
  const candidate = newestInstallCandidate(entry)
  if (candidate) return candidate.manifest
  return entry.ok ? entry.manifest : undefined
}

/** The newer published version for a connected adapter, when one exists. */
export function latestAdapterVersion(
  info: PanelInstallInfo | undefined,
  kind: string,
  registryId?: string
): string | undefined {
  return installManifest(info, kind, registryId)?.version
}

/**
 * Whether a connected adapter is behind the newest published release across
 * active sources. Development builds use the release timestamp, not the commit
 * hash.
 */
export function adapterUpdate(
  info: PanelInstallInfo | undefined,
  connection: Pick<PanelHarness, 'kind' | 'adapterVersion' | 'adapterInstalledAt'>,
  registryId?: string
): { latest: string | undefined; available: boolean } {
  const manifest = registryId
    ? installManifest(info, connection.kind, registryId)
    : newestInstallManifest(info, connection.kind)
  const latest = manifest?.version
  return {
    latest,
    available: isAdapterUpdateAvailable({
      current: connection.adapterVersion,
      latest,
      currentAt: connection.adapterInstalledAt,
      latestAt: manifest?.publishedAt,
    }),
  }
}

/** Where the chosen adapter release resolves from, for the install request. */
export function installSource(
  info: PanelInstallInfo | undefined,
  kind: string,
  registryId?: string
): { registryId?: string; provider?: string; sourceUrl?: string } {
  const entry = installEntry(info, kind)
  const candidate = installCandidate(info, kind, registryId)
  if (candidate) {
    return {
      registryId: candidate.registryId,
      provider: candidate.provider,
      sourceUrl: candidate.sourceUrl,
    }
  }
  if (!entry || registryId) return {}
  return {
    ...(entry.registryId ? { registryId: entry.registryId } : {}),
    ...(entry.provider ? { provider: entry.provider } : {}),
    ...(entry.sourceUrl ? { sourceUrl: entry.sourceUrl } : {}),
  }
}

function registryEnv(
  info: PanelInstallInfo | undefined,
  kind: string,
  registryId?: string
): string {
  const sourceUrl = installSource(info, kind, registryId).sourceUrl
  return sourceUrl ? `CLARA_ADAPTER_REGISTRY_URL=${shellQuote(sourceUrl)} ` : ''
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}

export function repoCommand(kind: string, code: string): string {
  return `clara adapters install ${kind} --pair ${code}`
}

export function supportedPlatforms(manifest: PanelInstallManifest | undefined): string[] {
  return manifest ? Object.keys(manifest.artifacts).sort() : []
}

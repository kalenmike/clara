import {
  latestCandidate,
  selectTargetArtifact,
  resolveDownloadUrl,
  type RegistryCandidate,
  type RegistrySet,
} from '@clara/registry'
import { defaultBinDir } from '@clara/release'
import { resolvePaths } from '../paths.ts'
import { createRegistrySet } from '../registry/set.ts'
import { overrideSource } from '../commands/registry-override.ts'
import {
  DesktopUnavailableError,
  desktopPlatformKey,
  installDesktop,
  type DesktopInstallInfo,
} from './desktop.ts'
import { installTui, tuiPlatformKey, TuiUnavailableError, type TuiInstallInfo } from './tui.ts'

export type InterfaceKind = 'desktop' | 'tui'

export type InterfaceCandidateOptions = {
  registryId?: string
  baseUrl?: string
  version?: string
  set?: RegistrySet
  /** Choose the newest candidate across active sources instead of the priority winner. */
  latest?: boolean
}

export type InterfaceResolution = {
  kind: InterfaceKind
  candidate: RegistryCandidate
  set: RegistrySet
  platform: string
}

function interfaceLabel(kind: InterfaceKind): string {
  return kind === 'desktop' ? 'Clara Desktop' : 'Clara Terminal'
}

function interfacePlatform(kind: InterfaceKind): string | undefined {
  return kind === 'desktop' ? desktopPlatformKey() : tuiPlatformKey()
}

function interfaceError(kind: InterfaceKind, message: string): Error {
  return kind === 'desktop'
    ? new DesktopUnavailableError(message)
    : new TuiUnavailableError(message)
}

/** Resolve the newest desktop or terminal candidate for this host. */
export async function resolveInterfaceCandidate(
  kind: InterfaceKind,
  options: InterfaceCandidateOptions = {}
): Promise<InterfaceResolution> {
  if (options.baseUrl && options.registryId) {
    throw new Error('--base-url and --registry cannot be combined.')
  }
  const platform = interfacePlatform(kind)
  if (!platform) throw interfaceError(kind, `This machine has no ${kind} build.`)
  const set =
    options.set ??
    (options.baseUrl
      ? createRegistrySet({ sources: [overrideSource(options.baseUrl)] })
      : createRegistrySet())
  const resolution = await set.resolve(
    {
      ...(options.registryId ? { registry: options.registryId } : {}),
      provider: 'clara',
      section: 'interfaces',
      product: kind,
    },
    {
      target: platform,
      ...(options.version ? { version: options.version } : {}),
    }
  )
  const candidate = options.latest ? latestCandidate(resolution.candidates) : resolution.candidate
  if (!candidate) {
    throw interfaceError(
      kind,
      `The registry has no ${interfaceLabel(kind)} build for ${platform}` +
        `${options.version ? ` at ${options.version}` : ''}.`
    )
  }
  if (!candidate.artifact) {
    throw interfaceError(
      kind,
      `${interfaceLabel(kind)} ${candidate.version} has no build for ${platform}.`
    )
  }
  return { kind, candidate, set, platform }
}

/** Install a desktop candidate that `clara registry install` already resolved. */
export async function installDesktopCandidate(
  candidate: RegistryCandidate,
  options: {
    binDir: string
    onProgress?: (received: number, total: number) => void
    log?: (line: string) => void
  }
): Promise<DesktopInstallInfo> {
  const platform = desktopPlatformKey()
  if (!platform) throw new DesktopUnavailableError('This machine has no desktop build.')
  const artifact = selectTargetArtifact(candidate.artifacts, platform)
  if (!artifact) {
    throw new DesktopUnavailableError(`The release has no Clara Desktop build for ${platform}.`)
  }
  const absolute = {
    ...artifact,
    url: resolveDownloadUrl(artifact.url, candidate.manifestUrl, 'desktop artifact URL'),
  }
  const paths = resolvePaths()
  return installDesktop({
    version: candidate.version,
    artifact: absolute,
    cacheDir: paths.cacheDir,
    dataDir: paths.dataDir,
    configDir: paths.configDir,
    binDir: options.binDir,
    registryId: candidate.source,
    registryUrl: candidate.sourceUrl,
    onProgress: options.onProgress ?? (() => undefined),
    ...(options.log ? { log: options.log } : {}),
  })
}

/** Install a terminal candidate that `clara registry install` already resolved. */
export async function installTuiCandidate(
  candidate: RegistryCandidate,
  options: {
    binDir: string
    onProgress?: (received: number, total: number) => void
    log?: (line: string) => void
  }
): Promise<TuiInstallInfo> {
  const platform = tuiPlatformKey()
  if (!platform) throw new TuiUnavailableError('This machine has no terminal build.')
  const artifact = selectTargetArtifact(candidate.artifacts, platform)
  if (!artifact) {
    throw new TuiUnavailableError(`The release has no Clara terminal client build for ${platform}.`)
  }
  const absolute = {
    ...artifact,
    url: resolveDownloadUrl(artifact.url, candidate.manifestUrl, 'terminal artifact URL'),
  }
  const paths = resolvePaths()
  return installTui({
    version: candidate.version,
    artifact: absolute,
    cacheDir: paths.cacheDir,
    dataDir: paths.dataDir,
    configDir: paths.configDir,
    binDir: options.binDir,
    registryId: candidate.source,
    registryUrl: candidate.sourceUrl,
    onProgress: options.onProgress ?? (() => undefined),
    ...(options.log ? { log: options.log } : {}),
  })
}

export async function installInterfaceCandidate(
  kind: InterfaceKind,
  candidate: RegistryCandidate,
  options: {
    binDir?: string
    onProgress?: (received: number, total: number) => void
    log?: (line: string) => void
  } = {}
): Promise<DesktopInstallInfo | TuiInstallInfo> {
  const binDir = options.binDir ?? defaultBinDir()
  return kind === 'desktop'
    ? installDesktopCandidate(candidate, { binDir, ...options })
    : installTuiCandidate(candidate, { binDir, ...options })
}

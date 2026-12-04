import {
  normalizeRegistryBaseUrl,
  resolveDownloadUrl,
  selectTargetArtifact,
  type RegistryCandidate,
  type RegistrySet,
} from '@clara/registry'
import { resolvePaths } from '../paths.ts'
import {
  DesktopUnavailableError,
  desktopPlatformKey,
  desktopStatus,
  installDesktop,
  readDesktopInstallInfo,
  uninstallDesktop,
  type DesktopInstallInfo,
} from '../release/desktop.ts'
import { defaultBinDir } from '@clara/release'
import { bakedReleasePublicKey, readCliRegistryConfig } from '../registry/config.ts'
import { createRegistrySet } from '../registry/set.ts'
import { dim } from '../ui/color.ts'
import { failure, success, warn } from '../ui/index.ts'
import { startSpinner } from '../ui/spinner.ts'
import { parseFlags } from './flags.ts'

/** Install a desktop candidate that `clara install` already resolved. */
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
    onProgress: options.onProgress ?? (() => undefined),
    ...(options.log ? { log: options.log } : {}),
  })
}

export async function runDesktopCommand(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const action = parsed.positionals[0] ?? 'status'
  const paths = resolvePaths()

  if (action === 'install') {
    const binDir = parsed.options.get('bin-dir') ?? defaultBinDir()
    const optional = parsed.flags.has('optional')
    const spinner = startSpinner('Reading the Clara registry')
    try {
      const resolution = await resolveDesktopCandidate(parsed)
      spinner.update(`Downloading Clara Desktop ${resolution.candidate.version}`)
      const result = await installDesktopCandidate(resolution.candidate, {
        binDir,
        onProgress: (received, total) => {
          if (total > 0) {
            const percent = Math.round((received / total) * 100)
            spinner.update(
              `Downloading Clara Desktop ${resolution.candidate.version} (${percent}%)`
            )
          }
        },
        log: (line) => spinner.update(line),
      })
      spinner.succeed(`Installed Clara Desktop ${result.version}.`)
      console.log(dim(`  ${result.path}`))
      return 0
    } catch (cause) {
      if (cause instanceof DesktopUnavailableError) {
        spinner.stop()
        if (optional) {
          console.log(dim(cause.message))
          return 0
        }
        console.error(failure(cause.message))
        return 1
      }
      spinner.fail(cause instanceof Error ? cause.message : String(cause))
      return 1
    }
  }

  if (action === 'status') {
    const status = desktopStatus(paths.configDir)
    if (parsed.flags.has('json')) {
      console.log(JSON.stringify(status, null, 2))
      return 0
    }
    if (!status.installed) {
      console.log(dim('Clara Desktop is not installed.'))
      return 0
    }
    console.log(`Clara Desktop ${status.version} (${status.platform})`)
    console.log(dim(`  ${status.path}`))
    return 0
  }

  if (action === 'uninstall') {
    const info = readDesktopInstallInfo(paths.configDir)
    if (!info) {
      console.log(dim('Clara Desktop is not installed.'))
      return 0
    }
    const removed = uninstallDesktop({
      configDir: paths.configDir,
      dataDir: paths.dataDir,
      binDir: defaultBinDir(),
      purge: parsed.flags.has('purge'),
    })
    console.log(
      removed ? success(`Removed Clara Desktop ${info.version}.`) : warn('Nothing was removed.')
    )
    return 0
  }

  console.error(failure(`unknown desktop action: ${action}`))
  console.log(dim('Use install, status, or uninstall.'))
  return 2
}

export async function resolveDesktopCandidate(parsed: ReturnType<typeof parseFlags>): Promise<{
  candidate: RegistryCandidate
  set: RegistrySet
}> {
  const baseUrl = parsed.options.get('base-url')
  const registryId = parsed.options.get('registry')
  if (baseUrl && registryId) throw new Error('--base-url and --registry cannot be combined.')
  const platform = desktopPlatformKey()
  if (!platform) throw new DesktopUnavailableError('This machine has no desktop build.')
  const set = baseUrl
    ? createRegistrySet({ sources: [overrideSource(baseUrl)] })
    : createRegistrySet()
  const resolution = await set.resolve(
    {
      ...(registryId ? { registry: registryId } : {}),
      provider: 'clara',
      section: 'interfaces',
      product: 'desktop',
    },
    {
      target: platform,
      ...(parsed.options.has('version') ? { version: parsed.options.get('version')! } : {}),
    }
  )
  const candidate = resolution.candidate
  if (!candidate) {
    throw new DesktopUnavailableError(
      `The registry has no Clara Desktop build for ${platform}` +
        `${parsed.options.get('version') ? ` at ${parsed.options.get('version')}` : ''}.`
    )
  }
  return { candidate, set }
}

/** Treat a one-off base URL as official when it names the configured source. */
function overrideSource(baseUrl: string) {
  const url = normalizeRegistryBaseUrl(baseUrl, '--base-url')
  const official = readCliRegistryConfig().registries.official
  const isOfficial = official?.url === url
  const publicKey = isOfficial ? (official.publicKey ?? bakedReleasePublicKey()) : undefined
  return {
    id: isOfficial ? 'official' : 'override',
    url,
    priority: isOfficial ? (official?.priority ?? 100) : 1_000,
    trusted: true,
    enabled: true,
    ...(publicKey ? { publicKey } : {}),
  }
}

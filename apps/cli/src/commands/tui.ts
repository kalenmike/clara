import { spawnSync } from 'node:child_process'
import {
  resolveDownloadUrl,
  selectTargetArtifact,
  type RegistryCandidate,
  type RegistrySet,
} from '@clara/registry'
import { defaultBinDir } from '@clara/release'
import { resolvePaths } from '../paths.ts'
import { createRegistrySet } from '../registry/set.ts'
import {
  installTui,
  readTuiInstallInfo,
  tuiPlatformKey,
  tuiStatus,
  TuiUnavailableError,
  uninstallTui,
  type TuiInstallInfo,
} from '../release/tui.ts'
import { dim } from '../ui/color.ts'
import { failure, success, warn } from '../ui/index.ts'
import { startSpinner } from '../ui/spinner.ts'
import { parseFlags, type Flags } from './flags.ts'
import { overrideSource } from './registry-override.ts'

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
    onProgress: options.onProgress ?? (() => undefined),
    ...(options.log ? { log: options.log } : {}),
  })
}

export async function runTuiCommand(args: readonly string[]): Promise<number> {
  const action = managementAction(args)
  if (!action) return launchTui(args)

  const parsed = parseFlags(args)
  const paths = resolvePaths()
  if (action === 'install') return install(parsed)
  if (action === 'status') return status(parsed, paths)
  return uninstall(parsed, paths)
}

const MANAGEMENT_ACTIONS = new Set(['install', 'status', 'uninstall'])
const MANAGEMENT_OPTIONS = new Set(['base-url', 'bin-dir', 'registry', 'target', 'version'])

/** Find a management action without parsing launch arguments meant for the TUI. */
function managementAction(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!
    if (arg === '--') return undefined
    if (!arg.startsWith('--')) {
      return MANAGEMENT_ACTIONS.has(arg) ? arg : undefined
    }
    const [name, inline] = arg.slice(2).split('=', 2)
    if (inline === undefined && name && MANAGEMENT_OPTIONS.has(name)) index += 1
  }
  return undefined
}

async function install(parsed: Flags): Promise<number> {
  const binDir = parsed.options.get('bin-dir') ?? defaultBinDir()
  const optional = parsed.flags.has('optional')
  const spinner = startSpinner('Reading the Clara registry')
  try {
    const resolution = await resolveTuiCandidate(parsed)
    spinner.update(`Downloading Clara Terminal ${resolution.candidate.version}`)
    const result = await installTuiCandidate(resolution.candidate, {
      binDir,
      onProgress: (received, total) => {
        if (total > 0) {
          const percent = Math.round((received / total) * 100)
          spinner.update(`Downloading Clara Terminal ${resolution.candidate.version} (${percent}%)`)
        }
      },
      log: (line) => spinner.update(line),
    })
    if (parsed.flags.has('json')) {
      spinner.stop()
      console.log(JSON.stringify(result, null, 2))
    } else {
      spinner.succeed(`Installed Clara Terminal ${result.version}.`)
      console.log(dim(`  ${result.path}`))
    }
    return 0
  } catch (cause) {
    if (cause instanceof TuiUnavailableError) {
      spinner.stop()
      if (optional) {
        console.log(dim(cause.message))
        return 0
      }
      if (parsed.flags.has('json')) console.log(JSON.stringify({ error: cause.message }, null, 2))
      else console.error(failure(cause.message))
      return 1
    }
    spinner.fail(cause instanceof Error ? cause.message : String(cause))
    return 1
  }
}

function status(parsed: Flags, paths: ReturnType<typeof resolvePaths>): number {
  const value = tuiStatus(paths.configDir)
  if (parsed.flags.has('json')) {
    console.log(JSON.stringify(value, null, 2))
    return 0
  }
  if (!value.installed) {
    console.log(dim('Clara Terminal is not installed.'))
    return 0
  }
  console.log(`Clara Terminal ${value.version} (${value.platform})`)
  console.log(dim(`  ${value.link}`))
  return 0
}

function uninstall(parsed: Flags, paths: ReturnType<typeof resolvePaths>): number {
  const info = readTuiInstallInfo(paths.configDir)
  if (!info) {
    console.log(dim('Clara Terminal is not installed.'))
    return 0
  }
  const removed = uninstallTui({
    configDir: paths.configDir,
    dataDir: paths.dataDir,
    binDir: parsed.options.get('bin-dir') ?? defaultBinDir(),
    purge: parsed.flags.has('purge'),
  })
  console.log(
    removed ? success(`Removed Clara Terminal ${info.version}.`) : warn('Nothing was removed.')
  )
  return 0
}

function launchTui(args: readonly string[]): number {
  const paths = resolvePaths()
  const info = readTuiInstallInfo(paths.configDir)
  if (!info) {
    console.error(failure('Clara Terminal is not installed. Run `clara interfaces tui install`.'))
    return 1
  }
  const result = spawnSync(info.path, [...args], { stdio: 'inherit', env: process.env })
  if (result.error) {
    console.error(failure(`Could not start Clara Terminal: ${result.error.message}`))
    return 1
  }
  return result.status ?? 1
}

async function resolveTuiCandidate(parsed: Flags): Promise<{
  candidate: RegistryCandidate
  set: RegistrySet
}> {
  const baseUrl = parsed.options.get('base-url')
  const registryId = parsed.options.get('registry')
  if (baseUrl && registryId) throw new Error('--base-url and --registry cannot be combined.')
  const platform = tuiPlatformKey()
  if (!platform) throw new TuiUnavailableError('This machine has no terminal build.')
  const set = baseUrl
    ? createRegistrySet({ sources: [overrideSource(baseUrl)] })
    : createRegistrySet()
  const resolution = await set.resolve(
    {
      ...(registryId ? { registry: registryId } : {}),
      provider: 'clara',
      section: 'interfaces',
      product: 'tui',
    },
    {
      target: platform,
      ...(parsed.options.has('version') ? { version: parsed.options.get('version')! } : {}),
    }
  )
  const candidate = resolution.candidate
  if (!candidate) {
    throw new TuiUnavailableError(
      `The registry has no Clara terminal client build for ${platform}` +
        `${parsed.options.get('version') ? ` at ${parsed.options.get('version')}` : ''}.`
    )
  }
  return { candidate, set }
}

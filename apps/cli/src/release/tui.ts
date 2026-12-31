import {
  copyFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { readInstallKeepVersions } from '@clara/registry'
import {
  defaultBinDir,
  downloadVerified,
  linkBinary,
  platformKey,
  pruneVersionDirectories,
  removeBinaryLink,
  type PlatformInput,
  type Progress,
  type ReleaseArtifact,
} from '@clara/release'

const TUI_BINARY = 'clara-tui'

export type TuiInstallInfo = {
  schemaVersion: 1
  version: string
  platform: string
  installedAt: string
  path: string
  link: string
  /** Registry source that provided the artifact, when installed from one. */
  registryId?: string
  registryUrl?: string
}

export type TuiStatus = {
  installed: boolean
  version?: string
  platform?: string
  path?: string
  link?: string
}

export type TuiInstallOptions = {
  version: string
  artifact: ReleaseArtifact
  cacheDir: string
  dataDir: string
  configDir: string
  binDir?: string
  registryId?: string
  registryUrl?: string
  platform?: PlatformInput
  fetchImpl?: typeof fetch
  onProgress?: Progress
  log?: (line: string) => void
}

export class TuiUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TuiUnavailableError'
  }
}

export function tuiPlatformKey(input: PlatformInput = {}): string | undefined {
  return platformKey(input)
}

function tuiInstallInfoPath(configDir: string): string {
  return join(configDir, 'tui.json')
}

export function readTuiInstallInfo(configDir: string): TuiInstallInfo | undefined {
  try {
    const path = tuiInstallInfoPath(configDir)
    if (!existsSync(path)) return undefined
    const value = JSON.parse(readFileSync(path, 'utf8')) as TuiInstallInfo
    return value?.schemaVersion === 1 && typeof value.version === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

export function tuiStatus(configDir: string): TuiStatus {
  const info = readTuiInstallInfo(configDir)
  if (!info) return { installed: false }
  return {
    installed: true,
    version: info.version,
    platform: info.platform,
    path: info.path,
    link: info.link,
  }
}

/** Download and install the raw terminal binary named by the release manifest. */
export async function installTui(options: TuiInstallOptions): Promise<TuiInstallInfo> {
  const platform =
    (options.platform ? platformKey(options.platform) : tuiPlatformKey()) ?? undefined
  if (!platform) throw new TuiUnavailableError('This machine has no terminal build.')

  const executable = platform.startsWith('win32-') ? `${TUI_BINARY}.exe` : TUI_BINARY
  const download = join(
    options.cacheDir,
    'downloads',
    `${TUI_BINARY}-${options.version}-${platform}${platform.startsWith('win32-') ? '.exe' : ''}`
  )
  await downloadVerified({
    url: options.artifact.url,
    sha256: options.artifact.sha256,
    dest: download,
    total: options.artifact.size,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  })

  const directory = join(options.dataDir, 'tui', 'versions', options.version)
  const target = join(directory, executable)
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const temporary = `${target}.${process.pid}.tmp`
    copyFileSync(download, temporary)
    if (process.platform !== 'win32') chmodSync(temporary, 0o755)
    renameSync(temporary, target)
  } finally {
    rmSync(download, { force: true })
  }

  const link = linkBinary({
    source: target,
    name: TUI_BINARY,
    binDir: options.binDir ?? defaultBinDir(),
  })
  const info: TuiInstallInfo = {
    schemaVersion: 1,
    version: options.version,
    platform,
    installedAt: new Date().toISOString(),
    path: target,
    link: link.path,
    ...(options.registryId ? { registryId: options.registryId } : {}),
    ...(options.registryUrl ? { registryUrl: options.registryUrl } : {}),
  }
  writeTuiInstallInfo(options.configDir, info)
  pruneVersionDirectories(join(options.dataDir, 'tui', 'versions'), {
    limit: readInstallKeepVersions({ path: join(options.configDir, 'config.json') }),
    keep: [options.version],
  })
  options.log?.(`Installed the Clara terminal client for ${platform}.`)
  return info
}

export function uninstallTui(options: {
  configDir: string
  dataDir: string
  binDir?: string
  purge?: boolean
}): boolean {
  const info = readTuiInstallInfo(options.configDir)
  if (!info) return false

  removeBinaryLink({
    name: TUI_BINARY,
    source: info.path,
    binDir: options.binDir ?? defaultBinDir(),
  })
  if (options.purge) {
    rmSync(join(options.dataDir, 'tui'), { recursive: true, force: true })
  } else {
    rmSync(join(options.dataDir, 'tui', 'versions', info.version), {
      recursive: true,
      force: true,
    })
    for (const directory of [
      join(options.dataDir, 'tui', 'versions'),
      join(options.dataDir, 'tui'),
    ]) {
      try {
        rmdirSync(directory)
      } catch {
        // Another terminal version still uses the directory.
      }
    }
  }
  rmSync(tuiInstallInfoPath(options.configDir), { force: true })
  return true
}

function writeTuiInstallInfo(configDir: string, info: TuiInstallInfo): void {
  const path = tuiInstallInfoPath(configDir)
  mkdirSync(configDir, { recursive: true, mode: 0o700 })
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(info, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, path)
}

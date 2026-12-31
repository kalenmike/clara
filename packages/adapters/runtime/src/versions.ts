import { realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { isAdapterVersion } from '@clara/adapter-artifact'
import { readInstallKeepVersions } from '@clara/registry'
import { pruneVersionDirectories } from '@clara/release'
import { claraPaths } from './paths.ts'

/**
 * Prune old adapter version directories beside the active install. The shared
 * Clara install retention setting controls how many versions stay, and the
 * active version is always protected.
 */
export function pruneAdapterInstallVersions(
  directory: string,
  keepVersion: string,
  configDir: string = claraPaths(process.env).configDir
): string[] {
  if (!isAdapterVersion(keepVersion)) return []
  const limit = readInstallKeepVersions({ path: join(configDir, 'config.json') })
  return pruneVersionDirectories(directory, { limit, keep: [keepVersion] })
}

/**
 * Prune old versions for a direct install only when the running adapter lives
 * in a version directory directly under its adapter data directory. Source
 * checkouts and installs outside that layout must not have neighbors removed.
 */
export function pruneInstalledAdapterVersions(input: {
  root: string | undefined
  dataDir: string
  configDir?: string
}): string[] {
  if (!input.root) return []
  const version = basename(input.root)
  if (!isAdapterVersion(version)) return []
  const directory = dirname(input.root)
  if (!sameDirectory(directory, input.dataDir)) return []
  return pruneAdapterInstallVersions(directory, version, input.configDir)
}

function sameDirectory(left: string, right: string): boolean {
  if (resolve(left) === resolve(right)) return true
  try {
    return realpathSync(left) === realpathSync(right)
  } catch {
    return false
  }
}

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Version identity shared by the build scripts and the Lab entry.
//
// A release build passes its version explicitly. A checkout build identifies
// the commit it came from, e.g. `0.1.3-dev+abc1234`, so two local builds never
// look like the same artifact. The root manifest versions repository tooling
// only; each shipped surface reads the channel that ships it.

/** Release channels that own the version a shipped surface reports. */
export const VERSION_CHANNELS = Object.freeze({
  core: 'apps/cli/package.json',
  desktop: 'apps/desktop/package.json',
})

export function devVersion(packageVersion, commit) {
  return `${packageVersion}-dev+${commit || 'local'}`
}

export function buildVersion({ env = process.env, packageVersion, commit }) {
  const configured = env.CLARA_VERSION?.trim()
  return configured || devVersion(packageVersion, commit)
}

/**
 * Read the version of the release channel that ships a surface. The root
 * manifest only versions repository tooling, so it is never a surface version
 * source.
 */
export function channelVersion(root, channel) {
  const manifest = VERSION_CHANNELS[channel]
  if (!manifest) {
    throw new Error(`Unknown version channel "${channel}". Use core or desktop.`)
  }
  return readManifestVersion(join(root, manifest))
}

/** Identify the repository that contains `cwd`, for a process started directly. */
export function checkoutVersion(cwd = process.cwd(), manifest = 'package.json') {
  const top = gitValue(cwd, ['rev-parse', '--show-toplevel']) || cwd
  return devVersion(
    readManifestVersion(join(top, manifest)),
    gitValue(top, ['rev-parse', '--short=7', 'HEAD']) || undefined
  )
}

function readManifestVersion(file) {
  try {
    const manifest = JSON.parse(readFileSync(file, 'utf8'))
    return typeof manifest.version === 'string' ? manifest.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

function gitValue(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : ''
}

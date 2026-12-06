import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { buildVersion } from './version.mjs'

const TRUTHY = new Set(['1', 'true', 'yes', 'on'])

/** Read a CLARA_DIRTY-style flag; `undefined` when the value is unset. */
export function parseDirty(value) {
  if (value === undefined || value === null) return undefined
  const normalized = value.trim().toLowerCase()
  if (!normalized) return undefined
  return TRUTHY.has(normalized)
}

/**
 * The identity a packaged build stamps into every artifact.
 *
 * `commit` is the 8-character short commit used in build stamps. The version
 * uses 7 characters so it matches the commit `clara status` reports, and a
 * release can still pass `CLARA_VERSION` explicitly.
 */
export function buildIdentity({ env = process.env, packageVersion, commit, dirty }) {
  const resolvedCommit = commit?.trim() || 'dev'
  const resolvedDirty = dirty ?? parseDirty(env.CLARA_DIRTY) ?? false
  const version = buildVersion({
    env,
    packageVersion,
    commit: resolvedCommit.slice(0, 7),
  })

  return {
    version,
    commit: resolvedCommit,
    dirty: resolvedDirty,
    env: {
      CLARA_VERSION: version,
      CLARA_COMMIT: resolvedCommit,
      CLARA_DIRTY: resolvedDirty ? '1' : '0',
    },
  }
}

/** Read the version published by a web build at `<dist>/healthz`. */
export function readHealthVersion(directory) {
  try {
    const parsed = JSON.parse(readFileSync(join(directory, 'healthz'), 'utf8'))
    return typeof parsed.version === 'string' ? parsed.version : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether a static bundle contains the version string. Vite replaces
 * `import.meta.env.CLARA_VERSION` with a literal, so a panel built with the
 * expected identity carries it in one of its scripts.
 */
export function bundleContainsVersion(directory, version) {
  if (!version) return false
  return listFiles(directory)
    .filter((file) => /\.(?:js|mjs|html|json)$/.test(file) && !file.endsWith('.map'))
    .some((file) => {
      try {
        return readFileSync(file, 'utf8').includes(version)
      } catch {
        return false
      }
    })
}

function listFiles(directory) {
  const entries = readdirSync(directory, { withFileTypes: true })
  return entries.flatMap((entry) => {
    const full = join(directory, entry.name)
    return entry.isDirectory() ? listFiles(full) : [full]
  })
}

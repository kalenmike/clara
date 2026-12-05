// Pure semver helpers for the release task.
//
// Release versions are real semver: a channel manifest owns the current
// version, a bump level moves it forward, and a tag names the release. These
// helpers stay free of filesystem and process state so the task and its tests
// share the same rules.

const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/

const BUMP_LEVELS = new Set(['major', 'minor', 'patch'])

/**
 * Trim, strip one leading `v`, and validate a full semver string.
 *
 * Prerelease and build identifiers follow the semver grammar, so `1.2.3-rc.1`
 * and `1.2.3+build.5` are accepted while `1.2` and `01.2.3` are not.
 */
export function normalizeVersion(value) {
  if (typeof value !== 'string') {
    throw new Error(`Version must be a string, received ${typeof value}.`)
  }

  const trimmed = value.trim()
  const normalized = trimmed.startsWith('v') ? trimmed.slice(1) : trimmed
  if (!SEMVER_PATTERN.test(normalized)) {
    throw new Error(`Invalid version "${value}": use a semver such as 1.2.3 or 1.2.3-rc.1.`)
  }
  return normalized
}

export function isBumpLevel(value) {
  return BUMP_LEVELS.has(value)
}

/**
 * Bump a stable version by one level, resetting the lower components.
 *
 * A prerelease has no unambiguous next stable version, so the caller must pass
 * an exact `--version` instead.
 */
export function bumpVersion(current, level) {
  if (!isBumpLevel(level)) {
    throw new Error(`Unknown bump level "${level}"; use major, minor, or patch.`)
  }

  const parsed = parseVersion(current)
  if (parsed.prerelease.length > 0) {
    throw new Error(
      `Cannot bump prerelease version "${parsed.normalized}" automatically; ` +
        'pass an exact --version instead.'
    )
  }

  let { major, minor, patch } = parsed
  if (level === 'major') {
    major += 1n
    minor = 0n
    patch = 0n
  } else if (level === 'minor') {
    minor += 1n
    patch = 0n
  } else {
    patch += 1n
  }

  return `${major}.${minor}.${patch}`
}

/**
 * Compare two semver versions and return -1, 0, or 1.
 *
 * Stable versions compare by their numeric core. Prereleases sort before the
 * matching stable release and then by semver identifier precedence, keeping a
 * deterministic fallback instead of rejecting prerelease tags outright. Build
 * metadata does not affect precedence.
 */
export function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)

  for (const key of ['major', 'minor', 'patch']) {
    const result = compareNumeric(a[key], b[key])
    if (result !== 0) return result
  }

  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0
  if (a.prerelease.length === 0) return 1
  if (b.prerelease.length === 0) return -1

  const length = Math.max(a.prerelease.length, b.prerelease.length)
  for (let index = 0; index < length; index += 1) {
    const leftPart = a.prerelease[index]
    const rightPart = b.prerelease[index]
    if (leftPart === undefined) return -1
    if (rightPart === undefined) return 1
    if (leftPart === rightPart) continue

    const leftNumeric = /^\d+$/.test(leftPart)
    const rightNumeric = /^\d+$/.test(rightPart)
    if (leftNumeric && rightNumeric) {
      return compareNumeric(BigInt(leftPart), BigInt(rightPart))
    }
    if (leftNumeric) return -1
    if (rightNumeric) return 1
    return leftPart < rightPart ? -1 : 1
  }

  return 0
}

export function releaseTag(prefix, version) {
  return `${prefix}${version}`
}

function parseVersion(value) {
  const normalized = normalizeVersion(value)
  const match = SEMVER_PATTERN.exec(normalized)
  if (!match) {
    throw new Error(`Invalid version "${value}".`)
  }
  return {
    normalized,
    major: BigInt(match[1]),
    minor: BigInt(match[2]),
    patch: BigInt(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function compareNumeric(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/** Registry version selection helpers. */

import { REGISTRY_VERSION_PATTERN } from './types.ts'

export function isRegistryVersion(value: string): boolean {
  return REGISTRY_VERSION_PATTERN.test(value)
}

/** Semver-style comparison: a release outranks its prerelease. */
export function compareVersions(left: string, right: string): number {
  const a = parseVersion(left)
  const b = parseVersion(right)
  for (let index = 0; index < 3; index += 1) {
    if (a.numbers[index] !== b.numbers[index]) return a.numbers[index]! - b.numbers[index]!
  }
  if (!a.prerelease && !b.prerelease) return 0
  if (!a.prerelease) return 1
  if (!b.prerelease) return -1
  const length = Math.max(a.prerelease.length, b.prerelease.length)
  for (let index = 0; index < length; index += 1) {
    const one = a.prerelease[index]
    const two = b.prerelease[index]
    if (one === undefined) return -1
    if (two === undefined) return 1
    const oneNumber = /^\d+$/.test(one)
    const twoNumber = /^\d+$/.test(two)
    if (oneNumber && twoNumber) {
      const difference = Number(one) - Number(two)
      if (difference !== 0) return difference
    } else if (oneNumber) {
      return -1
    } else if (twoNumber) {
      return 1
    } else if (one !== two) {
      return one < two ? -1 : 1
    }
  }
  return 0
}

export function sortVersionsDescending(versions: Iterable<string>): string[] {
  return [...versions].sort((left, right) => compareVersions(right, left))
}

export type LatestVersionOptions = {
  includePrerelease?: boolean
}

/** The newest version, by default excluding prereleases. */
export function latestVersion(
  versions: Iterable<string>,
  options: LatestVersionOptions = {}
): string | undefined {
  const candidates = [...versions].filter((version) =>
    options.includePrerelease ? true : !isPrerelease(version)
  )
  return sortVersionsDescending(candidates)[0]
}

/**
 * Resolve a requested version or range. Supports an exact version, `latest`,
 * `*`, `^x.y.z`, `~x.y.z`, and `x.y.x` wildcards.
 */
export function selectVersion(versions: Iterable<string>, requested?: string): string | undefined {
  const all = [...versions]
  if (requested === undefined || requested === '' || requested === 'latest' || requested === '*') {
    return latestVersion(all)
  }
  if (isRegistryVersion(requested)) {
    return all.includes(requested) ? requested : undefined
  }
  const matching = all.filter((version) => satisfies(version, requested))
  return latestVersion(matching)
}

export function versionSatisfies(version: string, range: string): boolean {
  return satisfies(version, range)
}

function satisfies(version: string, range: string): boolean {
  const parsed = parseVersion(version)
  const core = parsed.numbers.join('.')
  if (range === '*' || range === 'latest') return true

  if (range.startsWith('^')) {
    const base = parseVersion(range.slice(1))
    if (compareVersions(core, base.numbers.join('.')) < 0) return false
    const [major, minor] = base.numbers
    if (major !== undefined && major > 0) return parsed.numbers[0] === major
    if (minor !== undefined && minor > 0) {
      return parsed.numbers[0] === 0 && parsed.numbers[1] === minor
    }
    return parsed.numbers[0] === 0 && parsed.numbers[1] === 0
  }

  if (range.startsWith('~')) {
    const base = parseVersion(range.slice(1))
    if (compareVersions(core, base.numbers.join('.')) < 0) return false
    return parsed.numbers[0] === base.numbers[0] && parsed.numbers[1] === base.numbers[1]
  }

  const parts = range.split('.')
  if (parts.length === 3 && parts.some((part) => part === 'x' || part === 'X' || part === '*')) {
    return parts.every((part, index) => {
      if (part === 'x' || part === 'X' || part === '*') return true
      return Number(part) === parsed.numbers[index]
    })
  }
  return false
}

function isPrerelease(version: string): boolean {
  return version.includes('-')
}

function parseVersion(value: string): { numbers: number[]; prerelease?: string[] } {
  const [core, ...rest] = value.split('-')
  const numbers = (core ?? '0.0.0').split('.').map((part) => Number.parseInt(part, 10) || 0)
  const prerelease = rest.join('-')
  return { numbers, ...(prerelease ? { prerelease: prerelease.split('.') } : {}) }
}

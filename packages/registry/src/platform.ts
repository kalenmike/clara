/** Target detection and artifact selection for registry candidates. */

import { REGISTRY_TARGET_PATTERN } from './types.ts'

export type RegistryPlatformProbe = {
  platform?: string
  arch?: string
  musl?: boolean
}

/** The target key for the current machine, e.g. `linux-x64`. */
export function detectPlatformTarget(probe: RegistryPlatformProbe = {}): string {
  const platform = probe.platform ?? process.platform
  const arch = probe.arch ?? process.arch
  if (platform === 'darwin') return `darwin-${arch}`
  if (platform === 'win32') return `win32-${arch}`
  if (platform === 'linux') return probe.musl ? `linux-${arch}-musl` : `linux-${arch}`
  return `${platform}-${arch}`
}

export function isRegistryTarget(value: string): boolean {
  return (
    value === '*' || value === 'any' || value === 'noarch' || REGISTRY_TARGET_PATTERN.test(value)
  )
}

/**
 * Match an artifact/plugin target against the current target. `any`, `*`, and
 * `noarch` match every machine; a platform-only key such as `linux` matches any
 * Linux architecture.
 */
export function matchesTarget(target: string | undefined, current: string): boolean {
  if (!target || target === '*' || target === 'any' || target === 'noarch') return true
  if (target === current) return true
  return current.startsWith(`${target}-`)
}

/** Pick the most specific artifact key for a target. */
export function selectTargetArtifact<T>(
  artifacts: Record<string, T> | undefined,
  target: string
): T | undefined {
  if (!artifacts) return undefined
  if (artifacts[target] !== undefined) return artifacts[target]
  const aliases = ['noarch', 'any', '*']
  for (const alias of aliases) {
    if (artifacts[alias] !== undefined) return artifacts[alias]
  }
  const key = Object.keys(artifacts).find((candidate) => matchesTarget(candidate, target))
  return key ? artifacts[key] : undefined
}

export function filterTargets<T extends { target?: string }>(
  entries: readonly T[] | undefined,
  target: string
): T[] {
  if (!entries) return []
  return entries.filter((entry) => matchesTarget(entry.target, target))
}

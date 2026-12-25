// Shared-code checks for adapter releases.
//
// The three adapters are released independently, but they depend on the same
// adapter runtime, artifact/state/runner packages, contracts, crypto, registry,
// and release helpers. These paths are the transitive shared dependencies of
// the OpenCode, Claude, Pi, and Antigravity adapters: a change here can require releasing
// every adapter even when only one adapter package changed.

import { compareVersions, normalizeVersion } from './release-version.mjs'
import { gitOutput } from './worktree.mjs'

export const SHARED_ADAPTER_PATHS = Object.freeze([
  'packages/adapters/artifact',
  'packages/adapters/state',
  'packages/adapters/runner',
  'packages/adapters/runtime',
  'packages/contracts/api-contract',
  'packages/contracts/harness-protocol',
  'packages/contracts/shared-types',
  'packages/crypto',
  'packages/registry',
  'packages/release',
])

/** Newest `adapter-<kind>-v*` tag, falling back to the legacy `adapters-v*`. */
export function adapterBaseline(root, kind) {
  const perKind = newestVersionTag(root, `adapter-${kind}-v`)
  return perKind ?? newestVersionTag(root, 'adapters-v')
}

/** Files changed under the shared adapter paths between baseline and HEAD. */
export function sharedChangesSince(root, baseline, paths = SHARED_ADAPTER_PATHS) {
  if (!baseline) return []
  const output = gitOutput(['diff', '--name-only', `${baseline}..HEAD`, '--', ...paths], root)
  return [
    ...new Set(output.split(/\r?\n/).filter((file) => file && isShippedSharedPath(file))),
  ].sort()
}

function isShippedSharedPath(file) {
  const path = file.replaceAll('\\', '/')
  if (/(^|\/)(test|tests|__tests__|fixtures)\//.test(path)) return false
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (/\.(?:test|spec)\.[^/]+$/.test(name)) return false
  if (/\.md$/i.test(path)) return false
  return true
}

/**
 * Union the shared changes for every selected kind that has a baseline.
 *
 * Kinds without any adapter tag are skipped: there is no previous release to
 * compare against, so the gate has nothing to warn about for that kind.
 */
export function assessSharedChanges(root, selectedKinds) {
  const baselines = {}
  const files = new Set()

  for (const kind of selectedKinds) {
    const baseline = adapterBaseline(root, kind)
    if (!baseline) continue
    baselines[kind] = baseline
    for (const file of sharedChangesSince(root, baseline, SHARED_ADAPTER_PATHS)) {
      files.add(file)
    }
  }

  const changedFiles = [...files].sort()
  return {
    changed: changedFiles.length > 0,
    files: changedFiles,
    baselines,
  }
}

/**
 * Decide what a shared-code warning means for a release selection.
 *
 * `continue` keeps the current kinds without a warning, `expand` releases every
 * adapter, `selected` keeps the subset with a warning, and `ask` needs the
 * caller to prompt or fail.
 */
export function sharedDecision(assessment, selectedKinds, options = {}, allKinds = []) {
  if (allKinds.length > 0 && selectedKinds.length === allKinds.length) {
    return { action: 'continue' }
  }
  if (!assessment.changed) return { action: 'continue' }
  if (options.yes || options.shared === 'all') return { action: 'expand' }
  if (options.shared === 'selected') {
    return {
      action: 'selected',
      warning: `Shared adapter code changed; released only ${selectedKinds.join(', ')} (--shared=selected).`,
    }
  }
  return { action: 'ask' }
}

/** The changed-file lines for a shared-code warning, capped to `limit`. */
export function sharedAssessmentLines(assessment, limit = 10) {
  const lines = ['Changed shared files:']
  for (const file of assessment.files.slice(0, limit)) lines.push(`  ${file}`)
  if (assessment.files.length > limit) {
    lines.push(`  ... and ${assessment.files.length - limit} more`)
  }
  return lines
}

function newestVersionTag(root, prefix) {
  const tags = gitOutput(['tag', '--list', `${prefix}*`], root)
    .split(/\r?\n/)
    .filter(Boolean)

  let newest
  let newestVersion
  for (const tag of tags) {
    let version
    try {
      version = normalizeVersion(tag.slice(prefix.length))
    } catch {
      continue
    }
    if (newestVersion === undefined || compareVersions(version, newestVersion) > 0) {
      newest = tag
      newestVersion = version
    }
  }
  return newest
}

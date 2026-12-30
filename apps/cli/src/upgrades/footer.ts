import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import type { AdapterKind } from '../adapters/registry.ts'
import type { ClaraPaths } from '../paths.ts'
import { warn } from '../ui/index.ts'

export type AdapterIssues = {
  kind: AdapterKind
  warnings?: readonly string[]
  startError?: string
}

/**
 * Name the upgraded adapters that need attention and where to read about it.
 * The adapters keep the detail in their own logs, so the upgrade never repeats
 * it. Returns `undefined` when every adapter upgraded cleanly.
 */
export function adapterIssuesFooter(
  adapters: readonly AdapterIssues[],
  paths: ClaraPaths
): string | undefined {
  const affected = adapters.filter((entry) => entry.startError || entry.warnings?.length)
  if (affected.length === 0) return undefined
  const width = Math.max(...affected.map((entry) => entry.kind.length))
  const lines = affected.map((entry) => {
    const detail = entry.startError
      ? `did not start; run \`clara adapters log ${entry.kind}\``
      : shortPath(join(paths.dataDir, 'adapters', entry.kind, 'install.log'))
    return `  ${entry.kind.padEnd(width)}  ${detail}`
  })
  return [warn('Some adapters reported issues. Check the logs:'), ...lines].join('\n')
}

function shortPath(path: string): string {
  const home = homedir()
  return path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path
}

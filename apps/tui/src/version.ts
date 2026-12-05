import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * `CLARA_VERSION` for a release, otherwise the checkout's version and commit.
 * The terminal channel reads its version from apps/tui/package.json; the root
 * manifest only versions the repository tooling.
 */
export function tuiVersion(): string {
  const configured = process.env.CLARA_VERSION?.trim()
  if (configured) return configured
  return devVersion(packageVersion(), commit())
}

export function devVersion(base: string, hash: string | undefined): string {
  return hash ? `${base}-dev+${hash}` : `${base}-dev`
}

/** Short enough for the header; the full string stays available in /help. */
export function headerVersion(version: string, width: number): string {
  if (width >= 72) return version
  if (width >= 48) return version.replace(/\+.*$/, '')
  return version.split('-', 1)[0] ?? version
}

function packageVersion(): string {
  try {
    const manifest = JSON.parse(readFileSync(join(packageRoot(), 'package.json'), 'utf8')) as {
      version?: unknown
    }
    return typeof manifest.version === 'string' ? manifest.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

let cachedCommit: string | undefined
let readCommit = false

function commit(): string | undefined {
  if (readCommit) return cachedCommit
  readCommit = true
  try {
    const value = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      cwd: repositoryRoot(),
      encoding: 'utf8',
      timeout: 1_000,
    }).trim()
    cachedCommit = value || undefined
  } catch {
    cachedCommit = undefined
  }
  return cachedCommit
}

function packageRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '..')
}

function repositoryRoot(): string {
  return join(packageRoot(), '..', '..')
}

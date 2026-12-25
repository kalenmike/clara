// Guard the Clara Thread vocabulary.
//
// Clara conversations are threads. The old "session" domain names survive only
// where they describe something else: a harness SDK session, browser storage,
// an MCP transport, a developer worktree command, or an append-only historical
// record. Every other use is a regression, so this check fails the build with
// the offending file and line.
//
// The token list is explicit on purpose. Add a token here when a new Clara
// "session" name appears; add a narrow allowlist entry, with a reason, when a
// legitimate non-Clara use needs an exception.

import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { root as defaultRoot } from '../lib/router.mjs'

const BARE_SESSION =
  '>\\s*Sessions?\\s*<' +
  '|^\\s*Sessions?\\s*$' +
  '|(?:label|title|aria-label|placeholder)\\s*=\\s*["\'`]Sessions?["\'`]' +
  '|^\\s*#{1,6}\\s+Sessions?\\b'

/**
 * One rule per forbidden name. `source` keeps the literal out of a shared
 * global regex so scanning one line cannot skip the next.
 */
const RULES = [
  { id: 'ClaraSession', label: 'ClaraSession', source: '\\bClaraSessions?\\b' },
  { id: 'claraSession', label: 'claraSession', source: '\\bclaraSessions?\\b' },
  { id: 'sessionID', label: 'sessionID', source: '\\bsessionIDs?\\b' },
  { id: 'v1Sessions', label: '/v1/sessions', source: '\\/v1\\/sessions\\b' },
  {
    id: 'v1ActivitySessions',
    label: '/v1/activity/sessions',
    source: '\\/v1\\/activity\\/sessions\\b',
  },
  {
    id: 'harnessV1Sessions',
    label: '/harness/v1/sessions',
    source: '\\/harness\\/v1\\/sessions\\b',
  },
  {
    id: 'panelApiSession',
    label: '/panel/api/v1/session',
    source: '\\/panel\\/api\\/v1\\/sessions?\\b',
  },
  { id: 'claraSessions', label: 'clara_sessions', source: 'clara_sessions' },
  { id: 'sessionIdColumn', label: 'session_id', source: 'session_id' },
  { id: 'originSessionId', label: 'origin_session_id', source: 'origin_session_id' },
  { id: 'panelSessions', label: 'panel_sessions', source: 'panel_sessions' },
  { id: 'PanelSession', label: 'PanelSession', source: '\\bPanelSessions?\\b' },
  { id: 'SessionWording', label: 'SessionWording', source: '\\bSessionWording\\b' },
  { id: 'useSessionWording', label: 'useSessionWording', source: '\\buseSessionWording\\b' },
  { id: 'briefComplete', label: 'Brief Complete', source: '\\bBrief Complete\\b' },
  { id: 'bareSession', label: 'user-facing "session"', source: BARE_SESSION },
]

/** Harness adapters wrap the harness's own session API and keep its names. */
const ADAPTER_PREFIXES = [
  'apps/adapters/',
  'packages/adapters/runtime/',
  'packages/adapters/binding/',
  'packages/adapters/runner/',
]

/** Migration modules and fixtures keep old names so rows can be copied forward. */
const MIGRATION_FILES = [
  'apps/hub/server/src/store/database.ts',
  'apps/hub/server/test/project-migration.test.ts',
  'apps/hub/server/test/thread-migration.test.ts',
  'packages/orchestration/engine/src/store.ts',
  'packages/orchestration/engine/test/store-migration.test.ts',
]

/**
 * Narrow exceptions, each with the reason it exists. `rules: '*'` allows every
 * rule; a list allows only the named ones so, for example, a harness adapter
 * cannot quietly reintroduce a `ClaraSession` identifier.
 */
const ALLOWLIST = [
  {
    id: 'harness-adapter-sessions',
    prefixes: ADAPTER_PREFIXES,
    rules: ['sessionID', 'sessionIdColumn', 'bareSession'],
    reason: 'adapter code wraps the harness session API (OpenCode, Claude, Pi, or Antigravity)',
  },
  {
    id: 'historical-records',
    prefixes: ['docs/records/'],
    rules: '*',
    reason: 'append-only historical records are never rewritten',
  },
  {
    id: 'legacy-migration-sql',
    files: MIGRATION_FILES,
    rules: ['claraSessions', 'sessionIdColumn', 'originSessionId', 'panelSessions'],
    reason: 'legacy migration SQL and fixtures keep old names to copy rows forward',
  },
  {
    id: 'legacy-fork-session-id',
    files: [
      'apps/hub/server/src/harness/payload-compat.ts',
      'apps/hub/server/test/adapter-payload-compat.test.ts',
      'apps/hub/server/test/threads-monitor.test.ts',
    ],
    rules: ['sessionID'],
    reason: 'protocol shims and fixtures read a legacy fork.sessionID before renaming it',
  },
  {
    id: 'browser-session-storage',
    line: /sessionStorage/,
    rules: ['bareSession'],
    reason: 'the browser tab storage API, not a Clara conversation',
  },
  {
    id: 'mcp-transport-sessions',
    line: /mcp-session-id|\bmcpSessions\b/,
    rules: ['sessionID', 'bareSession'],
    reason: 'MCP transport session identifiers',
  },
  {
    id: 'worktree-task-command',
    line: /pnpm task session\b/,
    rules: ['bareSession'],
    reason: 'the developer worktree command name',
  },
]

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-desktop',
  'build',
  'coverage',
  '.turbo',
  '.next',
  '.output',
  '.cache',
  '.pnpm-store',
  '.wrangler',
  '.vite',
  '.docusaurus',
  'target',
])

/** The checker and its fixtures quote the forbidden names on purpose. */
const SKIP_FILES = new Set([
  'tools/cli/src/commands/check-threads.mjs',
  'tools/cli/test/check-threads.test.mjs',
  'pnpm-lock.yaml',
  'package-lock.json',
  'bun.lock',
  'bun.lockb',
  'Cargo.lock',
])

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.mdx',
  '.sql',
  '.sh',
  '.bash',
  '.yaml',
  '.yml',
  '.toml',
  '.txt',
  '.css',
  '.html',
  '.htm',
  '.rs',
  '.go',
  '.py',
  '.astro',
  '.vue',
  '.svelte',
])

function normalize(path) {
  return path.split(sep).join('/')
}

function isText(path) {
  const dot = path.lastIndexOf('.')
  if (dot === -1) return false
  return TEXT_EXTENSIONS.has(path.slice(dot).toLowerCase())
}

function hasPrefix(path, prefix) {
  return path === prefix.slice(0, -1) || path.startsWith(prefix)
}

function allowReason(ruleId, file, line) {
  for (const entry of ALLOWLIST) {
    if (entry.rules !== '*' && !entry.rules.includes(ruleId)) continue
    if (entry.prefixes && !entry.prefixes.some((prefix) => hasPrefix(file, prefix))) continue
    if (entry.files && !entry.files.includes(file)) continue
    if (entry.line && !entry.line.test(line)) continue
    return entry.reason
  }
  return undefined
}

function scanFile(file, content, violations) {
  const lines = content.split(/\r?\n/)
  for (const rule of RULES) {
    const pattern = new RegExp(rule.source, 'g')
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]
      pattern.lastIndex = 0
      for (const match of line.matchAll(pattern)) {
        if (allowReason(rule.id, file, line)) continue
        violations.push({
          file,
          line: index + 1,
          column: match.index + 1,
          rule: rule.id,
          label: rule.label,
          text: line.trim(),
        })
      }
    }
  }
}

function scanPath(full, file, violations) {
  let content
  try {
    content = readFileSync(full, 'utf8')
  } catch {
    return
  }
  if (content.includes('\0')) return
  scanFile(file, content, violations)
}

function walk(directory, root, violations) {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return
  }

  for (const entry of entries) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      walk(full, root, violations)
      continue
    }
    if (!entry.isFile()) continue

    const file = normalize(relative(root, full))
    if (SKIP_FILES.has(file) || !isText(full)) continue
    scanPath(full, file, violations)
  }
}

/**
 * Return the tracked files of the repository rooted at `directory`. A guard
 * over "the repository" should ignore untracked scratch files and generated
 * output, and git already knows both. Fixture roots are not repositories, so
 * callers fall back to a plain walk.
 */
function trackedFiles(directory) {
  const top = spawnSync('git', ['-C', directory, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (top.status !== 0 || !top.stdout.trim()) return undefined
  try {
    if (realpathSync(top.stdout.trim()) !== realpathSync(directory)) return undefined
  } catch {
    return undefined
  }

  const listed = spawnSync('git', ['-C', directory, 'ls-files', '-z'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  })
  if (listed.status !== 0) return undefined
  return listed.stdout.split('\0').filter(Boolean)
}

/** Return every Clara "session" naming regression under `rootOverride`. */
export function findThreadNamingViolations(rootOverride = defaultRoot) {
  const violations = []
  const tracked = trackedFiles(rootOverride)
  if (tracked) {
    for (const path of tracked) {
      const file = normalize(path)
      if (SKIP_FILES.has(file) || !isText(file)) continue
      scanPath(join(rootOverride, path), file, violations)
    }
  } else {
    walk(rootOverride, rootOverride, violations)
  }

  return violations.sort(
    (left, right) =>
      left.file.localeCompare(right.file) ||
      left.line - right.line ||
      left.column - right.column ||
      left.rule.localeCompare(right.rule)
  )
}

function rootFromArgs(argv) {
  const index = argv.indexOf('--root')
  if (index === -1) return defaultRoot
  const value = argv[index + 1]
  return value ? resolve(value) : defaultRoot
}

function main() {
  const argv = process.argv.slice(2)
  const json = argv.includes('--json')
  const violations = findThreadNamingViolations(rootFromArgs(argv))

  if (json) {
    console.log(JSON.stringify({ ok: violations.length === 0, violations }, null, 2))
  } else if (violations.length === 0) {
    console.log('Thread naming is clean.')
  } else {
    console.error(`Thread naming violations found: ${violations.length}`)
    for (const violation of violations) {
      console.error(
        `  ${violation.file}:${violation.line}:${violation.column}  ${violation.label}  ${violation.text}`
      )
    }
    console.error('')
    console.error('Clara conversations are threads: rename the identifier, route, table, or label.')
  }

  process.exitCode = violations.length === 0 ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()

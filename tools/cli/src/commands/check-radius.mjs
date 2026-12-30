// Guard the shared radius roles.
//
// Radius comes from one themeable base and four semantic roles exposed as
// Tailwind utilities (`rounded-pane|trace|control|popover`) and CSS variables
// (`--r-pane|trace|control|popover`). Legacy Tailwind scale classes and raw CSS
// lengths silently bypass theme radius, so this check fails with the offending
// file and token. True circles (`rounded-full` / 50% / 9999px), deliberate
// squares (`rounded-none` / 0), and structural `rounded-[inherit]` stay allowed.

import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { root as defaultRoot } from '../lib/router.mjs'
import { UI_SURFACE_ROOTS } from '../lib/ui-surfaces.mjs'

const TARGET_PREFIXES = ['packages/ui/src/', ...UI_SURFACE_ROOTS.map((root) => `${root}/src/`)]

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

const SKIP_FILES = new Set([
  'tools/cli/src/commands/check-radius.mjs',
  'tools/cli/test/check-radius.test.mjs',
])

const SCRIPT_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'])
const ALLOWED_RADIUS_VALUE =
  /^(?:0|0px|50%|9999px|inherit|var\(--r-(?:pane|trace|control|popover)\))$/

// Bare `rounded`, directional bare `rounded-t`, and legacy scale values.
const LEGACY_CLASS =
  /(^|[^\w-])(rounded(?:-[trblxyse]{1,2})?(?:-(?:sm|md|lg|xl|2xl|3xl|4xl))?)(?![\w-])/g
// Arbitrary radius values such as `rounded-[4px]`; `rounded-[inherit]` is structural.
const ARBITRARY_CLASS = /(^|[^\w-])(rounded(?:-[trblxyse]{1,2})?-\[[^\]]*\])/g
// Legacy `--radius` scale helpers inside inline styles or arbitrary classes.
const LEGACY_VAR = /\bvar\(--radius(?:-(?!base\b)[a-z0-9-]+)?\)/g
const BORDER_RADIUS = /border-radius\s*:\s*([^;]+);/g

function normalize(path) {
  return path.split(sep).join('/')
}

function inTargets(file) {
  return TARGET_PREFIXES.some((prefix) => file.startsWith(prefix))
}

function isComment(line) {
  const trimmed = line.trim()
  return (
    trimmed.startsWith('//') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('{/*')
  )
}

function scanSource(file, content, violations) {
  const lines = content.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (isComment(line)) continue

    for (const pattern of [LEGACY_CLASS, LEGACY_VAR]) {
      pattern.lastIndex = 0
      for (const match of line.matchAll(pattern)) {
        const token = match[2] ?? match[0]
        if (token === 'rounded-[inherit]') continue
        violations.push({
          file,
          line: index + 1,
          rule: token.startsWith('var(') ? 'legacy-radius-var' : 'legacy-radius-class',
          token,
          text: line.trim(),
        })
      }
    }

    ARBITRARY_CLASS.lastIndex = 0
    for (const match of line.matchAll(ARBITRARY_CLASS)) {
      const token = match[2]
      if (token === 'rounded-[inherit]') continue
      violations.push({
        file,
        line: index + 1,
        rule: 'arbitrary-radius-class',
        token,
        text: line.trim(),
      })
    }
  }
}

function scanCss(file, content, violations) {
  const lines = content.split(/\r?\n/)
  BORDER_RADIUS.lastIndex = 0
  for (const match of content.matchAll(BORDER_RADIUS)) {
    const value = match[1].trim()
    if (value.split(/\s+/).every((part) => ALLOWED_RADIUS_VALUE.test(part))) continue
    const line = content.slice(0, match.index).split(/\r?\n/).length
    violations.push({
      file,
      line,
      rule: 'raw-border-radius',
      token: value,
      text: lines[line - 1]?.trim() ?? '',
    })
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
  const dot = file.lastIndexOf('.')
  const extension = dot === -1 ? '' : file.slice(dot).toLowerCase()
  if (SCRIPT_EXTENSIONS.has(extension)) scanSource(file, content, violations)
  if (extension === '.css') scanCss(file, content, violations)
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
    if (!inTargets(file) || SKIP_FILES.has(file)) continue
    scanPath(full, file, violations)
  }
}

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

/** Return every legacy or raw radius usage under `rootOverride`. */
export function findRadiusViolations(rootOverride = defaultRoot) {
  const violations = []
  const tracked = trackedFiles(rootOverride)
  if (tracked) {
    for (const path of tracked) {
      const file = normalize(path)
      if (!inTargets(file) || SKIP_FILES.has(file)) continue
      scanPath(join(rootOverride, path), file, violations)
    }
  } else {
    for (const prefix of TARGET_PREFIXES) walk(join(rootOverride, prefix), rootOverride, violations)
  }
  return violations.sort(
    (left, right) =>
      left.file.localeCompare(right.file) ||
      left.line - right.line ||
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
  const violations = findRadiusViolations(rootFromArgs(argv))

  if (json) {
    console.log(JSON.stringify({ ok: violations.length === 0, violations }, null, 2))
  } else if (violations.length === 0) {
    console.log('Radius roles are clean.')
  } else {
    console.error(`Radius violations found: ${violations.length}`)
    for (const violation of violations) {
      console.error(`  ${violation.file}:${violation.line}  ${violation.token}  ${violation.text}`)
    }
    console.error('')
    console.error('Use rounded-pane|trace|control|popover or var(--r-*); keep full/none shapes.')
  }

  process.exitCode = violations.length === 0 ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()

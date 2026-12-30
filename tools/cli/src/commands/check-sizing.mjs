// Guard the shared UI layout scale.
//
// Interface size scales the document root font-size, so layout, spacing, icon
// geometry, and typography lengths in the shared kit must use rem-based
// utilities (or scale-aware arbitrary rem/em values). Arbitrary px utilities
// freeze those lengths and break the size setting. This check scans the shared
// UI source (.ts/.tsx) and rejects arbitrary px utilities for layout, sizing,
// spacing, positioning, transforms, and type. Fixed detail px declarations
// (borders, rings, outlines, shadows, radius, strokes, and blurs) stay
// allowed. CSS files are excluded because crisp detail values live there.

import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { root as defaultRoot } from '../lib/router.mjs'

const TARGET_PREFIXES = ['packages/ui/src/']

const SCRIPT_EXTENSIONS = new Set(['.ts', '.tsx'])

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
  'tools/cli/src/commands/check-sizing.mjs',
  'tools/cli/test/check-sizing.test.mjs',
])

// Matches one arbitrary value utility that contains a px length, e.g.
// `h-[18px]`, `md:max-w-[356px]`, or `-inset-[4px]`. Variant prefixes stay
// outside the match; the base utility is captured before `-[...]`.
const ARBITRARY_PX_UTILITY =
  /(?<![\w-])(!?-?([a-z][a-z0-9-]*)-\[([^\]\n]*?(?<![0-9.])(?:\d+(?:\.\d+)?|\.\d+)px\b[^\]\n]*?)\])/g

// Layout, spacing, sizing, positioning, transform, and type utilities must
// scale with the root font size. Border, ring, outline, shadow, radius, stroke,
// and visual-effect utilities are absent here so their px values stay crisp.
const SCALING_UTILITY =
  /^(?:inset(?:-[xy])?|top|right|bottom|left|start|end|size|(?:min-|max-)?(?:w|h)|inline-size|block-size|min-inline-size|max-inline-size|min-block-size|max-block-size|p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?|space-[xy]|translate(?:-[xyz])?|basis|flex-basis|leading|text|tracking|indent|scroll-[mp][xytrblse]?|grid-cols|grid-rows|auto-cols|auto-rows|columns|border-spacing(?:-[xy])?|perspective)$/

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

    ARBITRARY_PX_UTILITY.lastIndex = 0
    for (const match of line.matchAll(ARBITRARY_PX_UTILITY)) {
      const token = match[1]
      const utility = match[2]
      if (!SCALING_UTILITY.test(utility)) continue
      violations.push({
        file,
        line: index + 1,
        rule: 'arbitrary-px-layout-utility',
        token,
        text: line.trim(),
      })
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
  const dot = file.lastIndexOf('.')
  const extension = dot === -1 ? '' : file.slice(dot).toLowerCase()
  if (SCRIPT_EXTENSIONS.has(extension)) scanSource(file, content, violations)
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

/** Return every arbitrary px layout utility under `rootOverride`. */
export function findSizingViolations(rootOverride = defaultRoot) {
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
      left.rule.localeCompare(right.rule) ||
      left.token.localeCompare(right.token)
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
  const violations = findSizingViolations(rootFromArgs(argv))

  if (json) {
    console.log(JSON.stringify({ ok: violations.length === 0, violations }, null, 2))
  } else if (violations.length === 0) {
    console.log('Shared UI layout sizing is clean.')
  } else {
    console.error(`Sizing violations found: ${violations.length}`)
    for (const violation of violations) {
      console.error(`  ${violation.file}:${violation.line}  ${violation.token}  ${violation.text}`)
    }
    console.error('')
    console.error(
      'Use rem utilities for layout, spacing, icon geometry, and type; keep border, ring, outline, shadow, and radius px fixed.'
    )
  }

  process.exitCode = violations.length === 0 ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()

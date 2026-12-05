#!/usr/bin/env node
// Build the single-file `clara-tui` terminal client.
//
//   node scripts/build-binary.mjs [--target <bun-target>] [--outfile <path>]
//
// `bun` from PATH is used unless BUN_BIN names one. Cross-target builds need the
// matching Bun target: bun-linux-x64, bun-linux-arm64, bun-linux-x64-musl,
// bun-linux-arm64-musl, bun-darwin-x64, bun-darwin-arm64, bun-windows-x64, or
// bun-windows-arm64. A checkout build reports
// `<package version>-dev+<7-character commit>` unless CLARA_VERSION is set.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildVersion } from '../../../tools/build/version.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')
const repoRoot = resolve(packageRoot, '../..')
const entry = join(packageRoot, 'src', 'main.tsx')

const TARGETS = [
  'bun-linux-x64',
  'bun-linux-arm64',
  'bun-linux-x64-musl',
  'bun-linux-arm64-musl',
  'bun-darwin-x64',
  'bun-darwin-arm64',
  'bun-windows-x64',
  'bun-windows-arm64',
]

const target = arg('--target') ?? hostTarget()
if (!TARGETS.includes(target)) {
  fail(`unknown target ${target}; expected one of ${TARGETS.join(', ')}.`)
}
const executable = target.includes('windows') ? '.exe' : ''
const outfile = resolve(
  packageRoot,
  arg('--outfile') ?? join('dist', 'package', target, `clara-tui${executable}`)
)

const packageVersion = readPackageVersion()
const version = buildVersion({
  packageVersion,
  commit: git(['rev-parse', '--short=7', 'HEAD']) || 'local',
})
const commit = git(['rev-parse', '--short=8', 'HEAD']) || 'dev'
const dirty = Boolean(git(['status', '--porcelain']))

mkdirSync(dirname(outfile), { recursive: true })
const bun = process.env.BUN_BIN?.trim() || 'bun'
console.log(`Compiling ${target}...`)
console.log(`Version ${version} (${dirty ? `${commit}-dirty` : commit})`)
run(
  bun,
  [
    'build',
    '--compile',
    '--conditions=bun',
    `--target=${target}`,
    '--define',
    `process.env.CLARA_VERSION=${JSON.stringify(version)}`,
    '--define',
    `process.env.CLARA_COMMIT=${JSON.stringify(commit)}`,
    entry,
    '--outfile',
    outfile,
  ],
  repoRoot
)
console.log(`Clara terminal: ${outfile}`)

function arg(name) {
  const inline = process.argv.find((value) => value.startsWith(`${name}=`))
  if (inline !== undefined) {
    const value = inline.slice(name.length + 1).trim()
    if (!value) fail(`${name} needs a value.`)
    return value
  }

  const index = process.argv.indexOf(name)
  if (index < 0) return undefined
  const value = process.argv[index + 1]
  if (!value || value.startsWith('--')) fail(`${name} needs a value.`)
  return value.trim()
}

function hostTarget() {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  if (process.platform === 'darwin') return `bun-darwin-${arch}`
  if (process.platform === 'win32') return `bun-windows-${arch}`
  return `bun-linux-${arch}${isMusl() ? '-musl' : ''}`
}

function isMusl() {
  if (existsSync('/etc/alpine-release')) return true
  const result = spawnSync('ldd', ['--version'], { encoding: 'utf8', timeout: 2_000 })
  return /musl/i.test(`${result.stdout ?? ''}${result.stderr ?? ''}`)
}

function readPackageVersion() {
  try {
    const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'))
    return typeof manifest.version === 'string' ? manifest.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

function git(args) {
  const result = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : ''
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: process.env })
  if (result.error) fail(`${command} could not run: ${result.error.message}`)
  if (result.status !== 0) process.exit(result.status ?? 1)
}

function fail(message) {
  console.error(`clara-tui: ${message}`)
  process.exit(1)
}

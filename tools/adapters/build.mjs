#!/usr/bin/env node
// Build the Bun-compiled harness adapter archives.
//
//   node tools/adapters/build.mjs [--kind opencode|claude|pi|antigravity|codex|all]
//     [--version 0.1.0]
//     [--targets linux-x64,darwin-arm64,...|all] [--all-targets]
//     [--build dist/adapters] [--skip-build] [--no-adapter-build]
//     [--print-targets]
//
// Each adapter defaults to the version in its own apps/adapters/<kind>/package.json
// with a `-dev+<sha>` suffix. `--version` overrides every built kind, for a
// coordinated exact release.
//
// Local runs default to the host target only. The adapter release workflow
// builds every OS on its own runner and uploads the archives to a GitHub
// release; the registry site turns published assets into the canonical
// `v1` tree. This script never writes registry manifests.
//
// Archives are named `clara-adapter-<kind>-v<version>-<target>.tar.gz`, are
// written under `<build>/<kind>/`, and belong to the per-kind
// `adapter-<kind>-v<version>` tag.
//
//   pnpm build:adapters                       # host target
//   pnpm build:adapters --print-targets       # show the host target
//   pnpm build:adapters --all-targets         # deliberate full local build
//   pnpm dev:registry                         # publish local archives as the dev source

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')
const SUPPORTED_TARGETS = [
  'linux-x64',
  'linux-arm64',
  'linux-x64-musl',
  'linux-arm64-musl',
  'darwin-x64',
  'darwin-arm64',
  'win32-x64',
  'win32-arm64',
]
const args = parseArgs(process.argv.slice(2))
const versionOverride = args.version === undefined ? undefined : readString(args.version)
const ADAPTER_KINDS = ['opencode', 'claude', 'pi', 'antigravity', 'codex']
const kinds = parseKinds(args.kind)
const targets = parseTargets(args)
const buildRoot = resolve(repoRoot, readString(args.build, 'dist/adapters'))
const commit = git(['rev-parse', '--short=7', 'HEAD']) ?? 'local'
const bun = process.env.BUN_BIN?.trim() || 'bun'

if (args.help) {
  console.log(`Build Clara adapter archives.

  node tools/adapters/build.mjs [--kind opencode|claude|pi|antigravity|codex|all]
    [--version <version>] [--targets <target,...>|all] [--all-targets]
    [--build dist/adapters] [--skip-build] [--no-adapter-build]
    [--print-targets]

Without --version, each kind uses <package version>-dev+<sha> from its own
apps/adapters/<kind>/package.json. With --version, every built kind uses that
exact version and publishes under its own adapter-<kind>-v<version> tag.
`)
  process.exit(0)
}

if (args['print-targets']) {
  for (const target of targets) console.log(target)
  process.exit(0)
}

if (!args['no-adapter-build'] && kinds.includes('opencode')) {
  runPnpm(['--filter', '@clara/adapter-opencode', 'build'], repoRoot)
}

const builtByKind = new Map()
for (const kind of kinds) {
  const artifactDir = join(buildRoot, kind)
  mkdirSync(artifactDir, { recursive: true })
  const paths = []

  for (const target of targets) {
    const path = join(artifactDir, artifactName(kind, target))
    if (!args['skip-build']) buildArtifact(kind, target, path)
    if (!existsSync(path)) {
      fail(`Missing ${path}. Run without --skip-build first.`)
    }
    paths.push(path)
    console.log(`built ${kind} ${target} (${formatSize(statSync(path).size)})`)
  }
  builtByKind.set(kind, paths)
}

console.log('')
console.log(`Artifacts: ${buildRoot}`)

const built = [...builtByKind.values()].flat()
if (built.length === 0) process.exit(0)

const complete = SUPPORTED_TARGETS.every((target) => targets.includes(target))
if (!complete) {
  console.log('')
  console.log(
    `Local builds cover ${targets.join(', ')} only. Use the adapter release workflow for a complete release.`
  )
}

console.log('')
console.log('Publish each adapter release (one tag per kind):')
for (const [kind, paths] of builtByKind) {
  const tag = tagFor(kind)
  const archives = paths.map((path) => quote(path)).join(' ')
  console.log('')
  console.log(`  ${tag}`)
  console.log(`    gh release create ${tag} ${archives}`)
  console.log(`    gh release upload ${tag} ${archives} --clobber`)
}
console.log('')
console.log('Publish a local dev registry source:')
console.log('  pnpm dev:registry')

function buildArtifact(kind, target, path) {
  const temp = mkdtempSync(join(tmpdir(), 'clara-adapter-'))
  try {
    const binary = join(temp, `clara-adapter-${kind}${target.startsWith('win32') ? '.exe' : ''}`)
    const entry = join(repoRoot, 'apps', 'adapters', kind, 'src', 'index.ts')
    const publicKey = process.env.CLARA_RELEASE_PUBLIC_KEY?.trim()
    run(
      bun,
      [
        'build',
        '--compile',
        `--target=${bunTarget(target)}`,
        '--minify',
        '--outfile',
        binary,
        '--define',
        `process.env.CLARA_BUILD_ADAPTER_VERSION=${JSON.stringify(versionFor(kind))}`,
        ...(publicKey
          ? ['--define', `process.env.CLARA_RELEASE_PUBLIC_KEY=${JSON.stringify(publicKey)}`]
          : []),
        entry,
      ],
      repoRoot
    )
    if (kind === 'opencode') {
      const plugin = join(repoRoot, 'apps', 'adapters', 'opencode', 'dist', 'plugin')
      if (!existsSync(join(plugin, 'index.js'))) {
        fail('The OpenCode plugin is not built. Run pnpm --filter @clara/adapter-opencode build.')
      }
      cpSync(plugin, join(temp, 'plugin'), { recursive: true })
    }
    run('tar', ['-czf', path, '-C', temp, '.'], repoRoot)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

function artifactName(kind, target) {
  return `clara-adapter-${kind}-v${versionFor(kind)}-${target}.tar.gz`
}

function packageVersionFor(kind) {
  const path = join(repoRoot, 'apps', 'adapters', kind, 'package.json')
  return JSON.parse(readFileSync(path, 'utf8')).version
}

function versionFor(kind) {
  return versionOverride ?? `${packageVersionFor(kind)}-dev+${commit}`
}

function tagFor(kind) {
  return `adapter-${kind}-v${versionFor(kind)}`
}

function git(command) {
  const result = spawnSync('git', command, { cwd: repoRoot, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() || undefined : undefined
}

function bunTarget(target) {
  return `bun-${target.replace(/^win32-/, 'windows-')}`
}

function run(command, args, cwd, options = {}) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
    ...options,
  })
  if (result.error) fail(`${command} could not run: ${result.error.message}`)
  if (result.status !== 0) process.exit(result.status ?? 1)
}

/** Windows cannot spawn the pnpm .cmd shim without a shell. */
function runPnpm(args, cwd) {
  run('pnpm', args, cwd, { shell: process.platform === 'win32' })
}

function parseArgs(argv) {
  const parsed = {}
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg.startsWith('--')) continue
    const name = arg.slice(2)
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith('--')) {
      parsed[name] = next
      index += 1
    } else {
      parsed[name] = true
    }
  }
  return parsed
}

function parseKinds(value) {
  if (!value || value === true || value === 'all') return [...ADAPTER_KINDS]
  const kinds = String(value)
    .split(',')
    .map((kind) => kind.trim())
    .filter(Boolean)
  for (const kind of kinds) {
    if (!ADAPTER_KINDS.includes(kind)) {
      fail(`Unknown adapter kind: ${kind}`)
    }
  }
  return kinds
}

function parseTargets(input) {
  if (input['all-targets']) return [...SUPPORTED_TARGETS]
  if (!input.targets || input.targets === true) return [hostTarget()]
  const text = String(input.targets).trim()
  if (text === 'all') return [...SUPPORTED_TARGETS]
  const targets = text
    .split(',')
    .map((target) => target.trim())
    .filter(Boolean)
  for (const target of targets) {
    if (!SUPPORTED_TARGETS.includes(target)) fail(`Unknown target: ${target}`)
  }
  return targets
}

function hostTarget() {
  if (
    process.platform !== 'linux' &&
    process.platform !== 'darwin' &&
    process.platform !== 'win32'
  ) {
    fail(`Local builds are not supported on ${process.platform}`)
  }
  if (process.arch !== 'x64' && process.arch !== 'arm64') {
    fail(`Local builds are not supported on ${process.platform}/${process.arch}`)
  }
  const platform = process.platform === 'win32' ? 'win32' : process.platform
  const musl = platform === 'linux' && isMusl()
  const target = `${platform}-${process.arch}${musl ? '-musl' : ''}`
  if (!SUPPORTED_TARGETS.includes(target)) fail(`No adapter target for ${target}`)
  return target
}

function isMusl() {
  if (process.platform !== 'linux') return false
  if (existsSync('/etc/alpine-release')) return true
  try {
    const report = process.report?.getReport?.()
    return Boolean(report?.header && !report.header.glibcVersionRuntime)
  } catch {
    return false
  }
}

function readString(value, fallback) {
  if (value === undefined) return fallback
  if (value === true) fail('A value is required for this flag')
  const text = String(value).trim()
  if (!text) fail('A non-empty value is required for this flag')
  return text
}

function formatSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function quote(value) {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function fail(message) {
  console.error(`adapters: ${message}`)
  process.exit(1)
}

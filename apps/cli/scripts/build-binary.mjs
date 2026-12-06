#!/usr/bin/env node
// Build the single-file `clara` command with the hub panel, the web client, and
// the engine's standard packages and default config embedded.
//
//   node scripts/build-binary.mjs [--target <bun-target>] [--outfile <path>]
//     [--check] [--skip-assets]
//
// `bun` from PATH is used unless BUN_BIN names one. Cross-target builds need
// the matching Bun target: bun-linux-x64, bun-linux-arm64, bun-darwin-x64,
// bun-darwin-arm64, or bun-windows-x64. `--check` runs the dependency check
// without compiling. `--skip-assets` embeds the existing panel and web builds
// instead of rebuilding them; the Turborepo task restores those first. Both
// paths reject assets stamped by another build. A checkout build reports
// `<apps/cli package version>-dev+<7-character commit>`; set CLARA_VERSION for
// a release.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildIdentity,
  bundleContainsVersion,
  parseDirty,
  readHealthVersion,
} from '../../../tools/build/identity.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')
const repoRoot = resolve(packageRoot, '../..')
const panelDist = join(repoRoot, 'apps', 'hub', 'panel', 'dist')
const webDist = join(repoRoot, 'apps', 'web', 'dist')
const engineRoot = join(repoRoot, 'packages', 'orchestration', 'engine')
const generated = join(packageRoot, 'src', 'embedded-assets.generated.mjs')
const entry = join(packageRoot, 'src', 'main.ts')
const checkOnly = process.argv.includes('--check')
const skipAssets = process.argv.includes('--skip-assets')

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
  arg('--outfile') ?? join('dist', 'package', target, `clara${executable}`)
)

const packageVersion = readPackageVersion()
const gitCommit = git(['rev-parse', '--short=8', 'HEAD'])
const identity = buildIdentity({
  packageVersion,
  // The binary embeds the panel and the web client, so they must be built
  // from the same commit. Read git directly instead of trusting an exported
  // CLARA_COMMIT; fall back to the environment only when there is no checkout.
  commit: gitCommit || process.env.CLARA_COMMIT?.trim() || 'dev',
  dirty: gitCommit
    ? Boolean(git(['status', '--porcelain']))
    : (parseDirty(process.env.CLARA_DIRTY) ?? false),
})
const version = identity.version
const assetEnv = { ...process.env, ...identity.env }

if (skipAssets) {
  requireIndex(panelDist, 'hub panel', 'pnpm --filter @clara/hub-panel build')
  requireIndex(webDist, 'web client', 'pnpm --filter @clara/web build')
  verifyAssets()
} else {
  buildPanel(assetEnv)
  buildWeb(assetEnv)
  verifyAssets()
}

const sources = [
  ...collect(panelDist, 'panel'),
  ...collect(webDist, 'web'),
  ...collect(join(engineRoot, 'std'), 'engine/std'),
  ...collect(join(engineRoot, 'default'), 'engine/default'),
]
if (sources.length === 0) fail('There are no assets to embed.')

const buildId = writeGenerated(sources)

console.log('Checking that the command bundles without runtime package imports...')
run(process.execPath, [join(here, 'check-bundle.mjs')], repoRoot)
if (checkOnly) {
  console.log('Asset check passed.')
  process.exit(0)
}

mkdirSync(dirname(outfile), { recursive: true })
const bun = process.env.BUN_BIN?.trim() || 'bun'
console.log(`Embedding ${sources.length} file(s) and compiling ${target}...`)
const metadata = buildMetadata(buildId)
console.log(`Version ${metadata.version} (${metadata.commit}, build ${metadata.buildId})`)
run(
  bun,
  [
    'build',
    '--compile',
    '--conditions=bun',
    `--target=${target}`,
    '--define',
    `process.env.CLARA_VERSION=${JSON.stringify(metadata.version)}`,
    '--define',
    `process.env.CLARA_COMMIT=${JSON.stringify(metadata.commit)}`,
    '--define',
    `process.env.CLARA_BUILD_ID=${JSON.stringify(metadata.buildId)}`,
    '--define',
    `process.env.CLARA_RELEASE_PUBLIC_KEY=${JSON.stringify(metadata.publicKey)}`,
    entry,
    '--outfile',
    outfile,
  ],
  repoRoot
)
console.log(`Clara binary: ${outfile}`)

function buildPanel(env) {
  runPnpm(['--filter', '@clara/hub-panel', 'build'], repoRoot, env)
  requireIndex(panelDist, 'hub panel', 'pnpm --filter @clara/hub-panel build')
}

function buildWeb(env) {
  runPnpm(['--filter', '@clara/web', 'build'], repoRoot, env)
  requireIndex(webDist, 'web client', 'pnpm --filter @clara/web build')
}

/**
 * The binary must never embed assets stamped by another build. `/healthz` is
 * the web canary: it is published by the same Vite build that emits the app,
 * so a mismatch means a cached or stale dist. The panel carries the same
 * version literal in its bundle but has no health endpoint, so scan for it.
 */
function verifyAssets() {
  const published = readHealthVersion(webDist)
  if (published !== version) {
    fail(
      `The embedded web client is ${published ?? 'missing a version'}, but this build is ${version}. ` +
        'Run `pnpm build:force` (or rebuild the web client) before packaging.'
    )
  }

  if (!bundleContainsVersion(panelDist, version)) {
    fail(
      `The embedded hub panel does not carry this build's version (${version}). ` +
        'Run `pnpm build:force` (or rebuild the hub panel) before packaging.'
    )
  }
}

function requireIndex(directory, label, command) {
  if (!existsSync(join(directory, 'index.html'))) {
    fail(`The ${label} build did not produce index.html. Run \`${command}\` first.`)
  }
}

function collect(directory, prefix) {
  if (!existsSync(directory)) return []
  return listFiles(directory).map((file) => ({
    file,
    name: `${prefix}/${relative(directory, file).split(sep).join('/')}`,
  }))
}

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

function listFiles(directory) {
  const entries = readdirSync(directory, { withFileTypes: true })
  return entries
    .flatMap((entry) => {
      const full = join(directory, entry.name)
      return entry.isDirectory() ? listFiles(full) : [full]
    })
    .sort()
}

function writeGenerated(entries) {
  const imports = []
  const assets = []
  let index = 0
  const hash = createHash('sha256')

  for (const { file, name } of entries) {
    const relativePath = relative(dirname(generated), file).split(sep).join('/')
    const specifier = relativePath.startsWith('.') ? relativePath : `./${relativePath}`
    hash.update(`${name}:`)
    hash.update(readFileSync(file))
    hash.update('\n')
    imports.push(`import a${index} from ${JSON.stringify(specifier)} with { type: 'file' }`)
    assets.push(`  ${JSON.stringify(name)}: a${index}`)
    index += 1
  }

  const buildId = hash.digest('hex').slice(0, 12)
  writeFileSync(
    generated,
    `${imports.join('\n')}\n\nexport const assets = {\n${assets.join(',\n')}\n}\n\nexport const buildId = ${JSON.stringify(buildId)}\n`
  )
  console.log(`Generated ${generated} (${buildId})`)
  return buildId
}

function buildMetadata(buildId) {
  return {
    version,
    commit: identity.dirty ? `${identity.commit}-dirty` : identity.commit,
    buildId,
    publicKey: process.env.CLARA_RELEASE_PUBLIC_KEY?.trim() || '',
  }
}

// The command channel owns its release version; the root manifest stays the
// repository/tooling version.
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

function run(command, args, cwd, env = process.env, options = {}) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env, ...options })
  if (result.error) fail(`${command} could not run: ${result.error.message}`)
  if (result.status !== 0) process.exit(result.status ?? 1)
}

/** Windows cannot spawn the pnpm .cmd shim without a shell. */
function runPnpm(args, cwd, env = process.env) {
  run('pnpm', args, cwd, env, { shell: process.platform === 'win32' })
}

function fail(message) {
  console.error(`clara binary: ${message}`)
  process.exit(1)
}

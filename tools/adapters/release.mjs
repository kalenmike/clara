#!/usr/bin/env node
// Dispatch the adapter release workflow for the latest commit on a branch.
//
//   node tools/adapters/release.mjs [--ref main] [--version <version>]
//     [--kinds all|opencode,claude,pi] [--repo <owner/repo>]
//     [--api-url https://api.github.com]
//     [--artifact-dir dist/adapter-registry] [--dry-run] [--no-wait]
//     [--deploy] [--allow-stale] [--force]
//
// Without --version the workflow uses its standard version:
//   <package version>-dev+<short commit>
//
// The script waits for the run, downloads the adapter-registry artifact, and
// checks it against the exact release tag. --deploy then regenerates the web
// registry from that tag and deploys it, so a release published mid-deploy can
// never split the manifest from its archives.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchLatestAdapterTag } from '../lib/releases.mjs'
import { ADAPTER_KINDS } from './lib/registry.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')
const args = parseArgs(process.argv.slice(2))
const workflow = 'adapter-releases.yml'
const artifactName = 'adapter-registry'
const ref = readString(args.ref, 'main')
const kinds = parseKinds(args.kinds)
const dryRun = Boolean(args['dry-run'])
const deploy = Boolean(args.deploy)
const allowStale = Boolean(args['allow-stale'])
const force = Boolean(args.force)
const wait = !args['no-wait']
const apiUrl = readString(
  args['api-url'],
  process.env.GITHUB_API_URL?.trim() || 'https://api.github.com'
).replace(/\/+$/, '')
const artifactDir = resolve(repoRoot, readString(args['artifact-dir'], 'dist/adapter-registry'))

if (deploy && dryRun) fail('--deploy cannot be combined with --dry-run')
if (deploy && kinds !== 'all') fail('--deploy needs --kinds all so the web registry stays complete')
const artifactRelation = relative(artifactDir, repoRoot)
if (!artifactRelation || (!artifactRelation.startsWith('..') && !isAbsolute(artifactRelation))) {
  fail('--artifact-dir cannot be the repository root or one of its parents.')
}

requireGh()
const repo = readString(args.repo, detectRepo())
const sha = resolveCommit(ref)
const packageVersion = packageVersionAt(sha)
const wantedVersion = args.version === undefined ? undefined : normalizeVersion(args.version)
const anticipatedVersion = wantedVersion ?? `${packageVersion}-dev+${sha.slice(0, 7)}`
const anticipatedTag = `adapters-v${anticipatedVersion}`

console.log(`Repository: ${repo}`)
console.log(`Ref:        ${ref}`)
console.log(`Commit:     ${sha.slice(0, 7)} (${sha})`)
console.log(`Version:    ${anticipatedVersion}`)
console.log(`Tag:        ${anticipatedTag}`)

if (!dryRun) {
  const existing = releaseFor(anticipatedTag)
  if (existing && existing.isDraft !== true && !force) {
    fail(`Release ${anticipatedTag} already exists. Pass --force to rebuild it.`)
  }
  if (existing?.isDraft) console.log(`Resuming existing draft release ${anticipatedTag}.`)
}

if (!args['no-wait']) {
  console.log('Dispatching the adapter release workflow...')
}
const startedAt = Date.now()
runGh([
  'workflow',
  'run',
  workflow,
  '--repo',
  repo,
  '--ref',
  ref,
  '-f',
  `kinds=${kinds}`,
  ...(wantedVersion ? ['-f', `version=${wantedVersion}`] : []),
  ...(dryRun ? ['-F', 'dry_run=true'] : []),
])

if (!wait) {
  console.log('Dispatched. Follow it with:')
  console.log(`  gh run list --repo ${repo} --workflow ${workflow} --limit 1`)
  process.exit(0)
}

const run = await waitForRun(sha, startedAt)
if (run.headSha !== sha) {
  console.log('')
  console.log(`The branch moved after preflight; the workflow ran ${run.headSha.slice(0, 7)}.`)
}
console.log(`Run:        ${run.url}`)

if (run.status !== 'completed') {
  runGh(['run', 'watch', String(run.databaseId), '--repo', repo, '--exit-status'], {
    inherit: true,
  })
}

const finished = ghJson([
  'run',
  'view',
  String(run.databaseId),
  '--repo',
  repo,
  '--json',
  'conclusion,headSha,status,url',
])
if (finished.status !== 'completed' || finished.conclusion !== 'success') {
  fail(
    `Workflow ${run.databaseId} finished with ${finished.conclusion ?? finished.status}. ` +
      `See ${finished.url ?? run.url}`
  )
}
if (finished.headSha !== sha) {
  console.log(`Workflow commit: ${finished.headSha.slice(0, 7)} (${finished.headSha})`)
}

rmSync(artifactDir, { recursive: true, force: true })
mkdirSync(artifactDir, { recursive: true })
console.log('Downloading the adapter registry artifact...')
runGh([
  'run',
  'download',
  String(run.databaseId),
  '--repo',
  repo,
  '--name',
  artifactName,
  '--dir',
  artifactDir,
])

const registryDir = findRegistryDir(artifactDir, kinds)
const version = registryVersion(registryDir, kinds)
if (wantedVersion && version !== wantedVersion) {
  fail(`The workflow published ${version}, not the requested ${wantedVersion}.`)
}
const tag = `adapters-v${version}`
const release = dryRun ? undefined : releaseFor(tag)
if (!dryRun) {
  if (!release) fail(`Workflow succeeded but release ${tag} was not found.`)
  if (release.isDraft === true) fail(`Release ${tag} is still a draft.`)
}

const check = [
  resolve(here, 'check-registry.mjs'),
  '--dir',
  registryDir,
  '--kind',
  kinds === 'all' ? ADAPTER_KINDS.join(',') : kinds,
  ...(dryRun ? ['--offline'] : ['--from-release', tag]),
]
runNode(check)

console.log('')
console.log(`Registry:   ${registryDir}`)
if (release) {
  console.log(`Release:    ${tag}`)
  console.log(`Release URL: ${release.url}`)
} else {
  console.log('Release:    dry run (no release was published)')
}

if (deploy) {
  if (!allowStale) await assertLatest(tag)
  console.log('')
  console.log(`Deploying the web registry from ${tag}...`)
  runNode([resolve(here, 'deploy.mjs'), '--tag', tag])
  console.log('Web registry deployed.')
} else if (!dryRun) {
  console.log('')
  console.log('Deploy the web registry with:')
  console.log(`  pnpm deploy:web:registry --tag ${tag}`)
} else {
  console.log('')
  console.log('Dry run: no release was published, so there is nothing to deploy.')
}

async function assertLatest(tag) {
  let latest
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      latest = await fetchLatestAdapterTag({ repo, apiUrl, token: githubToken() })
    } catch (cause) {
      if (attempt === 2) fail(`Could not verify the latest adapter release: ${message(cause)}`)
      await sleep(2_000)
      continue
    }
    if (latest === tag) return
    if (attempt < 2) await sleep(2_000)
  }
  fail(
    `Release ${tag} is no longer the latest published adapter release (${latest}). ` +
      'Rerun the release or pass --allow-stale.'
  )
}

function githubToken() {
  const configured = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim()
  if (configured) return configured
  return ghText(['auth', 'token'])
}

function requireGh() {
  const result = spawnSync('gh', ['auth', 'status'], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error) fail(`gh is required to dispatch the release: ${result.error.message}`)
  if (result.status !== 0) {
    fail(`gh is not authenticated. Run \`gh auth login\`.\n${(result.stderr ?? '').trim()}`)
  }
}

function detectRepo() {
  const configured = process.env.GITHUB_REPOSITORY?.trim()
  if (configured) return configured
  return ghText(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'])
}

function resolveCommit(value) {
  return ghText([
    'api',
    `repos/${repo}/commits?sha=${encodeURIComponent(value)}&per_page=1`,
    '--jq',
    '.[0].sha',
  ])
}

function packageVersionAt(commit) {
  const text = ghText([
    'api',
    '-H',
    'Accept: application/vnd.github.raw',
    `repos/${repo}/contents/package.json?ref=${commit}`,
  ])
  try {
    const value = JSON.parse(text)
    if (typeof value.version !== 'string' || !value.version) {
      fail(`package.json at ${commit.slice(0, 7)} has no version.`)
    }
    return value.version
  } catch (cause) {
    fail(`Could not read package.json at ${commit.slice(0, 7)}: ${message(cause)}`)
  }
}

function releaseFor(tag) {
  const result = spawnSync(
    'gh',
    ['release', 'view', tag, '--repo', repo, '--json', 'isDraft,tagName,url'],
    { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  )
  if (result.error) fail(`gh could not run: ${result.error.message}`)
  if (result.status === 0) {
    try {
      return JSON.parse(result.stdout)
    } catch (cause) {
      fail(`Could not read release ${tag}: ${message(cause)}`)
    }
  }
  if (/not found|HTTP 404/i.test(result.stderr ?? '')) return undefined
  fail(`Could not check release ${tag}.\n${(result.stderr ?? '').trim()}`)
}

async function waitForRun(commit, since) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const runs = ghJson([
      'run',
      'list',
      '--repo',
      repo,
      '--workflow',
      workflow,
      '--event',
      'workflow_dispatch',
      '--limit',
      '20',
      '--json',
      'conclusion,createdAt,databaseId,headSha,status,url',
    ])
    if (Array.isArray(runs)) {
      const recent = runs.filter((entry) => Date.parse(entry.createdAt) >= since - 5_000)
      const match = recent.find((entry) => entry.headSha === commit) ?? recent[0]
      if (match) return match
    }
    await sleep(3_000)
  }
  fail(`Could not find the dispatched ${workflow} run.`)
}

function findRegistryDir(directory, requested) {
  const list = requested === 'all' ? ADAPTER_KINDS : requested.split(',')
  const candidates = [directory, join(directory, 'apps', 'web', 'public', 'adapters')]
  for (const candidate of candidates) {
    if (list.every((kind) => existsSync(join(candidate, kind, 'manifest.json')))) return candidate
  }
  fail(`The ${artifactName} artifact has no adapter manifests under ${directory}.`)
}

function registryVersion(directory, requested) {
  const list = requested === 'all' ? ADAPTER_KINDS : requested.split(',')
  const versions = new Set()
  for (const kind of list) {
    const path = join(directory, kind, 'manifest.json')
    if (!existsSync(path)) fail(`Missing ${path}.`)
    let manifest
    try {
      manifest = JSON.parse(readFileSync(path, 'utf8'))
    } catch (cause) {
      fail(`${path} is not valid JSON: ${message(cause)}`)
    }
    if (typeof manifest.version !== 'string' || !manifest.version) {
      fail(`${path} has no version.`)
    }
    versions.add(manifest.version)
  }
  if (versions.size !== 1) {
    fail(`The adapter manifests disagree on the version: ${[...versions].join(', ')}`)
  }
  return [...versions][0]
}

function runNode(scriptArgs) {
  const result = spawnSync(process.execPath, scriptArgs, {
    cwd: repoRoot,
    stdio: 'inherit',
    env: process.env,
  })
  if (result.error) fail(`${process.execPath} could not run: ${result.error.message}`)
  if (result.status !== 0) process.exit(result.status ?? 1)
}

function ghText(ghArgs) {
  return gh(ghArgs).stdout
}

function ghJson(ghArgs) {
  const text = ghText(ghArgs)
  try {
    return JSON.parse(text)
  } catch (cause) {
    fail(`gh returned invalid JSON: ${message(cause)}`)
  }
}

function runGh(ghArgs, options = {}) {
  const result = spawnSync('gh', ghArgs, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: options.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  })
  if (result.error) fail(`gh could not run: ${result.error.message}`)
  if (result.status !== 0) {
    const detail = options.inherit ? '' : `\n${(result.stderr ?? '').trim()}`
    fail(`gh ${ghArgs.join(' ')} failed.${detail}`)
  }
  return result
}

function gh(ghArgs) {
  const result = spawnSync('gh', ghArgs, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error) fail(`gh could not run: ${result.error.message}`)
  if (result.status !== 0) {
    fail(`gh ${ghArgs.join(' ')} failed.\n${(result.stderr ?? '').trim()}`)
  }
  return { stdout: (result.stdout ?? '').trim(), stderr: (result.stderr ?? '').trim() }
}

function parseKinds(value) {
  if (value === undefined || value === true || value === 'all') return 'all'
  const list = String(value)
    .split(',')
    .map((kind) => kind.trim())
    .filter(Boolean)
  if (list.length === 0) fail('--kinds needs all or a comma list.')
  for (const kind of list) {
    if (!ADAPTER_KINDS.includes(kind)) fail(`Unknown adapter kind: ${kind}`)
  }
  return list.join(',')
}

function normalizeVersion(value) {
  const version = String(value).replace(/^v/, '').trim()
  if (!version || /[^0-9A-Za-z._+-]/.test(version)) {
    fail('Invalid version: use letters, digits, dot, underscore, plus, or dash.')
  }
  return version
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

function readString(value, fallback) {
  if (value === undefined) return fallback
  if (value === true) fail('A value is required for this flag')
  const text = String(value).trim()
  if (!text) fail('A non-empty value is required for this flag')
  return text
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function message(cause) {
  return cause instanceof Error ? cause.message : String(cause)
}

function fail(value) {
  console.error(`adapters: ${value}`)
  process.exit(1)
}

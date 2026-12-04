#!/usr/bin/env node
// Dispatch the adapter release workflow for the latest commit on a branch.
//
//   node tools/adapters/release.mjs [--ref main] [--version <version>]
//     [--kinds all|opencode,claude,pi] [--repo <owner/repo>]
//     [--dry-run] [--no-wait] [--force] [--registry]
//
// Without --version the workflow uses its standard version:
//   <package version>-dev+<short commit>
//
// The workflow uploads adapter archives to a `adapters-v*` GitHub release and
// then calls `.github/workflows/registry-releases.yml` with the exact tag. This
// script waits for the release, verifies it, and points at the registry run.
// Pass --registry to dispatch an explicit registry rebuild as well (useful to
// retry a failed registry deployment after the release has already finished).

import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')
const args = parseArgs(process.argv.slice(2))
const workflow = 'adapter-releases.yml'
const registryWorkflow = 'registry-releases.yml'
const ADAPTER_KINDS = ['opencode', 'claude', 'pi']
const ref = readString(args.ref, 'main')
const kinds = parseKinds(args.kinds)
const dryRun = Boolean(args['dry-run'])
const force = Boolean(args.force)
const wait = !args['no-wait']
const deployRegistry = Boolean(args.registry)

if (args.help) {
  console.log(`Dispatch a Clara adapter release.

  node tools/adapters/release.mjs [--ref main] [--version <version>]
    [--kinds all|opencode,claude,pi] [--repo <owner/repo>]
    [--dry-run] [--no-wait] [--force] [--registry]
`)
  process.exit(0)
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

if (wait) console.log('Dispatching the adapter release workflow...')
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

const run = await waitForRun(workflow, sha, startedAt)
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

if (dryRun) {
  console.log('')
  console.log('Dry run: no release or registry deployment was published.')
  process.exit(0)
}

const release = releaseFor(anticipatedTag)
if (!release) fail(`Workflow succeeded but release ${anticipatedTag} was not found.`)
if (release.isDraft === true) fail(`Release ${anticipatedTag} is still a draft.`)

console.log('')
console.log(`Release:     ${anticipatedTag}`)
console.log(`Release URL: ${release.url}`)

if (deployRegistry) {
  const registryStarted = Date.now()
  console.log('')
  console.log('Dispatching an explicit registry rebuild...')
  runGh([
    'workflow',
    'run',
    registryWorkflow,
    '--repo',
    repo,
    '--ref',
    ref,
    '-f',
    'cli_tag=latest',
    '-f',
    'desktop_tag=latest',
    '-f',
    `adapter_tag=${anticipatedTag}`,
  ])
  const registryRun = await waitForRun(registryWorkflow, sha, registryStarted)
  if (registryRun.status !== 'completed') {
    runGh(['run', 'watch', String(registryRun.databaseId), '--repo', repo, '--exit-status'], {
      inherit: true,
    })
  }
  const registryFinished = ghJson([
    'run',
    'view',
    String(registryRun.databaseId),
    '--repo',
    repo,
    '--json',
    'conclusion,status,url',
  ])
  if (registryFinished.status !== 'completed' || registryFinished.conclusion !== 'success') {
    fail(
      `Registry workflow ${registryRun.databaseId} finished with ` +
        `${registryFinished.conclusion ?? registryFinished.status}. ` +
        `See ${registryFinished.url ?? registryRun.url}`
    )
  }
  console.log(`Registry:    ${registryFinished.url ?? registryRun.url}`)
  console.log('Registry rebuilt and deployed.')
} else {
  console.log('')
  console.log(
    `The adapter-releases workflow calls ${registryWorkflow} with adapter_tag=${anticipatedTag}.`
  )
  console.log('Follow the registry deployment with:')
  console.log(`  gh run list --repo ${repo} --workflow ${registryWorkflow} --limit 1`)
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

async function waitForRun(name, commit, since) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const runs = ghJson([
      'run',
      'list',
      '--repo',
      repo,
      '--workflow',
      name,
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
  fail(`Could not find the dispatched ${name} run.`)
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

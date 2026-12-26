#!/usr/bin/env node
// Dispatch per-kind adapter release workflows for the latest commit on a branch.
//
//   pnpm task release adapters [--ref main]
//     [--kind opencode|claude|pi|antigravity|codex | --kinds all|opencode,claude,pi,antigravity,codex]
//     [--version <version>] [--repo <owner/repo>]
//     [--dry-run] [--no-wait] [--force] [--registry]
//
// Every adapter publishes independently under `adapter-<kind>-v<version>`. The
// version defaults to `<apps/adapters/<kind>/package.json version>-dev+<sha>`,
// so a standalone run cannot accidentally publish a stable release. The release
// task passes an exact bumped version, which is only valid with one kind.
//
// Each dispatch waits for the workflow and verifies the release before the next
// kind starts, so matching the run is unambiguous. Pass --no-wait to dispatch
// every selected kind without waiting. Pass --registry to dispatch
// `.github/workflows/registry-releases.yml` explicitly; releases no longer
// trigger the registry workflow automatically.

import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')
const args = parseArgs(process.argv.slice(2))
const workflow = 'adapter-releases.yml'
const registryWorkflow = 'registry-releases.yml'
const ADAPTER_KINDS = ['opencode', 'claude', 'pi', 'antigravity', 'codex']

if (args.help) {
  console.log(`Dispatch Clara adapter releases.

  pnpm task release adapters [--ref main]
    [--kind opencode|claude|pi|antigravity|codex | --kinds all|opencode,claude,pi,antigravity,codex]
    [--version <version>] [--repo <owner/repo>]
    [--dry-run] [--no-wait] [--force] [--registry]

Each selected kind publishes one GitHub release under its own tag:
  adapter-opencode-v<version>
  adapter-claude-v<version>
  adapter-pi-v<version>
  adapter-antigravity-v<version>
  adapter-codex-v<version>

Without --version each kind uses
  <apps/adapters/<kind>/package.json version>-dev+<short commit>
so a standalone run publishes a dev version. Pass --version with exactly one
kind to publish that exact version; the release task always does this after
bumping the adapter package.
`)
  process.exit(0)
}

const ref = readString(args.ref, 'main')
const selectedKinds = parseKinds(args)
const wantedVersion = args.version === undefined ? undefined : normalizeVersion(args.version)
const dryRun = Boolean(args['dry-run'])
const force = Boolean(args.force)
const wait = !args['no-wait']
const deployRegistry = Boolean(args.registry)

requireGh()
const repo = readString(args.repo, detectRepo())
const sha = resolveCommit(ref)

if (wantedVersion && selectedKinds.length !== 1) {
  fail('--version requires exactly one kind; pass --kind <kind>.')
}

const plans = selectedKinds.map((kind) => {
  const packageVersion = packageVersionAt(sha, kind)
  const version = wantedVersion ?? `${packageVersion}-dev+${sha.slice(0, 7)}`
  return { kind, version, tag: `adapter-${kind}-v${version}` }
})

console.log(`Repository: ${repo}`)
console.log(`Ref:        ${ref}`)
console.log(`Commit:     ${sha.slice(0, 7)} (${sha})`)
console.log(`Kinds:      ${plans.map((plan) => plan.kind).join(', ')}`)

if (!dryRun) {
  for (const plan of plans) {
    const existing = releaseFor(plan.tag)
    if (existing && existing.isDraft !== true && !force) {
      fail(`Release ${plan.tag} already exists. Pass --force to rebuild it.`)
    }
    if (existing?.isDraft) console.log(`Resuming existing draft release ${plan.tag}.`)
  }
}

const published = []
for (const plan of plans) {
  console.log('')
  console.log(`${plan.kind}: ${plan.version} -> ${plan.tag}`)
  console.log('Dispatching the adapter release workflow...')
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
    `kind=${plan.kind}`,
    '-f',
    `version=${plan.version}`,
    ...(dryRun ? ['-F', 'dry_run=true'] : []),
  ])

  if (!wait) {
    console.log(`Dispatched ${plan.tag}. Follow it with:`)
    console.log(`  gh run list --repo ${repo} --workflow ${workflow} --limit 1`)
    continue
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
    console.log(`Dry run: ${plan.tag} built without publishing a release.`)
    continue
  }

  const release = releaseFor(plan.tag)
  if (!release) fail(`Workflow succeeded but release ${plan.tag} was not found.`)
  if (release.isDraft === true) fail(`Release ${plan.tag} is still a draft.`)
  published.push({ plan, release })
}

if (!wait) process.exit(0)

if (dryRun) {
  console.log('')
  console.log('Dry run: no releases were published.')
  process.exit(0)
}

console.log('')
console.log('Published adapter releases:')
for (const { plan, release } of published) {
  console.log(`  ${plan.tag}`)
  console.log(`    ${release.url}`)
}

if (deployRegistry) {
  const registryStarted = Date.now()
  console.log('')
  console.log('Dispatching an explicit registry rebuild...')
  // After T9 the registry discovers every per-kind adapter tag. Until then,
  // registry-releases.yml reads its optional adapter_tag input, which defaults
  // to latest, so no tag is passed here.
  runGh(['workflow', 'run', registryWorkflow, '--repo', repo, '--ref', ref])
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
  console.log('The release publishes artifacts only; the registry was not rebuilt.')
  console.log('Build and deploy it locally with `pnpm build:registry`,')
  console.log('`pnpm check:registry`, and `pnpm task deploy registry`, or pass --registry')
  console.log('to dispatch the registry workflow.')
  console.log(`Registry adapter tags: ${plans.map((plan) => plan.tag).join(', ')}`)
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

function packageVersionAt(commit, kind) {
  const path = `apps/adapters/${kind}/package.json`
  const text = ghText([
    'api',
    '-H',
    'Accept: application/vnd.github.raw',
    `repos/${repo}/contents/${path}?ref=${commit}`,
  ])
  try {
    const value = JSON.parse(text)
    if (typeof value.version !== 'string' || !value.version) {
      fail(`${path} at ${commit.slice(0, 7)} has no version.`)
    }
    return value.version
  } catch (cause) {
    fail(`Could not read ${path} at ${commit.slice(0, 7)}: ${message(cause)}`)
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

function parseKinds(input) {
  if (input.kind !== undefined && input.kinds !== undefined) {
    fail('Pass either --kind or --kinds, not both.')
  }
  if (input.kind !== undefined) {
    if (input.kind === true) fail('A value is required for --kind')
    const kind = String(input.kind).trim()
    if (!ADAPTER_KINDS.includes(kind)) fail(`Unknown adapter kind: ${kind}`)
    return [kind]
  }
  const value = input.kinds
  if (value === undefined || value === true || value === 'all') return [...ADAPTER_KINDS]
  const list = String(value)
    .split(',')
    .map((kind) => kind.trim())
    .filter(Boolean)
  if (list.length === 0) fail('--kinds needs all or a comma list.')
  for (const kind of list) {
    if (!ADAPTER_KINDS.includes(kind)) fail(`Unknown adapter kind: ${kind}`)
  }
  return [...new Set(list)]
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

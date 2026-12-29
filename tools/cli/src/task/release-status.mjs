// `pnpm task release status`: published artifacts versus main.

import { parseArgs } from 'node:util'
import { artifactInputPaths } from '../lib/release-paths.mjs'
import { readChannelVersion, releaseTarget } from '../lib/release-sources.mjs'
import {
  DEFAULT_REGISTRY_URL,
  RELEASE_ARTIFACT_IDS,
  checkRegistry,
  evaluateArtifact,
  fetchPublishedReleases,
  normalizeRepo,
  parseGitHubRepo,
  readArtifactChanges,
  renderReleaseStatus,
  resolveCompareRef,
  resolveGitHubToken,
  resolveTagCommit,
  selectLatestRelease,
  summarize,
} from '../lib/release-status.mjs'
import { fail, root } from '../lib/router.mjs'
import { git, gitOutput } from '../lib/worktree.mjs'

async function runReleaseStatus(args) {
  const values = parseStatusArgs(args)
  const repo = values.repo ? normalizeRepo(values.repo) : detectRepo()
  const offline = values.offline

  const releases = offline
    ? gitOutput(['tag', '--list'], root)
        .split(/\r?\n/)
        .map((tag) => tag.trim())
        .filter(Boolean)
        .map((tag) => ({ tag }))
    : await fetchPublishedReleases({ repo, token: resolveGitHubToken() })

  const { ref, commit, warnings } = resolveCompareRef(root, values.ref, { offline })

  const artifacts = RELEASE_ARTIFACT_IDS.map((id) => {
    const target = releaseTarget(id)
    const localVersion = readChannelVersion(root, id)
    const latest = selectLatestRelease(id, releases) ?? null
    const tagCommit = latest ? resolveTagCommit(root, latest.tag, { offline }) : undefined
    const changes = tagCommit
      ? readArtifactChanges(root, tagCommit, commit, artifactInputPaths(root, id))
      : { commits: 0, files: [], recent: [] }
    const evaluation = evaluateArtifact({
      id,
      localVersion,
      latest,
      tagCommit,
      changes,
    })

    return {
      id,
      label: target.label,
      tagPrefix: target.tagPrefix,
      localVersion,
      latest,
      changes,
      ...evaluation,
    }
  })

  const registry = await resolveRegistryStatus(values, artifacts)
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    repository: repo,
    ref,
    compareCommit: commit,
    head: gitOutput(['rev-parse', '--short', commit], root).trim(),
    releasesSource: offline ? 'local-tags' : 'github',
    warnings,
    artifacts,
    registry,
    summary: summarize(artifacts),
  }

  if (values.json) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(renderReleaseStatus(report, { verbose: values.verbose }))
  }

  return {
    code: values.check && statusIsPending(report) ? 1 : 0,
    notes: !values.json,
  }
}

function parseStatusArgs(args) {
  let parsed
  try {
    parsed = parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        json: { type: 'boolean', default: false },
        offline: { type: 'boolean', default: false },
        verbose: { type: 'boolean', default: false },
        check: { type: 'boolean', default: false },
        ref: { type: 'string' },
        repo: { type: 'string' },
        registry: { type: 'string' },
        'no-registry': { type: 'boolean', default: false },
      },
    })
  } catch (error) {
    fail(`release status: ${error instanceof Error ? error.message : String(error)}`, 2)
  }

  const values = parsed.values
  if (values.registry && values['no-registry']) {
    fail('release status: pass either --registry or --no-registry, not both.', 2)
  }
  if (parsed.positionals.length > 0) {
    fail(`release status: unexpected argument "${parsed.positionals[0]}".`, 2)
  }

  return { ...values, ref: values.ref ?? 'origin/main' }
}

function detectRepo() {
  const result = git(['remote', 'get-url', 'origin'], root, { allowFailure: true })
  if (!result.ok) {
    fail('Could not read the origin remote. Pass --repo <owner/repo>.')
  }
  const repo = parseGitHubRepo(result.stdout)
  if (!repo) {
    fail(`Could not derive a GitHub repository from origin (${result.stdout.trim()}).`)
  }
  return repo
}

async function resolveRegistryStatus(values, artifacts) {
  if (values.offline) {
    return {
      url: null,
      state: 'skipped',
      reason: '--offline',
      missing: [],
      errors: [],
    }
  }
  if (values['no-registry']) {
    return {
      url: null,
      state: 'skipped',
      reason: '--no-registry',
      missing: [],
      errors: [],
    }
  }

  return checkRegistry({
    artifacts,
    registryUrl: values.registry ?? DEFAULT_REGISTRY_URL,
  })
}

export function statusIsPending(report) {
  return (
    report.artifacts.some(
      (artifact) => artifact.state === 'release-required' || artifact.state === 'not-released'
    ) || report.registry?.state === 'deploy-required'
  )
}

export const releaseStatusCommand = {
  name: 'status',
  group: 'Inspect',
  summary: 'Compare published releases with main and report pending releases',
  usage:
    '[--json] [--offline] [--verbose] [--check] [--ref <ref>] [--repo <owner/repo>] [--registry <url>|--no-registry]',
  options: [
    { flags: '--json', description: 'print machine-readable JSON' },
    {
      flags: '--offline',
      description: 'use local git tags instead of GitHub and skip the registry check',
    },
    { flags: '--verbose', description: 'list changed files and recent commits' },
    {
      flags: '--check',
      description: 'exit 1 when a release or registry deploy is pending',
    },
    { flags: '--ref <ref>', description: 'compare against this ref (default origin/main)' },
    { flags: '--repo <owner/repo>', description: 'GitHub repository (default from origin)' },
    { flags: '--registry <url>', description: `registry source (default ${DEFAULT_REGISTRY_URL})` },
    { flags: '--no-registry', description: 'skip the registry deploy check' },
  ],
  examples: [
    'pnpm task release status',
    'pnpm task release status --verbose',
    'pnpm task release status --json --check',
    'pnpm task release status --offline',
  ],
  notes: [
    'Reads published GitHub releases; set GITHUB_TOKEN or GH_TOKEN for a private repository, or authenticate gh.',
    'Only shipped changes under an artifact’s build inputs count; docs and tests do not force a release.',
    'The registry check reads package manifests without verifying signatures; it only reports whether released versions are listed.',
  ],
  run: runReleaseStatus,
}

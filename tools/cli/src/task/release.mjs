// Bump, commit, tag, and push the client release channels.
//
// `cli`, `desktop`, and `tui` share one flow: bump the channel manifest, update
// the files that carry its version, commit, tag, and push `main` before the tag.
// `adapters` stays a passthrough to the adapter workflow dispatcher.

import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import {
  bumpVersion,
  compareVersions,
  isBumpLevel,
  normalizeVersion,
} from '../lib/release-version.mjs'
import {
  cargoPackageName,
  channelVersionFiles,
  formatTag,
  readChannelVersion,
  releaseTarget,
  setCargoLockPackageVersion,
  setCargoPackageVersion,
  setManifestVersion,
} from '../lib/release-sources.mjs'
import { fail, root, runNode } from '../lib/router.mjs'
import { git, gitOutput } from '../lib/worktree.mjs'

const REGISTRY_WORKFLOW = 'registry-releases.yml'
const DEFAULT_MODEL_CO_AUTHOR = 'DeepSeek V4.1 Flash <flash-v41@deepseek.ai>'

const notes = [
  'Releases publish artifacts only; the registry is no longer rebuilt automatically.',
  'Pass `--registry` to wait for the release and dispatch `registry-releases.yml`; it is opt-in.',
  'Build and deploy the registry locally with `pnpm build:registry`, `pnpm check:registry`, and `pnpm task deploy registry`.',
  '`adapters` dispatches its existing release workflow; `cli`, `desktop`, and `tui` bump, commit, tag, and push.',
]

const CHANNEL_SUMMARIES = {
  cli: 'Tag and push a packaged-command release; CI builds every platform',
  desktop: 'Tag and push a desktop release; CI builds every platform',
  tui: 'Tag and push a terminal-client release; CI builds every platform',
}

const CHANNEL_EXAMPLES = {
  cli: [
    'pnpm task release cli patch',
    'pnpm task release cli --version 1.0.0 --dry-run',
    'pnpm task release cli minor --registry',
  ],
  desktop: [
    'pnpm task release desktop minor',
    'pnpm task release desktop patch --dry-run',
    'pnpm task release desktop minor --registry',
  ],
  tui: [
    'pnpm task release tui major',
    'pnpm task release tui patch --dry-run',
    'pnpm task release tui minor --registry',
  ],
}

const CHANNEL_NOTES = {
  cli: [
    'Bumps `apps/cli/package.json`, then pushes `v<version>`, which triggers `.github/workflows/package-releases.yml`.',
    'The root package.json is the repository/tooling version, not the command release source.',
  ],
  desktop: [
    'Bumps `apps/desktop/package.json`, `apps/desktop/src-tauri/tauri.conf.json`, and `apps/desktop/src-tauri/Cargo.toml` together.',
    'Pushes `desktop-v<version>`, which triggers `.github/workflows/desktop-releases.yml`.',
    'This task does not build installers locally; use `pnpm task desktop package` for this platform.',
  ],
  tui: [
    'Bumps `apps/tui/package.json`, then pushes `tui-v<version>`, which triggers `.github/workflows/tui-releases.yml`.',
    'Publish the terminal release before rebuilding a full registry, which requires the `tui` interface.',
  ],
}

function releaseAdapters(args) {
  return runNode(join(root, 'tools/adapters/release.mjs'), args)
}

function parseChannelArgs(args, id) {
  let parsed
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        version: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        'no-wait': { type: 'boolean', default: false },
        registry: { type: 'boolean', default: false },
      },
    })
  } catch (error) {
    fail(`${id}: ${error instanceof Error ? error.message : String(error)}`, 2)
  }

  const { values, positionals } = parsed
  const hasExact = values.version !== undefined
  if (hasExact && positionals.length > 0) {
    fail(`${id}: pass either a bump level or --version, not both.`, 2)
  }
  if (!hasExact && positionals.length === 0) {
    fail(`${id}: pass major, minor, or patch, or --version <semver>.`, 2)
  }
  if (positionals.length > 1) {
    fail(`${id}: pass one bump level (major, minor, or patch).`, 2)
  }
  if (!hasExact && !isBumpLevel(positionals[0])) {
    fail(`${id}: invalid bump level "${positionals[0]}"; use major, minor, or patch.`, 2)
  }

  return {
    level: hasExact ? undefined : positionals[0],
    exact: hasExact ? values.version : undefined,
    dryRun: values['dry-run'],
    noWait: values['no-wait'],
    registry: values.registry,
  }
}

function resolveNextVersion(id, current, options) {
  let next
  try {
    next = options.level ? bumpVersion(current, options.level) : normalizeVersion(options.exact)
  } catch (error) {
    fail(`${id}: ${error instanceof Error ? error.message : String(error)}`, 2)
  }

  let order
  try {
    order = compareVersions(next, current)
  } catch (error) {
    fail(`${id}: ${error instanceof Error ? error.message : String(error)}`, 2)
  }
  if (order <= 0) {
    fail(`Next version ${next} must be greater than current ${current}.`, 2)
  }
  return next
}

async function releaseChannel(id, args) {
  const options = parseChannelArgs(args, id)
  const target = releaseTarget(id)

  let current
  try {
    current = readChannelVersion(root, id)
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }

  const next = resolveNextVersion(id, current, options)
  const tag = formatTag(id, next)
  const commitMessage = buildCommitMessage(id, target.label, current, next)
  const updates = planVersionFiles(id, next)
  const waitForRelease = !options.noWait || options.registry

  console.log(`Channel:  ${id}`)
  console.log(`Current:  ${current}`)
  console.log(`Version:  ${next}`)
  console.log(`Tag:      ${tag}`)
  console.log(`Workflow: ${target.workflow}`)

  if (options.dryRun) {
    printDryRunChecks(tag)
    printPlan({
      target,
      current,
      next,
      tag,
      updates,
      commitMessage,
      wait: waitForRelease,
      registry: options.registry,
    })
    return 0
  }

  requireReleasePreflight(tag)
  if (waitForRelease) requireGh()

  writeVersionFiles(updates)
  const commit = commitRelease({ target, next, tag, updates, commitMessage })
  const pushedAt = Date.now()

  pushMain()
  pushTag(tag)
  console.log('')
  console.log(`Pushed ${commit.slice(0, 7)} and ${tag}.`)

  if (!waitForRelease) {
    console.log(`--no-wait: not watching ${target.workflow}.`)
    console.log(`Follow with: gh run list --workflow ${target.workflow} --event push --limit 1`)
    return 0
  }

  await waitForWorkflow({
    workflow: target.workflow,
    commit,
    since: pushedAt,
    event: 'push',
  })

  if (options.registry) {
    await dispatchRegistry(commit)
  } else {
    console.log('')
    console.log('The release publishes artifacts only; the registry was not rebuilt.')
    console.log('Pass --registry to wait for the release and dispatch the registry workflow.')
  }
  return 0
}

function planVersionFiles(id, version) {
  try {
    const sources = channelVersionFiles(root, id).map((file) => ({
      file,
      path: relative(root, file).split(sep).join('/'),
      before: readFileSync(file, 'utf8'),
    }))
    const cargoToml = sources.find((source) => basename(source.file) === 'Cargo.toml')
    const crateName = cargoToml ? cargoPackageName(cargoToml.before) : undefined

    return sources.map((source) => {
      let after
      if (basename(source.file) === 'Cargo.toml') {
        after = setCargoPackageVersion(source.before, version)
      } else if (basename(source.file) === 'Cargo.lock') {
        if (!crateName) {
          throw new Error(`Cannot update ${source.path} without a Cargo.toml package name.`)
        }
        after = setCargoLockPackageVersion(source.before, crateName, version)
      } else {
        after = setManifestVersion(source.before, version)
      }
      return { ...source, after }
    })
  } catch (error) {
    fail(`Could not prepare the version updates: ${error instanceof Error ? error.message : error}`)
  }
}

function printVersionFiles(updates, current, next) {
  console.log('')
  console.log('Version files:')
  for (const update of updates) {
    console.log(`  ${update.path}: ${current} -> ${next}`)
  }
}

function buildCommitMessage(id, label, current, next) {
  const model = process.env.CLARA_RELEASE_MODEL_CO_AUTHOR?.trim() || DEFAULT_MODEL_CO_AUTHOR
  return [
    `chore(release): ${id} ${next}`,
    '',
    `Bump ${label} from ${current} to ${next}.`,
    '',
    'Co-authored-by: OpenCode <noreply@opencode.ai>',
    `Co-authored-by: ${model}`,
  ].join('\n')
}

function printDryRunChecks(tag) {
  const branch = gitOutput(['rev-parse', '--abbrev-ref', 'HEAD'], root).trim()
  const dirty = gitOutput(['status', '--porcelain'], root).trim() !== ''

  console.log('')
  console.log(`Branch:   ${branch}`)
  if (branch !== 'main') {
    console.log('Warning: a real release requires the main branch.')
  }
  console.log(`Working tree: ${dirty ? 'dirty' : 'clean'}`)
  if (dirty) {
    console.log('Warning: a real release requires a clean working tree.')
  }
  console.log('Dry run: skipped origin/main fetch, upstream sync, remote tag, and gh checks.')
  if (localTagExists(tag)) {
    console.log(`Warning: tag ${tag} already exists locally; a real release would refuse.`)
  } else {
    console.log(`Local tag: ${tag} does not exist.`)
  }
}

function printPlan({ target, current, next, tag, updates, commitMessage, wait, registry }) {
  printVersionFiles(updates, current, next)
  console.log('')
  console.log('Commit message:')
  for (const line of commitMessage.split('\n')) {
    console.log(`  ${line}`)
  }
  console.log('')
  console.log('Would run:')
  console.log(`  git tag -a ${tag} -m "${target.label} ${next}"`)
  console.log('  git push origin main')
  console.log(`  git push origin ${tag}`)
  if (wait) {
    console.log(`  gh run list --workflow ${target.workflow} --event push --limit 20 --json ...`)
    console.log('  gh run watch <run-id> --exit-status')
  }
  if (registry) {
    console.log(`  gh workflow run ${REGISTRY_WORKFLOW}`)
    console.log('  gh run watch <registry-run-id> --exit-status')
  } else if (!wait) {
    console.log('  # --no-wait: stop after pushing the tag')
  }
}

function requireReleasePreflight(tag) {
  const status = gitOutput(['status', '--porcelain'], root).trim()
  if (status) {
    fail(`The working tree is dirty. Commit or stash changes before releasing.\n\n${status}`)
  }

  const branch = gitOutput(['rev-parse', '--abbrev-ref', 'HEAD'], root).trim()
  if (branch !== 'main') {
    fail(`Releases must run from main; the current branch is ${branch}.`)
  }

  const fetched = git(['fetch', 'origin', 'main'], root, { allowFailure: true })
  if (!fetched.ok) {
    fail(`Could not fetch origin/main.\n${(fetched.stderr ?? '').trim()}`)
  }

  const head = gitOutput(['rev-parse', 'HEAD'], root).trim()
  const originMain = gitOutput(['rev-parse', 'origin/main'], root).trim()
  if (head !== originMain) {
    fail(
      `HEAD ${head.slice(0, 7)} is not equal to origin/main ${originMain.slice(0, 7)}. ` +
        'Pull or push before releasing.'
    )
  }

  if (localTagExists(tag)) {
    fail(`Tag ${tag} already exists locally. Delete it or choose another version.`)
  }

  const remote = git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], root, {
    allowFailure: true,
  })
  if (!remote.ok) {
    fail(`Could not check the remote tag ${tag}.\n${(remote.stderr ?? '').trim()}`)
  }
  if (remote.stdout.trim()) {
    fail(`Tag ${tag} already exists on origin. Choose another version.`)
  }
}

function localTagExists(tag) {
  return git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`], root, {
    allowFailure: true,
  }).ok
}

function writeVersionFiles(updates) {
  for (const update of updates) {
    writeFileSync(update.file, update.after)
  }
}

function commitRelease({ target, next, tag, updates, commitMessage }) {
  const paths = updates.map((update) => update.path)
  const staged = git(['add', '--', ...paths], root, { allowFailure: true })
  if (!staged.ok) {
    process.stderr.write(staged.stderr)
    fail(`Could not stage the version files: ${paths.join(', ')}.`)
  }

  const committed = git(['commit', '-m', commitMessage], root, { allowFailure: true })
  if (!committed.ok) {
    process.stderr.write(committed.stderr)
    fail('Could not commit the release version bump.')
  }
  const commit = gitOutput(['rev-parse', 'HEAD'], root).trim()

  const tagged = git(['tag', '-a', tag, '-m', `${target.label} ${next}`], root, {
    allowFailure: true,
  })
  if (!tagged.ok) {
    process.stderr.write(tagged.stderr)
    fail(`Created ${commit.slice(0, 7)}, but could not create tag ${tag}.`)
  }
  console.log(`Committed ${commit.slice(0, 7)} and created ${tag}.`)
  return commit
}

function pushMain() {
  const pushed = git(['push', 'origin', 'main'], root, { allowFailure: true })
  if (!pushed.ok) {
    process.stderr.write(pushed.stderr)
    fail(
      'Could not push main. The release commit and tag are local; inspect and push them manually.'
    )
  }
}

function pushTag(tag) {
  const pushed = git(['push', 'origin', tag], root, { allowFailure: true })
  if (!pushed.ok) {
    process.stderr.write(pushed.stderr)
    fail(
      `Could not push ${tag}. The release commit is pushed and the tag is local; push it manually.`
    )
  }
}

function requireGh() {
  const result = spawnSync('gh', ['auth', 'status'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error) {
    fail(`gh is required to watch the release: ${result.error.message}`)
  }
  if (result.status !== 0) {
    fail(`gh is not authenticated. Run \`gh auth login\`.\n${(result.stderr ?? '').trim()}`)
  }
}

async function dispatchRegistry(commit) {
  const startedAt = Date.now()
  console.log('')
  console.log('Dispatching registry-releases.yml...')
  gh(['workflow', 'run', REGISTRY_WORKFLOW, '--ref', 'main'])
  const run = await waitForWorkflow({
    workflow: REGISTRY_WORKFLOW,
    commit,
    since: startedAt,
    event: 'workflow_dispatch',
  })
  console.log(`Registry:   ${run.url ?? run.databaseId}`)
  console.log('Registry rebuilt and deployed.')
}

async function waitForWorkflow({ workflow, commit, since, event }) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const runs = ghJson([
      'run',
      'list',
      '--workflow',
      workflow,
      '--event',
      event,
      '--limit',
      '20',
      '--json',
      'databaseId,status,conclusion,headSha,createdAt,url',
    ])
    const match = Array.isArray(runs)
      ? runs.find(
          (entry) => entry.headSha === commit && Date.parse(entry.createdAt) >= since - 5_000
        )
      : undefined
    if (match) {
      console.log(`Run:        ${match.url ?? match.databaseId}`)
      if (match.status !== 'completed') {
        const watched = gh(['run', 'watch', String(match.databaseId), '--exit-status'], {
          inherit: true,
          allowFailure: true,
        })
        if (watched.status !== 0) {
          const failed = runView(match.databaseId, match.url)
          fail(`Workflow ${match.databaseId} failed. See ${failed.url ?? match.url}`)
        }
      }

      const finished = runView(match.databaseId, match.url)
      if (finished.status !== 'completed' || finished.conclusion !== 'success') {
        fail(
          `Workflow ${match.databaseId} finished with ` +
            `${finished.conclusion ?? finished.status}. See ${finished.url ?? match.url}`
        )
      }
      console.log(`Workflow:   ${finished.url ?? match.url}`)
      return finished
    }
    await delay(3_000)
  }
  fail(`Could not find the ${workflow} run for ${commit.slice(0, 7)}.`)
}

function runView(id, fallbackUrl) {
  const result = gh(['run', 'view', String(id), '--json', 'status,conclusion,url,headSha'])
  try {
    return JSON.parse(result.stdout)
  } catch (error) {
    fail(
      `Could not read workflow ${id}: ${error instanceof Error ? error.message : error}. ` +
        `See ${fallbackUrl ?? id}`
    )
  }
}

function ghJson(args) {
  const text = gh(args).stdout
  try {
    return JSON.parse(text)
  } catch (error) {
    fail(`gh returned invalid JSON: ${error instanceof Error ? error.message : error}`)
  }
}

function gh(args, { inherit = false, allowFailure = false } = {}) {
  const result = spawnSync('gh', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  })
  if (result.error) {
    fail(`gh could not run: ${result.error.message}`)
  }
  if (result.status !== 0 && !allowFailure) {
    fail(`gh ${args.join(' ')} failed.\n${(result.stderr ?? '').trim()}`)
  }
  return result
}

function channelCommand(id) {
  return {
    name: id,
    summary: CHANNEL_SUMMARIES[id],
    usage: '(major|minor|patch | --version <semver>) [--dry-run] [--no-wait] [--registry]',
    options: [
      {
        flags: '--version <semver>',
        description: 'Release an exact version instead of bumping',
      },
      { flags: '--dry-run', description: 'Print the version, commit, tag, and workflow plan' },
      { flags: '--no-wait', description: 'Push without watching the release workflow' },
      {
        flags: '--registry',
        description: 'Wait for the release, then dispatch registry-releases.yml',
      },
    ],
    examples: CHANNEL_EXAMPLES[id],
    notes: CHANNEL_NOTES[id],
    run: (args) => releaseChannel(id, args),
  }
}

const releaseCommand = {
  name: 'release',
  group: 'Release',
  summary: 'Bump and publish adapter, desktop, terminal, or packaged-command releases.',
  notes,
  examples: [
    'pnpm task release adapters',
    'pnpm task release cli patch',
    'pnpm task release desktop minor --dry-run',
    'pnpm task release tui major',
    'pnpm task release cli --version 1.0.0 --registry',
  ],
  commands: [
    {
      name: 'adapters',
      summary: 'Dispatch the adapter release workflow for all platforms',
      usage:
        '[--ref <ref>] [--version <version>] [--kinds <list>] [--repo <owner/repo>] [--dry-run] [--no-wait] [--force] [--registry]',
      options: [
        { flags: '--ref <ref>', description: 'Git ref to release (default main)' },
        { flags: '--version <version>', description: 'Override the workflow version' },
        { flags: '--kinds <list>', description: 'all or opencode,claude,pi' },
        { flags: '--repo <owner/repo>', description: 'GitHub repository' },
        { flags: '--dry-run', description: 'Build the archives without publishing a release' },
        { flags: '--no-wait', description: 'Dispatch without waiting for the workflow' },
        { flags: '--force', description: 'Rebuild an existing release tag' },
        { flags: '--registry', description: 'Dispatch the registry workflow explicitly' },
      ],
      examples: [
        'pnpm task release adapters',
        'pnpm task release adapters --kinds opencode',
        'pnpm task release adapters --dry-run',
      ],
      notes: [
        'The registry is no longer rebuilt automatically; pass `--registry` to dispatch it explicitly.',
      ],
      run: releaseAdapters,
    },
    channelCommand('desktop'),
    channelCommand('tui'),
    channelCommand('cli'),
  ],
}

export { releaseCommand }

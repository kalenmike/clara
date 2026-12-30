// Bump, commit, tag, and push the release channels.
//
// `cli`, `desktop`, and `tui` own their package manifests. `adapters` bumps the
// selected adapter packages, commits once, tags each kind, and dispatches the
// adapter workflow per kind. `all` does every channel in one commit and tag set.
// `registry` re-dispatches the registry workflow without a release.

import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import {
  bumpVersion,
  compareVersions,
  isBumpLevel,
  normalizeVersion,
} from '../lib/release-version.mjs'
import {
  assessSharedChanges,
  sharedAssessmentLines,
  sharedDecision,
} from '../lib/release-shared.mjs'
import {
  ADAPTER_KINDS,
  CLIENT_CHANNELS,
  cargoPackageName,
  channelVersionFiles,
  formatTag,
  readChannelVersion,
  releaseTarget,
  setCargoLockPackageVersion,
  setCargoPackageVersion,
  setManifestVersion,
} from '../lib/release-sources.mjs'
import { fail, root, runNode, runPnpm } from '../lib/router.mjs'
import { git, gitOutput } from '../lib/worktree.mjs'
import { releaseStatusCommand } from './release-status.mjs'
import { releaseTestCommand } from './release-test.mjs'

const ADAPTER_SCRIPT = join(root, 'tools/adapters/release.mjs')
const REGISTRY_WORKFLOW = 'registry-releases.yml'
const DEFAULT_MODEL_CO_AUTHOR = 'DeepSeek V4.1 Flash <flash-v41@deepseek.ai>'
const HOST_SMOKE_COMMAND = 'pnpm --filter @clara/cli run smoke --strict'
const ALL_TARGET_IDS = [...CLIENT_CHANNELS, ...ADAPTER_KINDS]

const notes = [
  'Releases publish artifacts only; the registry is no longer rebuilt automatically.',
  'Pass `--registry` to dispatch `registry-releases.yml` after the release; it is opt-in.',
  'Build and deploy the registry locally with `pnpm build:registry`, `pnpm check:registry`, and `pnpm task deploy registry`.',
  '`adapters` bumps, commits, tags, and dispatches each selected adapter workflow; `all` releases every channel in one commit.',
  'Run `pnpm task release status` to compare published releases with main before bumping.',
  'Use `pnpm task release test` to build host-platform test releases into the signed local dev store, and `pnpm task registry` to serve it.',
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
    'Builds and smokes the packaged command on this machine before it commits or tags; `--skip-smoke` bypasses that.',
  ],
  desktop: [
    'Bumps `apps/desktop/package.json`, `apps/desktop/src-tauri/tauri.conf.json`, `apps/desktop/src-tauri/Cargo.toml`, and `apps/desktop/src-tauri/Cargo.lock` together.',
    'Pushes `desktop-v<version>`, which triggers `.github/workflows/desktop-releases.yml`.',
    'This task does not build installers locally; use `pnpm task desktop package` for this platform.',
  ],
  tui: [
    'Bumps `apps/tui/package.json`, then pushes `tui-v<version>`, which triggers `.github/workflows/tui-releases.yml`.',
    'Publish the terminal release before rebuilding a full registry, which requires the `tui` interface.',
  ],
}

const ADAPTER_NOTES = [
  'Bumps each selected `apps/adapters/<kind>/package.json`, commits once, creates one `adapter-<kind>-v<version>` tag per kind, then dispatches `adapter-releases.yml` per kind.',
  'Pass one adapter name (opencode, claude, pi, antigravity, or codex) before the bump to release only that adapter.',
  'Without a bump or `--version`, the command passes through to `tools/adapters/release.mjs` for a dev dispatch.',
  'Shared adapter code changes can expand a subset selected with `--kind` or `--kinds`; pass `--yes` or `--shared=all`, or `--shared=selected` to keep the subset. A named adapter keeps only that adapter unless `--yes` or `--shared=all` is passed.',
  'The registry is opt-in: pass `--registry` to dispatch `registry-releases.yml` after every adapter succeeds.',
]

function releaseAdapters(args) {
  return runNode(ADAPTER_SCRIPT, args)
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
        'skip-smoke': { type: 'boolean', default: false },
      },
    })
  } catch (error) {
    fail(`${id}: ${error instanceof Error ? error.message : String(error)}`, 2)
  }

  const { values, positionals } = parsed
  if (values['skip-smoke'] && id !== 'cli') {
    fail(`${id}: --skip-smoke only applies to the cli and all releases.`, 2)
  }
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
    skipSmoke: values['skip-smoke'],
  }
}

function parseAdaptersArgs(args) {
  let parsed
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        version: { type: 'string' },
        kinds: { type: 'string' },
        kind: { type: 'string' },
        yes: { type: 'boolean', default: false },
        shared: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        'no-wait': { type: 'boolean', default: false },
        registry: { type: 'boolean', default: false },
        force: { type: 'boolean', default: false },
        ref: { type: 'string' },
        repo: { type: 'string' },
      },
    })
  } catch (error) {
    fail(`adapters: ${error instanceof Error ? error.message : String(error)}`, 2)
  }

  const { values, positionals } = parsed
  let adapter
  let level
  if (positionals.length > 0) {
    const [first, second, ...rest] = positionals
    if (ADAPTER_KINDS.includes(first)) {
      adapter = first
      if (second !== undefined && !isBumpLevel(second)) {
        fail(`adapters: invalid bump level "${second}"; use major, minor, or patch.`, 2)
      }
      level = second
      if (rest.length > 0) {
        fail('adapters: pass one adapter name and one bump level.', 2)
      }
    } else if (isBumpLevel(first)) {
      if (second !== undefined) {
        fail('adapters: pass the adapter name before the bump level.', 2)
      }
      level = first
    } else {
      fail(
        `adapters: invalid argument "${first}"; pass an adapter kind (${ADAPTER_KINDS.join(', ')}) or a bump level (major, minor, or patch).`,
        2
      )
    }
  }

  const hasBump = level !== undefined
  const hasExact = values.version !== undefined
  if (hasBump && hasExact) {
    fail('adapters: pass either a bump level or --version, not both.', 2)
  }
  if (values.shared !== undefined && values.shared !== 'all' && values.shared !== 'selected') {
    fail('adapters: --shared must be all or selected.', 2)
  }
  if (values.yes && values.shared === 'selected') {
    fail('adapters: pass either --yes or --shared=selected, not both.', 2)
  }

  const mode = hasBump || hasExact ? 'release' : 'passthrough'
  if (mode === 'passthrough' && (values.yes || values.shared !== undefined)) {
    fail('adapters: --yes and --shared require a bump or --version.', 2)
  }

  if (values.kind !== undefined && values.kinds !== undefined) {
    fail('adapters: pass either --kind or --kinds, not both.', 2)
  }
  if (adapter !== undefined && (values.kind !== undefined || values.kinds !== undefined)) {
    fail('adapters: pass the adapter name either positionally or with --kind/--kinds, not both.', 2)
  }

  let kinds
  let kindArgs
  if (adapter !== undefined) {
    kinds = [adapter]
    kindArgs = ['--kind', adapter]
  } else if (values.kind !== undefined) {
    kinds = parseAdapterKinds(values.kind, '--kind')
    kindArgs = ['--kind', values.kind]
  } else if (values.kinds !== undefined) {
    kinds = parseAdapterKinds(values.kinds, '--kinds')
    kindArgs = ['--kinds', values.kinds]
  } else {
    kinds = [...ADAPTER_KINDS]
    kindArgs = []
  }

  const passthroughArgs = [...kindArgs]
  if (values.ref !== undefined) passthroughArgs.push('--ref', values.ref)
  if (values.repo !== undefined) passthroughArgs.push('--repo', values.repo)
  if (values['dry-run']) passthroughArgs.push('--dry-run')
  if (values['no-wait']) passthroughArgs.push('--no-wait')
  if (values.force) passthroughArgs.push('--force')
  if (values.registry) passthroughArgs.push('--registry')

  return {
    mode,
    passthroughArgs,
    level,
    exact: hasExact ? values.version : undefined,
    kinds,
    singleAdapter: adapter !== undefined,
    yes: values.yes,
    shared: values.shared,
    dryRun: values['dry-run'],
    noWait: values['no-wait'],
    registry: values.registry,
    force: values.force,
    ref: values.ref,
    repo: values.repo,
  }
}

function parseAdapterKinds(value, option) {
  const list =
    value === 'all'
      ? [...ADAPTER_KINDS]
      : value
          .split(',')
          .map((kind) => kind.trim())
          .filter(Boolean)
  if (list.length === 0) {
    fail(`adapters: ${option} needs all or a comma list of kinds.`, 2)
  }
  const unknown = list.filter((kind) => !ADAPTER_KINDS.includes(kind))
  if (unknown.length > 0) {
    fail(`adapters: unknown adapter kind "${unknown[0]}"; use ${ADAPTER_KINDS.join(', ')}.`, 2)
  }
  return [...new Set(list)]
}

function parseAllArgs(args) {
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
        'skip-smoke': { type: 'boolean', default: false },
      },
    })
  } catch (error) {
    fail(`all: ${error instanceof Error ? error.message : String(error)}`, 2)
  }

  const { values, positionals } = parsed
  if (values.version !== undefined) {
    fail('all: --version is not supported; pass major, minor, or patch.', 2)
  }
  if (positionals.length === 0) {
    fail('all: pass major, minor, or patch.', 2)
  }
  if (positionals.length > 1) {
    fail('all: pass one bump level (major, minor, or patch).', 2)
  }
  if (!isBumpLevel(positionals[0])) {
    fail(`all: invalid bump level "${positionals[0]}"; use major, minor, or patch.`, 2)
  }

  return {
    level: positionals[0],
    dryRun: values['dry-run'],
    noWait: values['no-wait'],
    registry: values.registry,
    skipSmoke: values['skip-smoke'],
  }
}

function parseRegistryArgs(args) {
  let parsed
  try {
    parsed = parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        'dry-run': { type: 'boolean', default: false },
        'no-wait': { type: 'boolean', default: false },
      },
    })
  } catch (error) {
    fail(`registry: ${error instanceof Error ? error.message : String(error)}`, 2)
  }
  return { dryRun: parsed.values['dry-run'], noWait: parsed.values['no-wait'] }
}

function readVersion(id) {
  try {
    return readChannelVersion(root, id)
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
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

function buildPlan(id, current, next) {
  return {
    id,
    target: releaseTarget(id),
    current,
    next,
    tag: formatTag(id, next),
    updates: planVersionFiles(id, current, next),
  }
}

function planVersionFiles(id, current, next) {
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
        after = setCargoPackageVersion(source.before, next)
      } else if (basename(source.file) === 'Cargo.lock') {
        if (!crateName) {
          throw new Error(`Cannot update ${source.path} without a Cargo.toml package name.`)
        }
        after = setCargoLockPackageVersion(source.before, crateName, next)
      } else {
        after = setManifestVersion(source.before, next)
      }
      return { ...source, current, next, after }
    })
  } catch (error) {
    fail(`Could not prepare the version updates: ${error instanceof Error ? error.message : error}`)
  }
}

async function releaseChannel(id, args) {
  const options = parseChannelArgs(args, id)
  const current = readVersion(id)
  const next = resolveNextVersion(id, current, options)
  const plan = buildPlan(id, current, next)
  const commitMessage = buildChannelCommitMessage(plan)
  const waitForRelease = !options.noWait || options.registry

  console.log(`Channel:  ${id}`)
  console.log(`Current:  ${current}`)
  console.log(`Version:  ${next}`)
  console.log(`Tag:      ${plan.tag}`)
  console.log(`Workflow: ${plan.target.workflow}`)

  if (options.dryRun) {
    printDryRunChecks([plan.tag])
    printChannelPlan({ plan, commitMessage, wait: waitForRelease, registry: options.registry })
    return 0
  }

  requireReleasePreflight([plan.tag])
  if (waitForRelease) requireGh()
  if (id === 'cli') requireHostSmoke(options)

  const commit = commitPlans([plan], commitMessage)
  const pushedAt = Date.now()
  pushMain()
  pushTags([plan.tag])
  console.log('')
  console.log(`Pushed ${commit.slice(0, 7)} and ${plan.tag}.`)

  if (!waitForRelease) {
    console.log(`--no-wait: not watching ${plan.target.workflow}.`)
    console.log(
      `Follow with: gh run list --workflow ${plan.target.workflow} --event push --limit 1`
    )
    return 0
  }

  await waitForWorkflow({
    workflow: plan.target.workflow,
    commit,
    since: pushedAt,
    event: 'push',
  })

  if (options.registry) {
    await dispatchRegistry(commit)
  } else {
    printRegistryOptIn()
  }
  return 0
}

async function releaseAdapterCommand(options) {
  if (options.mode === 'passthrough') {
    if (options.dryRun) {
      printAdapterPassthrough(options.passthroughArgs)
      return 0
    }
    return releaseAdapters(options.passthroughArgs)
  }

  if (options.ref !== undefined && options.ref !== 'main') {
    fail('adapters: bump releases push main; use --ref main or omit it.', 2)
  }
  if (options.exact && options.kinds.length !== 1) {
    fail('adapters: --version requires exactly one kind; pass --kinds <kind>.', 2)
  }

  const shared = options.shared ?? (options.singleAdapter ? 'selected' : undefined)
  const gate = await applySharedGate(options.kinds, { ...options, shared })
  const kinds = gate.kinds
  if (options.exact && kinds.length !== 1) {
    fail(
      'adapters: --version requires exactly one kind; shared changes expanded the selection. ' +
        'Pass --shared=selected to keep one kind.',
      2
    )
  }

  const plans = kinds.map((kind) => {
    const current = readVersion(kind)
    const next = resolveNextVersion(kind, current, options)
    return buildPlan(kind, current, next)
  })
  const commitMessage = buildAdapterCommitMessage(plans)
  const tags = plans.map((plan) => plan.tag)
  const waitForRelease = !options.noWait || options.registry

  console.log(`Channel:  adapters`)
  console.log(`Kinds:    ${kinds.join(', ')}`)
  printTargets(plans)

  if (options.dryRun) {
    printDryRunChecks(tags)
    printMultiPlan({
      plans,
      commitMessage,
      wait: waitForRelease,
      registry: options.registry,
      adapterPlans: plans,
      adapterWait: waitForRelease,
      force: options.force,
      ref: 'main',
      repo: options.repo,
      sharedWarning: gate.warning,
    })
    return 0
  }

  requireReleasePreflight(tags)
  requireGh()

  const commit = commitPlans(plans, commitMessage)
  pushMain()
  pushTags(tags)
  console.log('')
  console.log(`Pushed ${commit.slice(0, 7)} and ${tags.join(', ')}.`)

  const remaining = plans.map((plan) => `adapter ${plan.tag}`)
  if (options.registry) remaining.push(REGISTRY_WORKFLOW)
  let registryStarted = false
  try {
    for (const plan of plans) {
      dispatchAdapterPlan(plan, {
        wait: waitForRelease,
        force: options.force,
        ref: 'main',
        repo: options.repo,
      })
      remaining.shift()
    }
    if (options.registry) {
      registryStarted = true
      await dispatchRegistry(commit)
      remaining.shift()
    }
  } catch (error) {
    failAfterPublish(error, {
      commit,
      tags,
      remaining,
      registryRequested: options.registry,
      registryStarted,
    })
  }

  if (gate.warning) printSharedWarningSummary(gate.warning)
  if (!waitForRelease) {
    console.log('--no-wait: adapter workflows were dispatched without waiting.')
  }
  if (!options.registry) printRegistryOptIn()
  return 0
}

async function releaseAll(args) {
  const options = parseAllArgs(args)
  const plans = ALL_TARGET_IDS.map((id) => {
    const current = readVersion(id)
    const next = resolveNextVersion(id, current, { level: options.level })
    return buildPlan(id, current, next)
  })
  const tags = plans.map((plan) => plan.tag)
  const commitMessage = buildAllCommitMessage(plans)
  const waitForRelease = !options.noWait || options.registry
  const clientPlans = plans.filter((plan) => CLIENT_CHANNELS.includes(plan.id))
  const adapterPlans = plans.filter((plan) => ADAPTER_KINDS.includes(plan.id))

  console.log(`Channel:  all`)
  console.log(`Level:    ${options.level}`)
  printTargets(plans)

  if (options.dryRun) {
    printDryRunChecks(tags)
    printMultiPlan({
      plans,
      commitMessage,
      wait: waitForRelease,
      registry: options.registry,
      adapterPlans,
      adapterWait: waitForRelease,
      force: false,
      ref: 'main',
      sharedWarning: undefined,
    })
    return 0
  }

  requireReleasePreflight(tags)
  requireGh()
  requireHostSmoke(options)

  const commit = commitPlans(plans, commitMessage)
  const pushedAt = Date.now()
  pushMain()
  pushTags(tags)
  console.log('')
  console.log(`Pushed ${commit.slice(0, 7)} and ${tags.join(', ')}.`)

  const remaining = []
  if (waitForRelease) {
    for (const plan of clientPlans) remaining.push(`workflow ${plan.target.workflow}`)
  }
  for (const plan of adapterPlans) remaining.push(`adapter ${plan.tag}`)
  if (options.registry) remaining.push(REGISTRY_WORKFLOW)

  let registryStarted = false
  try {
    if (waitForRelease) {
      for (const plan of clientPlans) {
        await waitForWorkflow({
          workflow: plan.target.workflow,
          commit,
          since: pushedAt,
          event: 'push',
        })
        remaining.shift()
      }
    }
    for (const plan of adapterPlans) {
      dispatchAdapterPlan(plan, {
        wait: waitForRelease,
        force: false,
        ref: 'main',
      })
      remaining.shift()
    }
    if (options.registry) {
      registryStarted = true
      await dispatchRegistry(commit)
      remaining.shift()
    }
  } catch (error) {
    failAfterPublish(error, {
      commit,
      tags,
      remaining,
      registryRequested: options.registry,
      registryStarted,
    })
  }

  if (!waitForRelease) {
    console.log('--no-wait: tag workflows and adapter workflows were not watched.')
  }
  if (!options.registry) printRegistryOptIn()
  return 0
}

async function releaseRegistry(args) {
  const options = parseRegistryArgs(args)
  console.log(`Workflow: ${REGISTRY_WORKFLOW}`)

  if (options.dryRun) {
    console.log('')
    console.log('Would run:')
    console.log(`  gh workflow run ${REGISTRY_WORKFLOW} --ref main`)
    if (options.noWait) {
      console.log('  # --no-wait: dispatch without watching')
    } else {
      console.log('  gh run watch <run-id> --exit-status')
    }
    return 0
  }

  requireGh()
  const commit = gitOutput(['rev-parse', 'HEAD'], root).trim()
  if (options.noWait) {
    startRegistry()
    console.log('')
    console.log(`Dispatched ${REGISTRY_WORKFLOW} (--no-wait).`)
    console.log(
      `Follow with: gh run list --workflow ${REGISTRY_WORKFLOW} --event workflow_dispatch --limit 1`
    )
    return 0
  }

  await dispatchRegistry(commit)
  return 0
}

async function applySharedGate(selectedKinds, options) {
  const assessment = assessSharedChanges(root, selectedKinds)
  const decision = sharedDecision(assessment, selectedKinds, options, ADAPTER_KINDS)
  if (decision.action === 'continue') return { kinds: selectedKinds }

  printSharedAssessment(assessment)
  const hint =
    'Pass --yes (or --shared=all) to release all three adapters, or --shared=selected to keep this subset.'

  if (decision.action === 'expand') {
    console.log('')
    console.log('Shared adapter code changed; releasing all three adapters.')
    return { kinds: [...ADAPTER_KINDS] }
  }

  if (decision.action === 'selected') {
    console.log('')
    console.log(`Warning: ${decision.warning}`)
    return { kinds: selectedKinds, warning: decision.warning }
  }

  if (options.dryRun) {
    console.log('')
    console.log(`Dry run: ${hint}`)
    if (!isInteractive()) {
      fail(`Shared adapter code changed since ${formatBaselines(assessment)}. ${hint}`, 1)
    }
    return {
      kinds: selectedKinds,
      warning: `Shared adapter code changed; dry run kept only ${selectedKinds.join(', ')}.`,
    }
  }

  if (isInteractive()) {
    const answer = await promptReleaseAll()
    if (answer === 'y' || answer === 'yes') {
      console.log('Expanding to all three adapters.')
      return { kinds: [...ADAPTER_KINDS] }
    }
    fail('Release aborted. Re-run with --yes or --shared=selected when ready.', 1)
  }

  fail(`Shared adapter code changed since ${formatBaselines(assessment)}. ${hint}`, 1)
}

function printSharedAssessment(assessment) {
  console.log('')
  console.log('Shared adapter code changed since the last adapter release:')
  for (const [kind, baseline] of Object.entries(assessment.baselines)) {
    console.log(`  ${kind}: ${baseline}`)
  }
  for (const line of sharedAssessmentLines(assessment)) console.log(line)
}

function formatBaselines(assessment) {
  const entries = Object.entries(assessment.baselines)
  return entries.length > 0
    ? entries.map(([kind, baseline]) => `${kind} (${baseline})`).join(', ')
    : 'the last adapter release'
}

function printSharedWarningSummary(warning) {
  console.log('')
  console.log(`Warning: ${warning}`)
}

function isInteractive() {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY)
}

async function promptReleaseAll() {
  const readline = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = await readline.question('Release all three adapters instead? [y/N] ')
    return answer.trim().toLowerCase()
  } finally {
    readline.close()
  }
}

function buildChannelCommitMessage(plan) {
  return withTrailers(`chore(release): ${plan.id} ${plan.next}`, [
    `Bump ${plan.target.label} from ${plan.current} to ${plan.next}.`,
  ])
}

function buildAdapterCommitMessage(plans) {
  if (plans.length === 1) {
    const plan = plans[0]
    return withTrailers(`chore(release): ${plan.id} adapter ${plan.next}`, [
      `Bump ${plan.target.label} from ${plan.current} to ${plan.next}.`,
    ])
  }
  return withTrailers('chore(release): adapters', [
    'Bump adapter versions:',
    ...plans.map((plan) => `- ${plan.id}: ${plan.current} -> ${plan.next}`),
  ])
}

function buildAllCommitMessage(plans) {
  return withTrailers('chore(release): all', [
    'Bump all release targets:',
    ...plans.map((plan) => `- ${plan.id}: ${plan.current} -> ${plan.next}`),
  ])
}

function withTrailers(subject, bodyLines) {
  const model = process.env.CLARA_RELEASE_MODEL_CO_AUTHOR?.trim() || DEFAULT_MODEL_CO_AUTHOR
  return [
    subject,
    '',
    ...bodyLines,
    '',
    'Co-authored-by: OpenCode <noreply@opencode.ai>',
    `Co-authored-by: ${model}`,
  ].join('\n')
}

function printTargets(plans) {
  console.log('')
  console.log('Targets:')
  for (const plan of plans) {
    console.log(`  ${plan.id.padEnd(8)} ${plan.current} -> ${plan.next}  ${plan.tag}`)
  }
}

function printVersionFiles(updates) {
  console.log('')
  console.log('Version files:')
  for (const update of updates) {
    console.log(`  ${update.path}: ${update.current} -> ${update.next}`)
  }
}

function printDryRunChecks(tags) {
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
  for (const tag of tags) {
    if (localTagExists(tag)) {
      console.log(`Warning: tag ${tag} already exists locally; a real release would refuse.`)
    } else {
      console.log(`Local tag: ${tag} does not exist.`)
    }
  }
}

function printChannelPlan({ plan, commitMessage, wait, registry }) {
  printVersionFiles(plan.updates)
  printCommitMessage(commitMessage)
  console.log('')
  console.log('Would run:')
  if (plan.id === 'cli') console.log(`  ${HOST_SMOKE_COMMAND}`)
  console.log(`  git tag -a ${plan.tag} -m "${plan.target.label} ${plan.next}"`)
  console.log('  git push origin main')
  console.log(`  git push origin ${plan.tag}`)
  if (wait) {
    console.log(
      `  gh run list --workflow ${plan.target.workflow} --event push --limit 20 --json ...`
    )
    console.log('  gh run watch <run-id> --exit-status')
  }
  if (registry) {
    console.log(`  gh workflow run ${REGISTRY_WORKFLOW}`)
    console.log('  gh run watch <registry-run-id> --exit-status')
  } else if (!wait) {
    console.log('  # --no-wait: stop after pushing the tag')
  }
}

function printMultiPlan({
  plans,
  commitMessage,
  wait,
  registry,
  adapterPlans,
  adapterWait,
  force,
  ref,
  repo,
  sharedWarning,
}) {
  printVersionFiles(plans.flatMap((plan) => plan.updates))
  if (sharedWarning) {
    console.log('')
    console.log(`Warning: ${sharedWarning}`)
  }
  printCommitMessage(commitMessage)
  console.log('')
  console.log('Would run:')
  if (plans.some((plan) => plan.id === 'cli')) console.log(`  ${HOST_SMOKE_COMMAND}`)
  for (const plan of plans) {
    console.log(`  git tag -a ${plan.tag} -m "${plan.target.label} ${plan.next}"`)
  }
  console.log('  git push origin main')
  for (const plan of plans) {
    console.log(`  git push origin ${plan.tag}`)
  }
  if (wait) {
    for (const plan of plans.filter((candidate) => CLIENT_CHANNELS.includes(candidate.id))) {
      console.log(
        `  gh run list --workflow ${plan.target.workflow} --event push --limit 20 --json ...`
      )
      console.log('  gh run watch <run-id> --exit-status')
    }
  }
  for (const plan of adapterPlans) {
    console.log(
      `  node tools/adapters/release.mjs ${adapterDispatchArgs(plan, {
        wait: adapterWait,
        force,
        ref,
        repo,
      }).join(' ')}`
    )
  }
  if (registry) {
    console.log(`  gh workflow run ${REGISTRY_WORKFLOW}`)
    console.log('  gh run watch <registry-run-id> --exit-status')
  } else if (!wait) {
    console.log('  # --no-wait: stop after dispatching the adapters')
  }
}

function printCommitMessage(commitMessage) {
  console.log('')
  console.log('Commit message:')
  for (const line of commitMessage.split('\n')) {
    console.log(`  ${line}`)
  }
}

function printAdapterPassthrough(args) {
  console.log('Would run:')
  console.log(`  node tools/adapters/release.mjs ${args.join(' ')}`)
  console.log('')
  console.log('No workflow was dispatched (dry run).')
}

function requireReleasePreflight(tagArg) {
  const tags = Array.isArray(tagArg) ? tagArg : [tagArg]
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

  for (const tag of tags) {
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
}

/**
 * Build and smoke the packaged command on this machine before anything is
 * committed or tagged. A tag that fails the same check in CI publishes nothing
 * and still has to be replaced by a new version.
 */
function requireHostSmoke({ skipSmoke }) {
  if (skipSmoke) {
    console.log('--skip-smoke: not running the packaged-command smoke test before tagging.')
    return
  }
  console.log('')
  console.log('Running the packaged-command smoke test before tagging...')
  const status = runPnpm(['--filter', '@clara/cli', 'run', 'smoke', '--strict'])
  if (status !== 0) {
    fail(
      'The packaged-command smoke test failed; nothing was committed, tagged, or pushed. ' +
        'Fix it, or pass --skip-smoke to release anyway.'
    )
  }
  const dirty = gitOutput(['status', '--porcelain'], root).trim()
  if (dirty) {
    fail(`The smoke test left the working tree dirty; nothing was tagged.\n\n${dirty}`)
  }
}

function localTagExists(tag) {
  return git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`], root, {
    allowFailure: true,
  }).ok
}

function commitPlans(plans, commitMessage) {
  const updates = plans.flatMap((plan) => plan.updates)
  for (const update of updates) {
    writeFileSync(update.file, update.after)
  }

  const paths = [...new Set(updates.map((update) => update.path))]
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

  for (const plan of plans) {
    const tagged = git(['tag', '-a', plan.tag, '-m', `${plan.target.label} ${plan.next}`], root, {
      allowFailure: true,
    })
    if (!tagged.ok) {
      process.stderr.write(tagged.stderr)
      fail(`Created ${commit.slice(0, 7)}, but could not create tag ${plan.tag}.`)
    }
  }
  console.log(
    `Committed ${commit.slice(0, 7)} and created ${plans.map((plan) => plan.tag).join(', ')}.`
  )
  return commit
}

function pushMain() {
  const pushed = git(['push', 'origin', 'main'], root, { allowFailure: true })
  if (!pushed.ok) {
    process.stderr.write(pushed.stderr)
    fail(
      'Could not push main. The release commit and tags are local; inspect and push them manually.'
    )
  }
}

function pushTags(tags) {
  for (const tag of tags) {
    const pushed = git(['push', 'origin', tag], root, { allowFailure: true })
    if (!pushed.ok) {
      process.stderr.write(pushed.stderr)
      fail(
        `Could not push ${tag}. The release commit is pushed and the tag is local; push it manually.`
      )
    }
  }
}

function adapterDispatchArgs(plan, { wait, force, ref, repo }) {
  const args = ['--kind', plan.id, '--version', plan.next, '--ref', ref]
  if (repo) args.push('--repo', repo)
  if (!wait) args.push('--no-wait')
  if (force) args.push('--force')
  return args
}

function adapterRecoveryCommand(plan, { ref, repo }) {
  const args = ['--kind', plan.id, '--version', plan.next, '--ref', ref]
  if (repo) args.push('--repo', repo)
  args.push('--force')
  return `node tools/adapters/release.mjs ${args.join(' ')}`
}

function dispatchAdapterPlan(plan, options) {
  console.log('')
  console.log(`Dispatching ${plan.id} adapter ${plan.next}...`)
  const code = runNode(ADAPTER_SCRIPT, adapterDispatchArgs(plan, options))
  if (code !== 0) {
    fail(
      `The ${plan.id} adapter workflow failed for ${plan.tag}.\n` +
        `Recover with:\n  ${adapterRecoveryCommand(plan, options)}`
    )
  }
}

function failAfterPublish(error, { commit, tags, remaining, registryRequested, registryStarted }) {
  const message = error instanceof Error ? error.message : String(error)
  fail(
    `${message}\n\n` +
      `Published commit ${commit.slice(0, 7)} and tags:\n` +
      `${tags.map((tag) => `  ${tag}`).join('\n')}\n` +
      `Remaining: ${remaining.length > 0 ? remaining.join(', ') : 'none'}.\n` +
      (registryStarted
        ? 'The registry did not complete.'
        : registryRequested
          ? 'The registry was not dispatched.'
          : 'The registry was not requested.')
  )
}

function requireGh() {
  const result = spawnSync('gh', ['auth', 'status'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.error) {
    fail(`gh is required for the release: ${result.error.message}`)
  }
  if (result.status !== 0) {
    fail(`gh is not authenticated. Run \`gh auth login\`.\n${(result.stderr ?? '').trim()}`)
  }
}

function startRegistry() {
  console.log('')
  console.log(`Dispatching ${REGISTRY_WORKFLOW}...`)
  gh(['workflow', 'run', REGISTRY_WORKFLOW, '--ref', 'main'])
}

async function dispatchRegistry(commit) {
  const startedAt = Date.now()
  startRegistry()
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

function printRegistryOptIn() {
  console.log('')
  console.log('The release publishes artifacts only; the registry was not rebuilt.')
  console.log('Pass --registry to dispatch registry-releases.yml after the release.')
}

function channelCommand(id) {
  return {
    name: id,
    group: 'Production',
    summary: CHANNEL_SUMMARIES[id],
    usage: `(major|minor|patch | --version <semver>) [--dry-run] [--no-wait] [--registry]${id === 'cli' ? ' [--skip-smoke]' : ''}`,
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
      ...(id === 'cli'
        ? [
            {
              flags: '--skip-smoke',
              description: 'Tag without the packaged-command smoke test on this machine',
            },
          ]
        : []),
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
    'pnpm task release status',
    'pnpm task registry --build',
    'pnpm task release adapters patch',
    'pnpm task release cli patch',
    'pnpm task release desktop minor --dry-run',
    'pnpm task release tui major',
    'pnpm task release all patch',
    'pnpm task release registry --dry-run',
  ],
  commands: [
    releaseStatusCommand,
    releaseTestCommand,
    {
      name: 'adapters',
      group: 'Production',
      summary: 'Bump and dispatch adapter releases; CI builds every platform',
      usage:
        '[<adapter>] [major|minor|patch | --version <semver>] [--yes] [--shared=<all|selected>] [--dry-run] [--no-wait] [--registry] [--force] [--ref <ref>] [--repo <owner/repo>]',
      options: [
        { flags: '--version <semver>', description: 'Release one exact adapter version' },
        {
          flags: '--kinds <list>',
          description: 'all or opencode,claude,pi,antigravity,codex (default all)',
        },
        { flags: '--yes', description: 'Release all adapters when shared code changed' },
        {
          flags: '--shared <all|selected>',
          description: 'Choose whether shared changes expand the adapter selection',
        },
        { flags: '--dry-run', description: 'Print the version, tag, and dispatch plan' },
        { flags: '--no-wait', description: 'Dispatch without watching the adapter workflows' },
        { flags: '--registry', description: 'Dispatch registry-releases.yml after every adapter' },
        { flags: '--force', description: 'Rebuild an existing adapter release tag' },
        { flags: '--ref <ref>', description: 'Git ref for the adapter workflow (default main)' },
        { flags: '--repo <owner/repo>', description: 'GitHub repository' },
      ],
      examples: [
        'pnpm task release adapters patch',
        'pnpm task release adapters claude patch',
        'pnpm task release adapters claude --version 1.2.0 --dry-run',
        'pnpm task release adapters --kinds claude --shared=selected',
      ],
      notes: ADAPTER_NOTES,
      run: (args) => releaseAdapterCommand(parseAdaptersArgs(args)),
    },
    {
      name: 'all',
      group: 'Production',
      summary: 'Bump and release every channel in one commit',
      usage: 'major|minor|patch [--dry-run] [--no-wait] [--registry] [--skip-smoke]',
      options: [
        { flags: '--dry-run', description: 'Print every version, tag, and dispatch plan' },
        {
          flags: '--skip-smoke',
          description: 'Tag without the packaged-command smoke test on this machine',
        },
        { flags: '--no-wait', description: 'Push and dispatch without watching the workflows' },
        { flags: '--registry', description: 'Dispatch registry-releases.yml after every release' },
      ],
      examples: [
        'pnpm task release all patch',
        'pnpm task release all minor --dry-run',
        'pnpm task release all patch --registry',
      ],
      notes: [
        'Bumps cli, desktop, tui, opencode, claude, pi, antigravity, and codex from their own package versions.',
        'Creates one commit and one tag per target, then pushes main before the tags.',
        'Builds and smokes the packaged command on this machine before it commits or tags; `--skip-smoke` bypasses that.',
      ],
      run: releaseAll,
    },
    {
      name: 'registry',
      group: 'Production',
      summary: 'Dispatch the registry workflow without a release',
      usage: '[--dry-run] [--no-wait]',
      options: [
        { flags: '--dry-run', description: 'Print the registry dispatch without calling gh' },
        { flags: '--no-wait', description: 'Dispatch without watching the workflow' },
      ],
      examples: ['pnpm task release registry', 'pnpm task release registry --dry-run'],
      notes: [
        'Recovery path after a flaky release workflow; it dispatches registry-releases.yml with no inputs.',
      ],
      run: releaseRegistry,
    },
    channelCommand('desktop'),
    channelCommand('tui'),
    channelCommand('cli'),
  ],
}

export { releaseCommand }

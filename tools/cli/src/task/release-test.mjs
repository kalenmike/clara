// `pnpm task release test`: host-platform builds into the unsigned local dev store.

import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readChannelVersion } from '../lib/release-sources.mjs'
import {
  TestReleaseUsageError,
  createDevStoreArgs,
  createTestReleasePlan,
  createTestStoreInput,
  detectHostTarget,
  devStorePaths,
  parseTestReleaseArgs,
  pruneTestReleaseStages,
  renderTestReleaseSummary,
  resolveConfiguredDevSource,
  resolveOfficialPublicKey,
  resolveTestChannelVersions,
  selectDesktopBuildMode,
  selectDesktopInstaller,
  selectTestTargetsForHost,
  stageDirectory,
} from '../lib/test-release.mjs'
import { fail, root, run, runPnpm } from '../lib/router.mjs'
import { git } from '../lib/worktree.mjs'

export async function buildTestRelease(args, { command = 'release test' } = {}) {
  let options
  try {
    options = parseTestReleaseArgs(args, { command })
  } catch (error) {
    failTestError(error)
  }

  let devSource
  try {
    devSource = resolveConfiguredDevSource()
  } catch (error) {
    failTestError(error)
  }

  let target
  try {
    target = detectHostTarget()
  } catch (error) {
    failTestError(error)
  }

  let selection
  try {
    selection = selectTestTargetsForHost({
      channels: options.channels,
      explicitDesktop: options.explicitDesktop,
      target,
    })
  } catch (error) {
    failTestError(error)
  }

  let desktopBuild
  if (selection.channels.includes('desktop')) {
    try {
      desktopBuild = selectDesktopBuildMode(target)
    } catch (error) {
      failTestError(error)
    }
  }

  const now = Date.now()
  const sha = readShortSha()
  const localVersions = {}
  for (const id of selection.targets) {
    try {
      localVersions[id] = readChannelVersion(root, id)
    } catch (error) {
      failTestError(error)
    }
  }

  let resolved
  try {
    resolved = await resolveTestChannelVersions({
      targets: selection.targets,
      localVersions,
      now,
      sha,
    })
  } catch (error) {
    failTestError(error)
  }

  let officialPublicKey
  if (selection.channels.includes('cli')) {
    officialPublicKey = await resolveOfficialPublicKey()
    if (!officialPublicKey) {
      resolved.warnings.push(
        'Could not resolve the official release public key; the test CLI will not verify bare official updates.'
      )
    }
  }

  const stageDir = stageDirectory(root, { now })
  let plan
  try {
    plan = createTestReleasePlan({
      root,
      stageDir,
      target,
      channels: options.channels,
      versions: resolved.versions,
      now,
      publishedAt: new Date(now).toISOString(),
      explicitDesktop: options.explicitDesktop,
      ...(desktopBuild ? { desktopBuild } : {}),
      ...(officialPublicKey ? { officialPublicKey } : {}),
    })
  } catch (error) {
    failTestError(error)
  }

  for (const warning of resolved.warnings) console.log(`Warning: ${warning}`)

  mkdirSync(stageDir, { recursive: true })
  executePlanSteps(plan)

  let desktopArtifact
  if (plan.desktop) desktopArtifact = findDesktopArtifact(plan.desktop)

  let storeInput
  try {
    storeInput = createTestStoreInput(plan, { desktopArtifact })
  } catch (error) {
    failTestError(error)
  }
  const inputPath = join(stageDir, 'store-input.json')
  writeFileSync(inputPath, `${JSON.stringify(storeInput, null, 2)}\n`)

  const paths = devStorePaths(root, { baseUrl: devSource.baseUrl })
  const storeCode = runPnpm(
    createDevStoreArgs({
      inputPath,
      storeDir: paths.storeDir,
      baseUrl: paths.baseUrl,
      themesDir: paths.themesDir,
    }),
    { cwd: root }
  )
  if (storeCode !== 0) {
    fail(`The dev registry store refresh failed with exit code ${storeCode}.`)
  }

  try {
    const pruned = pruneTestReleaseStages(root, { keep: 2, keepDir: stageDir })
    if (pruned.removed.length > 0) {
      console.log(
        `Removed ${pruned.removed.length} older test release ` +
          `build${pruned.removed.length === 1 ? '' : 's'}.`
      )
    }
    for (const failure of pruned.failed) {
      console.log(
        `Warning: could not remove old test release build ${failure.name}: ${failure.error}`
      )
    }
  } catch (error) {
    console.log(
      `Warning: could not prune older test release builds: ` +
        `${error instanceof Error ? error.message : String(error)}`
    )
  }

  console.log('')
  console.log(
    renderTestReleaseSummary({
      plan,
      entries: resolved.entries,
      storeDir: paths.storeDir,
      baseUrl: paths.baseUrl,
    })
  )
  return 0
}

function executePlanSteps(plan) {
  for (const step of plan.steps) {
    if (step.type === 'writeFile') {
      mkdirSync(dirname(step.path), { recursive: true })
      writeFileSync(step.path, step.content)
      continue
    }
    if (step.type === 'copyFile') {
      mkdirSync(dirname(step.to), { recursive: true })
      copyFileSync(step.from, step.to)
      continue
    }
    if (step.type === 'spawn') {
      const code = run(step.command, step.args, {
        cwd: step.cwd ?? root,
        ...(step.env ? { env: step.env } : {}),
      })
      if (code !== 0) {
        fail(`${step.label} failed with exit code ${code}. The dev store was not updated.`)
      }
      continue
    }
    fail(`Unknown build plan step type: ${step.type}`)
  }
}

function findDesktopArtifact(desktop) {
  let names
  try {
    names = readdirSync(desktop.outputDir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
  } catch (error) {
    fail(
      `Could not inspect desktop output ${desktop.outputDir}: ` +
        `${error instanceof Error ? error.message : String(error)}`
    )
  }
  const selected = selectDesktopInstaller(names, desktop.platform)
  if (!selected) {
    fail(
      `The desktop build did not produce a ${desktop.artifactLabel} in ` + `${desktop.outputDir}.`
    )
  }
  return join(desktop.outputDir, selected)
}

function readShortSha() {
  const result = git(['rev-parse', '--short=7', 'HEAD'], root, { allowFailure: true })
  const sha = result.ok ? result.stdout.trim() : ''
  return sha || undefined
}

function failTestError(error) {
  if (error instanceof TestReleaseUsageError) fail(error.message, error.code)
  fail(error instanceof Error ? error.message : String(error))
}

export const releaseTestCommand = {
  name: 'test',
  group: 'Develop',
  summary: 'Build host-platform test releases into the signed local dev store',
  usage: '[channels...]',
  examples: [
    'pnpm task release test',
    'pnpm task release test cli adapters',
    'pnpm task release test tui',
  ],
  notes: [
    'Channels are cli, desktop, tui, adapters (all three kinds), or all (default); duplicates are ignored.',
    'Builds only the host target into dist/test-release and refreshes dist/dev-registry without bumping manifests, committing, tagging, or dispatching workflows.',
    'After a successful store refresh, only the two newest dist/test-release staging builds are kept; older ones are deleted.',
    'Test versions bump the patch of the newer local or live stable version and append -dev.<timestamp>[+<sha>], so a real release remains newer.',
    'On Linux, the desktop build uses Docker when the host Tauri packages are unavailable.',
    'The shared registry config must already contain a source named dev; its URL sets the store base URL and serve port. A loopback URL binds loopback and a non-loopback URL binds 0.0.0.0.',
    'The dev store is signed with a local dev key and the existing dev source is updated to trust it; `clara update --registry dev` installs the test command.',
    'This command only builds the store. Serve it with `pnpm task registry`; the dev store is local-only and never deployed.',
  ],
  run: (args) => buildTestRelease(args),
}

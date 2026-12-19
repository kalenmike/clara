// `pnpm task release test`: host-platform builds into the unsigned local dev store.

import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readChannelVersion } from '../lib/release-sources.mjs'
import {
  TestReleaseUsageError,
  createDevStoreArgs,
  createServeArgs,
  createTestReleasePlan,
  createTestStoreInput,
  detectHostTarget,
  devStorePaths,
  parseTestReleaseArgs,
  probeDevRegistry,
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

async function runReleaseTest(args) {
  let options
  try {
    options = parseTestReleaseArgs(args)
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

  console.log('')
  console.log(
    renderTestReleaseSummary({
      plan,
      entries: resolved.entries,
      storeDir: paths.storeDir,
      baseUrl: paths.baseUrl,
      serve: options.serve,
    })
  )

  if (!options.serve) return 0

  const probe = await probeDevRegistry({
    host: devSource.probeHost,
    port: devSource.port,
    expectedIndex: readFileSync(join(paths.storeDir, 'v1', 'index.json'), 'utf8'),
  })
  if (probe.state === 'serving') {
    console.log('')
    console.log(`Dev registry already serving at ${paths.baseUrl}; reused the running server.`)
    return 0
  }
  if (probe.state === 'occupied') {
    fail(
      `Port ${devSource.bindHost}:${devSource.port} is already serving a different or unusable registry ` +
        `(${probe.detail}). Stop that process or update the dev registry URL.`
    )
  }

  console.log('')
  console.log(`Starting dev registry at ${paths.baseUrl}...`)
  return runPnpm(
    createServeArgs({
      storeDir: paths.storeDir,
      host: devSource.bindHost,
      port: devSource.port,
      publicUrl: paths.baseUrl,
    }),
    { cwd: root }
  )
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
      `The desktop build did not produce a ${desktop.installerExtension} installer in ` +
        `${desktop.outputDir}.`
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
  summary: 'Build host-platform test releases into the signed local dev store',
  usage: '[channels...] [--serve]',
  options: [
    {
      flags: '--serve',
      description:
        'Serve the refreshed dev store at the configured dev source URL, reusing a running server or starting one',
    },
  ],
  examples: [
    'pnpm task release test',
    'pnpm task release test cli adapters',
    'pnpm task release test tui --serve',
  ],
  notes: [
    'Channels are cli, desktop, tui, adapters (all three kinds), or all (default); duplicates are ignored.',
    'Builds only the host target into dist/test-release and refreshes dist/dev-registry without bumping manifests, committing, tagging, or dispatching workflows.',
    'Test versions bump the patch of the newer local or live stable version and append -dev.<timestamp>[+<sha>], so a real release remains newer.',
    'On Linux, the desktop build uses Docker when the host Tauri packages are unavailable.',
    'The shared registry config must already contain a source named dev; its URL sets the store base URL and serve port. A loopback URL binds loopback and a non-loopback URL binds 0.0.0.0.',
    'The dev store is signed with a local dev key and the existing dev source is updated to trust it; `clara update --registry dev` installs the test command.',
    'The dev store is local-only; never deploy it. `--serve` reuses an existing registry at the configured address or starts one.',
  ],
  run: (args) => runReleaseTest(args),
}

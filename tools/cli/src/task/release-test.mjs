// `pnpm task release test`: host-platform builds into the unsigned local dev store.

import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readChannelVersion } from '../lib/release-sources.mjs'
import {
  TEST_RELEASE_DEFAULT_HOST,
  TEST_RELEASE_DEFAULT_PORT,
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

  const paths = devStorePaths(root, { host: options.host, port: options.port })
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
    host: options.host,
    port: options.port,
    expectedIndex: readFileSync(join(paths.storeDir, 'v1', 'index.json'), 'utf8'),
  })
  if (probe.state === 'serving') {
    console.log('')
    console.log(`Dev registry already serving at ${paths.baseUrl}; reused the running server.`)
    return 0
  }
  if (probe.state === 'occupied') {
    fail(
      `Port ${options.host}:${options.port} is already serving a different or unusable registry ` +
        `(${probe.detail}). Stop that process or pass another --port.`
    )
  }

  console.log('')
  console.log(`Starting dev registry at ${paths.baseUrl}...`)
  return runPnpm(
    createServeArgs({
      storeDir: paths.storeDir,
      host: options.host,
      port: options.port,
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
  usage: '[channels...] [--serve] [--host <host>] [--port <port>]',
  options: [
    {
      flags: '--serve',
      description: 'Serve the refreshed dev store, reusing a running server or starting one',
    },
    {
      flags: '--host <host>',
      description: `Dev registry host (default ${TEST_RELEASE_DEFAULT_HOST})`,
    },
    {
      flags: '--port <port>',
      description: `Dev registry port (default ${TEST_RELEASE_DEFAULT_PORT})`,
    },
  ],
  examples: [
    'pnpm task release test',
    'pnpm task release test cli adapters',
    'pnpm task release test tui --serve',
    'pnpm task release test --host 127.0.0.1 --port 8799',
  ],
  notes: [
    'Channels are cli, desktop, tui, adapters (all three kinds), or all (default); duplicates are ignored.',
    'Builds only the host target into dist/test-release and refreshes dist/dev-registry without bumping manifests, committing, tagging, or dispatching workflows.',
    'Test versions bump the patch of the newer local or live stable version and append -dev.<timestamp>[+<sha>], so a real release remains newer.',
    'On Linux, the desktop build uses Docker when the host Tauri packages are unavailable.',
    'The dev store is signed with a local dev key and the dev source is configured to trust it; `clara update --registry dev` installs the test command.',
    'The dev store is local-only; never deploy it. `--serve` reuses an existing registry on the host and port or starts one.',
  ],
  run: (args) => runReleaseTest(args),
}

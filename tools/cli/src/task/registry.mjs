// `pnpm task registry`: serve the signed local dev store, optionally rebuilding it first.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import {
  TestReleaseUsageError,
  createServeArgs,
  devStorePaths,
  probeDevRegistry,
  resolveConfiguredDevSource,
} from '../lib/test-release.mjs'
import { fail, root, runPnpm } from '../lib/router.mjs'
import { buildTestRelease } from './release-test.mjs'

function parseRegistryArgs(args) {
  let parsed
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: {
        build: { type: 'boolean', short: 'b', default: false },
        'build-only': { type: 'boolean', default: false },
      },
    })
  } catch (error) {
    fail(`registry: ${error instanceof Error ? error.message : String(error)}`, 2)
  }

  const { values, positionals } = parsed
  const buildOnly = values['build-only']
  const build = values.build || buildOnly
  if (!build && positionals.length > 0) {
    fail('registry: pass channels only with --build.', 2)
  }
  return { build, buildOnly, channels: positionals }
}

function failUsage(error) {
  if (error instanceof TestReleaseUsageError) fail(error.message, error.code)
  fail(error instanceof Error ? error.message : String(error))
}

async function serveDevRegistry() {
  let devSource
  try {
    devSource = resolveConfiguredDevSource()
  } catch (error) {
    failUsage(error)
  }

  const paths = devStorePaths(root, { baseUrl: devSource.baseUrl })
  const indexPath = join(paths.storeDir, 'v1', 'index.json')
  if (!existsSync(indexPath)) {
    fail(
      `No dev store exists at ${paths.storeDir}. Run \`pnpm task registry --build\` ` +
        'or `pnpm task release test` first.'
    )
  }

  const probe = await probeDevRegistry({
    host: devSource.probeHost,
    port: devSource.port,
    expectedIndex: readFileSync(indexPath, 'utf8'),
  })
  if (probe.state === 'serving') {
    console.log(`Dev registry already serving at ${paths.baseUrl}; reused the running server.`)
    return 0
  }
  if (probe.state === 'occupied') {
    fail(
      `Port ${devSource.bindHost}:${devSource.port} is already serving a different or unusable registry ` +
        `(${probe.detail}). Stop that process or update the dev registry URL.`
    )
  }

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

async function runRegistry(args) {
  const options = parseRegistryArgs(args)
  if (options.build) {
    await buildTestRelease(options.channels, { command: 'registry' })
    console.log('')
  }
  if (options.buildOnly) return 0
  return serveDevRegistry()
}

export const registryCommand = {
  name: 'registry',
  group: 'Develop',
  summary: 'Serve the signed local dev registry; --build refreshes it from test releases first.',
  usage: '[channels...] [-b|--build] [--build-only]',
  options: [
    {
      flags: '-b, --build',
      description:
        'Build host-platform test releases into the local dev store before serving (default all channels)',
    },
    {
      flags: '--build-only',
      description:
        'Build host-platform test releases into the local dev store and exit without serving (implies --build)',
    },
  ],
  examples: [
    'pnpm task registry',
    'pnpm task registry --build',
    'pnpm task registry --build cli adapters',
    'pnpm task registry --build-only cli adapters',
  ],
  notes: [
    'Serves dist/dev-registry at the configured `dev` source URL, reusing a server already serving that store.',
    'Without --build it serves the existing store and fails when none has been built.',
    'With --build, channels are cli, desktop, tui, adapters (all three kinds), or all (default). Use --build-only to refresh the store without starting the server.',
    'The dev store is local-only; never deploy it. Use `pnpm task deploy registry` for the official registry and `pnpm task release registry` to dispatch its workflow.',
  ],
  run: runRegistry,
}

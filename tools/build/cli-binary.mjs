#!/usr/bin/env node
// Build the cached `clara` binary with one identity for the whole turbo run.
//
// Turbo hashes the panel and web builds independently. Passing the command
// version and checkout commit here means a cached run can never pair assets
// from another commit or release with this binary.

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildIdentity, parseDirty } from './identity.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const packageVersion = readPackageVersion()

const gitCommit = git(['rev-parse', '--short=8', 'HEAD'])
const identity = buildIdentity({
  packageVersion,
  commit: gitCommit || process.env.CLARA_COMMIT?.trim() || 'dev',
  dirty: gitCommit
    ? Boolean(git(['status', '--porcelain']))
    : (parseDirty(process.env.CLARA_DIRTY) ?? false),
})

console.log(`Building the command with version ${identity.version} (${identity.commit}).`)

run(
  'pnpm',
  [
    'exec',
    'turbo',
    'run',
    'build:binary:cached',
    '--filter',
    '@clara/cli',
    ...process.argv.slice(2),
  ],
  root,
  { ...process.env, ...identity.env }
)

function readPackageVersion() {
  try {
    const manifest = JSON.parse(readFileSync(join(root, 'apps', 'cli', 'package.json'), 'utf8'))
    return typeof manifest.version === 'string' ? manifest.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

function git(args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : ''
}

function run(command, args, cwd, env) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32',
  })
  if (result.error) {
    console.error(`clara build: ${command} could not run: ${result.error.message}`)
    process.exit(1)
  }
  process.exit(result.status ?? 1)
}

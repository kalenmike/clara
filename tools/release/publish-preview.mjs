#!/usr/bin/env node
// Publish the five client packages to the local Verdaccio preview registry.
//
//   pnpm packages:registry       # terminal 1
//   pnpm packages:publish:local  # terminal 2
//
// Each package is packed, extracted into a scratch directory, made publishable
// with a shared `-preview.<timestamp>` version, and published under the
// `preview` tag. The source manifests are never modified.

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const registry = 'http://127.0.0.1:4873'
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

/** Dependency order: each package's siblings come before its dependents. */
const packages = [
  { name: '@clara/api-contract', dir: 'packages/contracts/api-contract' },
  { name: '@clara/shared-types', dir: 'packages/contracts/shared-types' },
  { name: '@clara/crypto', dir: 'packages/crypto' },
  { name: '@clara/api-client', dir: 'packages/api/api-client' },
  { name: '@clara/sdk', dir: 'packages/client/sdk' },
]

function readManifest(dir) {
  const path = join(repoRoot, dir, 'package.json')
  let manifest
  try {
    manifest = JSON.parse(readFileSync(path, 'utf8'))
  } catch (cause) {
    throw new Error(`Could not read ${path}: ${errorMessage(cause)}`)
  }
  if (!manifest.name || !manifest.version) {
    throw new Error(`${path} is missing a package name or version`)
  }
  return manifest
}

async function assertRegistry() {
  try {
    const response = await fetch(`${registry}/-/ping`, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
  } catch (cause) {
    throw new Error(
      `The preview registry is not reachable at ${registry}. Start it in another terminal with ` +
        `\`pnpm packages:registry\`. (${errorMessage(cause)})`
    )
  }
}

function publishPackage(entry, versions, workDir) {
  const packDir = mkdtempSync(join(workDir, 'pack-'))
  execFileSync(pnpm, ['--filter', entry.name, 'pack', '--pack-destination', packDir], {
    cwd: repoRoot,
    stdio: 'inherit',
  })

  const tarball = readdirSync(packDir).find((file) => file.endsWith('.tgz'))
  if (!tarball) {
    throw new Error(`pnpm pack wrote no tarball for ${entry.name} in ${packDir}`)
  }

  const stageRoot = mkdtempSync(join(workDir, 'stage-'))
  execFileSync('tar', ['-xzf', join(packDir, tarball), '-C', stageRoot], { stdio: 'inherit' })
  const stagedDir = join(stageRoot, 'package')
  const manifestPath = join(stagedDir, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

  manifest.private = false
  manifest.version = entry.previewVersion
  for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const dependencies = manifest[section]
    if (!dependencies) continue
    for (const name of Object.keys(dependencies)) {
      const previewVersion = versions.get(name)
      if (previewVersion) dependencies[name] = previewVersion
    }
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

  console.log(`Publishing ${entry.name}@${entry.previewVersion}...`)
  const result = spawnSync(
    npm,
    ['publish', stagedDir, '--ignore-scripts', '--tag', 'preview', '--registry', registry],
    { cwd: repoRoot, encoding: 'utf8' }
  )
  process.stdout.write(result.stdout ?? '')
  process.stderr.write(result.stderr ?? '')

  if (result.status !== 0) {
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
    if (/E401|ENEEDAUTH|unauthori[sz]ed|authentication required|\b401\b/i.test(output)) {
      throw new Error(
        `The preview registry requires an authenticated publisher. Run this once:\n` +
          `  npm adduser --registry ${registry}\n` +
          `then repeat \`pnpm packages:publish:local\`.`
      )
    }
    throw new Error(`npm publish failed for ${entry.name}`)
  }
}

async function main() {
  const stamp = new Date().toISOString().replace(/\D/g, '')
  const entries = packages.map((pkg) => {
    const manifest = readManifest(pkg.dir)
    return { ...pkg, manifest, previewVersion: `${manifest.version}-preview.${stamp}` }
  })
  const versions = new Map(entries.map((entry) => [entry.manifest.name, entry.previewVersion]))

  await assertRegistry()

  const workDir = mkdtempSync(join(tmpdir(), 'clara-preview-'))
  try {
    for (const entry of entries) publishPackage(entry, versions, workDir)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }

  console.log('\nPublished preview versions:')
  for (const entry of entries) console.log(`  ${entry.name}@${entry.previewVersion}`)
  console.log('\nInstall with:')
  console.log(`  npm install @clara/sdk@preview zod --registry ${registry}`)
}

function errorMessage(cause) {
  return cause instanceof Error ? cause.message : String(cause)
}

main().catch((cause) => {
  console.error(`\npublish-preview failed: ${errorMessage(cause)}`)
  process.exitCode = 1
})

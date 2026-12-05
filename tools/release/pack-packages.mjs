#!/usr/bin/env node
// Pack the preview client packages into dist/packages.
//
//   pnpm packages:pack
//
// Builds the five-package SDK chain, writes one npm tarball per package, and
// writes dist/packages/install.md with the exact install command. The source
// manifests stay private; `pnpm pack` rewrites `workspace:*` dependencies to the
// package version inside each tarball.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = join(repoRoot, 'dist', 'packages')
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

/** Dependency order: each package's siblings come before its dependents. */
const packages = [
  { name: '@clara/api-contract', dir: 'packages/contracts/api-contract' },
  { name: '@clara/shared-types', dir: 'packages/contracts/shared-types' },
  { name: '@clara/crypto', dir: 'packages/crypto' },
  { name: '@clara/api-client', dir: 'packages/api/api-client' },
  { name: '@clara/sdk', dir: 'packages/client/sdk' },
]

function run(args) {
  execFileSync(pnpm, args, { cwd: repoRoot, stdio: 'inherit' })
}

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

function tarballName(name, version) {
  return `${name.replace(/^@/, '').replace('/', '-')}-${version}.tgz`
}

function main() {
  const manifests = packages.map((pkg) => ({ ...pkg, manifest: readManifest(pkg.dir) }))

  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })

  for (const pkg of manifests) {
    console.log(`Building ${pkg.name}...`)
    run(['--filter', pkg.name, 'build'])
  }

  for (const pkg of manifests) {
    console.log(`Packing ${pkg.name}...`)
    run(['--filter', pkg.name, 'pack', '--pack-destination', outDir])
  }

  const tarballs = manifests.map((pkg) => {
    const file = tarballName(pkg.manifest.name, pkg.manifest.version)
    if (!existsSync(join(outDir, file))) {
      const found = readdirSync(outDir).filter((entry) => entry.endsWith('.tgz'))
      throw new Error(
        `Expected ${file} in ${outDir} but it was not written. Tarballs present: ${
          found.join(', ') || 'none'
        }`
      )
    }
    return file
  })

  const installCommand = `npm install ${tarballs.map((file) => `./${file}`).join(' ')} zod`
  writeInstallInstructions(manifests[0].manifest.version, tarballs, installCommand)

  console.log(`\nWrote ${tarballs.length} tarballs to ${outDir}`)
  console.log(installCommand)
}

function writeInstallInstructions(version, tarballs, installCommand) {
  const contents = `# Clara preview packages

Install every tarball in a fresh project:

\`\`\`bash
${installCommand}
\`\`\`

All five tarballs must be installed together. Each package manifest references
its siblings by exact version (\`${version}\`), so installing a subset leaves
unresolved \`@clara/*\` dependencies. \`zod\` is a runtime peer of the contract and
SDK packages and is installed explicitly here.

Packed packages:

${tarballs.map((file) => `- \`${file}\``).join('\n')}
`
  writeFileSync(join(outDir, 'install.md'), contents)
}

function errorMessage(cause) {
  return cause instanceof Error ? cause.message : String(cause)
}

try {
  main()
} catch (cause) {
  console.error(`\npack-packages failed: ${errorMessage(cause)}`)
  process.exitCode = 1
}

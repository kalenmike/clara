// Workspace inputs for release status.
//
// Each release channel ships a different slice of the repository: the CLI
// embeds the hub, panel, web client, and engine, while the terminal only carries
// the SDK and an adapter only carries its runtime dependencies. The helpers here
// walk the workspace package graph from a channel manifest and add the build
// inputs that are not expressed as package dependencies, such as the web bundle
// and the relay sources embedded by the hub server.

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { ADAPTER_KINDS, releaseTarget } from './release-sources.mjs'

const WORKSPACE_ROOTS = ['apps', 'packages']
const SKIP_DIRECTORIES = new Set([
  '.git',
  '.turbo',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'src-tauri',
  'target',
])

/** Files that affect every build, whatever channel is being compared. */
const GLOBAL_INPUTS = Object.freeze([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tools/build',
  'tsconfig.base.json',
])

/** Workspace packages a channel bundles without a package dependency edge. */
const EXTRA_PACKAGE_INPUTS = Object.freeze({
  cli: ['@clara/web', '@clara/hub-panel'],
  desktop: ['@clara/web', '@clara/desktop-host'],
})

/** Non-package build inputs a channel bundles. */
const EXTRA_PATHS = Object.freeze({
  cli: ['infra/relay/src'],
  ...Object.fromEntries(ADAPTER_KINDS.map((kind) => [kind, ['tools/adapters/build.mjs']])),
})

/** Whether a changed path can affect a shipped artifact. */
export function isShippedPath(file) {
  const path = String(file).replaceAll('\\', '/')
  if (!path) return false
  if (/(^|\/)(test|tests|__tests__|fixtures)\//.test(path)) return false
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (/\.(?:test|spec)\.[^/]+$/.test(name)) return false
  if (/\.md$/i.test(path)) return false
  return true
}

/** Read every workspace package manifest under apps and packages. */
function readWorkspacePackages(root) {
  const packages = new Map()
  for (const directory of WORKSPACE_ROOTS) {
    collectPackageManifests(join(root, directory), packages)
  }
  return packages
}

/** Directories of every workspace package reachable from a package name. */
function workspaceDependencyPaths(packages, packageName) {
  const seen = new Set()
  const directories = new Set()
  const queue = [packageName]

  while (queue.length > 0) {
    const name = queue.shift()
    if (!name || seen.has(name)) continue
    seen.add(name)
    const entry = packages.get(name)
    if (!entry) continue
    directories.add(entry.directory)
    for (const dependency of manifestDependencyNames(entry.manifest)) {
      if (packages.has(dependency) && !seen.has(dependency)) queue.push(dependency)
    }
  }

  return directories
}

/** Repo-relative paths whose changes can affect one release channel. */
export function artifactInputPaths(root, id) {
  const target = releaseTarget(id)
  const manifest = readManifest(resolve(root, target.packageFile))
  const packages = readWorkspacePackages(root)
  const packageNames = new Set([...(EXTRA_PACKAGE_INPUTS[id] ?? [])])
  if (manifest.name) packageNames.add(manifest.name)

  const paths = new Set(GLOBAL_INPUTS)
  paths.add(
    relative(root, dirname(resolve(root, target.packageFile)))
      .split(sep)
      .join('/')
  )

  for (const name of packageNames) {
    for (const directory of workspaceDependencyPaths(packages, name)) {
      paths.add(relative(root, directory).split(sep).join('/'))
    }
  }
  for (const path of EXTRA_PATHS[id] ?? []) paths.add(path)

  return [...paths].filter(Boolean).sort()
}

function collectPackageManifests(directory, packages) {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return
  }

  if (entries.some((entry) => entry.isFile() && entry.name === 'package.json')) {
    try {
      const manifest = readManifest(join(directory, 'package.json'))
      if (manifest.name) packages.set(manifest.name, { directory, manifest })
    } catch {
      // A broken package manifest is reported by the workspace tooling.
    }
  }

  for (const entry of entries) {
    if (entry.isDirectory() && !SKIP_DIRECTORIES.has(entry.name)) {
      collectPackageManifests(join(directory, entry.name), packages)
    }
  }
}

function readManifest(file) {
  const value = JSON.parse(readFileSync(file, 'utf8'))
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${file} is not a JSON object.`)
  }
  return value
}

function manifestDependencyNames(manifest) {
  return Object.keys({
    ...(manifest.dependencies ?? {}),
    ...(manifest.optionalDependencies ?? {}),
    ...(manifest.peerDependencies ?? {}),
    ...(manifest.devDependencies ?? {}),
  })
}

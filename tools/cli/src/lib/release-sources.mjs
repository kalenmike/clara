// Channel metadata and manifest helpers for the release task.
//
// Each release channel owns one package manifest, and the desktop also keeps
// its Tauri config, Cargo package version, and Cargo lock entry in sync. These
// helpers read and rewrite those sources without touching the
// repository/tooling version in the root package.json.

import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { normalizeVersion, releaseTag } from './release-version.mjs'

export const CLIENT_CHANNELS = ['cli', 'desktop', 'tui']
export const ADAPTER_KINDS = ['opencode', 'claude', 'pi', 'antigravity', 'codex']

const ADAPTER_LABELS = {
  opencode: 'OpenCode',
  claude: 'Claude',
  pi: 'Pi',
  antigravity: 'Antigravity',
  codex: 'Codex',
}

const TARGETS = {
  cli: {
    packageFile: 'apps/cli/package.json',
    versionFiles: ['apps/cli/package.json'],
    tagPrefix: 'v',
    label: 'Clara',
    workflow: 'package-releases.yml',
  },
  desktop: {
    packageFile: 'apps/desktop/package.json',
    versionFiles: [
      'apps/desktop/package.json',
      'apps/desktop/src-tauri/tauri.conf.json',
      'apps/desktop/src-tauri/Cargo.toml',
      'apps/desktop/src-tauri/Cargo.lock',
    ],
    tagPrefix: 'desktop-v',
    label: 'Clara Desktop',
    workflow: 'desktop-releases.yml',
  },
  tui: {
    packageFile: 'apps/tui/package.json',
    versionFiles: ['apps/tui/package.json'],
    tagPrefix: 'tui-v',
    label: 'Clara Terminal',
    workflow: 'tui-releases.yml',
  },
  ...Object.fromEntries(
    ADAPTER_KINDS.map((kind) => [
      kind,
      {
        packageFile: `apps/adapters/${kind}/package.json`,
        versionFiles: [`apps/adapters/${kind}/package.json`],
        tagPrefix: `adapter-${kind}-v`,
        label: `Clara ${ADAPTER_LABELS[kind]} adapter`,
        workflow: 'adapter-releases.yml',
      },
    ])
  ),
}

/** Return a copy of the release target metadata for a channel id. */
export function releaseTarget(id) {
  const target = TARGETS[id]
  if (!target) {
    throw new Error(
      `Unknown release target "${id}". Use one of ${Object.keys(TARGETS).join(', ')}.`
    )
  }
  return { id, ...target, versionFiles: [...target.versionFiles] }
}

/** Read the current version from a channel's package manifest. */
export function readChannelVersion(root, id) {
  const target = releaseTarget(id)
  const packageFile = join(root, target.packageFile)
  let manifest
  try {
    manifest = JSON.parse(readFileSync(packageFile, 'utf8'))
  } catch (error) {
    throw new Error(`Could not read ${target.packageFile}: ${error.message}`)
  }
  if (typeof manifest.version !== 'string' || manifest.version.length === 0) {
    throw new Error(`${target.packageFile} has no version.`)
  }
  return manifest.version
}

/** Rewrite the version field while preserving the other fields and key order. */
export function setManifestVersion(text, version) {
  const manifest = JSON.parse(text)
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    throw new Error('The package manifest must be a JSON object.')
  }
  if (typeof manifest.version !== 'string') {
    throw new Error('The package manifest has no version field.')
  }

  const normalized = normalizeVersion(version)
  // Replace only the top-level value so arrays and the rest of the document keep
  // their formatting. Re-serializing would reformat the whole file.
  const pattern = /("version"\s*:\s*)"[^"]*"/
  const updated = text.replace(pattern, `$1"${normalized}"`)
  if (JSON.parse(updated).version !== normalized) {
    throw new Error('The package manifest has no top-level version field.')
  }
  return updated
}

/** Read `name` from the first `[package]` table in a Cargo manifest. */
export function cargoPackageName(text) {
  const { block } = firstCargoPackageBlock(text)
  const match = /^[ \t]*name[ \t]*=[ \t]*"([^"]+)"/m.exec(block)
  if (!match) {
    throw new Error('The Cargo [package] table has no name line.')
  }
  return match[1]
}

/** Rewrite only the `version` line inside the first `[package]` table. */
export function setCargoPackageVersion(text, version) {
  const normalized = normalizeVersion(version)
  const { blockStart, blockEnd, block } = firstCargoPackageBlock(text)
  const versionLine = /^([ \t]*version[ \t]*=[ \t]*")[^"]*(".*)$/m
  if (!versionLine.test(block)) {
    throw new Error('The Cargo [package] table has no version line.')
  }

  const updatedBlock = block.replace(versionLine, `$1${normalized}$2`)
  return `${text.slice(0, blockStart)}${updatedBlock}${text.slice(blockEnd)}`
}

/** Rewrite the version of one named `[[package]]` block in a Cargo lock. */
export function setCargoLockPackageVersion(text, packageName, version) {
  const normalized = normalizeVersion(version)
  const blocks = cargoLockBlocks(text)
  const match = blocks.find(({ block }) => {
    return /^[ \t]*name[ \t]*=[ \t]*"([^"]+)"/m.exec(block)?.[1] === packageName
  })
  if (!match) {
    throw new Error(`The Cargo lock has no [[package]] entry named "${packageName}".`)
  }

  const versionLine = /^([ \t]*version[ \t]*=[ \t]*")[^"]*(".*)$/m
  if (!versionLine.test(match.block)) {
    throw new Error(`The Cargo lock entry "${packageName}" has no version line.`)
  }

  const updatedBlock = match.block.replace(versionLine, `$1${normalized}$2`)
  return `${text.slice(0, match.contentStart)}${updatedBlock}${text.slice(match.end)}`
}

function firstCargoPackageBlock(text) {
  const header = /^\[package\][ \t]*(?:#.*)?$/m.exec(text)
  if (!header) {
    throw new Error('The Cargo manifest has no [package] table.')
  }

  const blockStart = header.index + header[0].length
  const rest = text.slice(blockStart)
  const nextTable = /^\s*\[/m.exec(rest)
  const blockEnd = nextTable ? blockStart + nextTable.index : text.length
  return {
    blockStart,
    blockEnd,
    block: text.slice(blockStart, blockEnd),
  }
}

function cargoLockBlocks(text) {
  const headers = [...text.matchAll(/^\[\[package\]\][ \t]*(?:#.*)?$/gm)]
  return headers.map((header, index) => {
    const contentStart = header.index + header[0].length
    const end = index + 1 < headers.length ? headers[index + 1].index : text.length
    return {
      contentStart,
      end,
      block: text.slice(contentStart, end),
    }
  })
}

/** Return the absolute version files a channel update must rewrite. */
export function channelVersionFiles(root, id) {
  return releaseTarget(id).versionFiles.map((file) => resolve(root, file))
}

export function formatTag(id, version) {
  return releaseTag(releaseTarget(id).tagPrefix, normalizeVersion(version))
}

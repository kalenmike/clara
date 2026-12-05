import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import test from 'node:test'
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
} from '../src/lib/release-sources.mjs'
import { root } from '../src/lib/router.mjs'

const EXPECTED_TARGETS = {
  cli: {
    id: 'cli',
    packageFile: 'apps/cli/package.json',
    versionFiles: ['apps/cli/package.json'],
    tagPrefix: 'v',
    label: 'Clara',
    workflow: 'package-releases.yml',
  },
  desktop: {
    id: 'desktop',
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
    id: 'tui',
    packageFile: 'apps/tui/package.json',
    versionFiles: ['apps/tui/package.json'],
    tagPrefix: 'tui-v',
    label: 'Clara Terminal',
    workflow: 'tui-releases.yml',
  },
  opencode: {
    id: 'opencode',
    packageFile: 'apps/adapters/opencode/package.json',
    versionFiles: ['apps/adapters/opencode/package.json'],
    tagPrefix: 'adapter-opencode-v',
    label: 'Clara OpenCode adapter',
    workflow: 'adapter-releases.yml',
  },
  claude: {
    id: 'claude',
    packageFile: 'apps/adapters/claude/package.json',
    versionFiles: ['apps/adapters/claude/package.json'],
    tagPrefix: 'adapter-claude-v',
    label: 'Clara Claude adapter',
    workflow: 'adapter-releases.yml',
  },
  pi: {
    id: 'pi',
    packageFile: 'apps/adapters/pi/package.json',
    versionFiles: ['apps/adapters/pi/package.json'],
    tagPrefix: 'adapter-pi-v',
    label: 'Clara Pi adapter',
    workflow: 'adapter-releases.yml',
  },
}

test('defines the client channels and adapter kinds', () => {
  assert.deepEqual(CLIENT_CHANNELS, ['cli', 'desktop', 'tui'])
  assert.deepEqual(ADAPTER_KINDS, ['opencode', 'claude', 'pi'])
})

test('describes each release target', () => {
  for (const [id, expected] of Object.entries(EXPECTED_TARGETS)) {
    assert.deepEqual(releaseTarget(id), expected, id)
  }
})

test('rejects an unknown release target', () => {
  assert.throws(() => releaseTarget('bogus'), /Unknown release target "bogus"/)
})

test('reads the current version from each real channel manifest', () => {
  const ids = [...CLIENT_CHANNELS, ...ADAPTER_KINDS]
  for (const id of ids) {
    const target = releaseTarget(id)
    const manifest = JSON.parse(readFileSync(resolve(root, target.packageFile), 'utf8'))
    assert.equal(readChannelVersion(root, id), manifest.version, id)
  }
})

test('lists absolute channel version files', () => {
  const ids = [...CLIENT_CHANNELS, ...ADAPTER_KINDS]
  for (const id of ids) {
    const files = channelVersionFiles(root, id)
    assert.deepEqual(
      files,
      releaseTarget(id).versionFiles.map((file) => resolve(root, file)),
      id
    )
    assert.ok(
      files.every((file) => isAbsolute(file)),
      id
    )
  }

  assert.deepEqual(channelVersionFiles(root, 'desktop'), [
    resolve(root, 'apps/desktop/package.json'),
    resolve(root, 'apps/desktop/src-tauri/tauri.conf.json'),
    resolve(root, 'apps/desktop/src-tauri/Cargo.toml'),
    resolve(root, 'apps/desktop/src-tauri/Cargo.lock'),
  ])
})

test('rewrites a package version while preserving fields, key order, and formatting', () => {
  const input = `{
  "name": "@clara/demo",
  "version": "0.1.0",
  "private": true,
  "files": ["dist", "README.md"],
  "scripts": {
    "build": "node build.mjs"
  }
}
`

  const updated = setManifestVersion(input, 'v1.2.3')
  assert.equal(
    updated,
    `{
  "name": "@clara/demo",
  "version": "1.2.3",
  "private": true,
  "files": ["dist", "README.md"],
  "scripts": {
    "build": "node build.mjs"
  }
}
`
  )
  assert.ok(updated.endsWith('\n'))
  assert.deepEqual(Object.keys(JSON.parse(updated)), [
    'name',
    'version',
    'private',
    'files',
    'scripts',
  ])
  assert.throws(() => setManifestVersion(input, '1.2'), /Invalid version/)
  assert.throws(() => setManifestVersion('[]', '1.2.3'), /JSON object/)
  assert.throws(() => setManifestVersion('{\n  "name": "demo"\n}\n', '1.2.3'), /no version/)
})

test('refuses a manifest whose first version field is not top-level', () => {
  const input = `{
  "metadata": {
    "version": "0.0.1"
  },
  "version": "0.1.0"
}
`
  assert.throws(() => setManifestVersion(input, '1.2.3'), /top-level version/)
})

test('rewrites only the first Cargo [package] version line', () => {
  const input = `[package]
name = "clara-desktop"
version = "0.1.0" # keep this aligned
edition = "2021"

[lib]
name = "clara_desktop_lib"

[dependencies.serde]
version = "1.0.0"

[package.metadata]
version = "0.1.0"
`

  const updated = setCargoPackageVersion(input, 'v2.0.0')
  assert.match(updated, /^version = "2\.0\.0" # keep this aligned$/m)
  assert.ok(updated.includes('[dependencies.serde]\nversion = "1.0.0"'))
  assert.ok(updated.endsWith('[package.metadata]\nversion = "0.1.0"\n'))
  assert.equal(updated.match(/version = "2\.0\.0"/g)?.length, 1)
  assert.equal(updated.match(/version = "0\.1\.0"/g)?.length, 1)
})

test('rejects a Cargo manifest without a first [package] version line', () => {
  assert.throws(
    () => setCargoPackageVersion('[workspace]\nmembers = []\n', '1.2.3'),
    /no \[package\] table/
  )
  assert.throws(
    () => setCargoPackageVersion('[package]\nname = "demo"\n', '1.2.3'),
    /no version line/
  )
  assert.throws(
    () => setCargoPackageVersion('[package]\nversion = "0.1.0"\n', '1.2'),
    /Invalid version/
  )
})

test('reads the package name from the first Cargo [package] table', () => {
  const input = `[package]
name = "clara-desktop"
version = "0.1.0"

[package.metadata]
name = "ignored"
`

  assert.equal(cargoPackageName(input), 'clara-desktop')
  assert.throws(() => cargoPackageName('[workspace]\nmembers = []\n'), /no \[package\] table/)
  assert.throws(() => cargoPackageName('[package]\nversion = "0.1.0"\n'), /no name line/)
})

test('rewrites only the named Cargo lock package version', () => {
  const input = `# This file is automatically @generated by Cargo.
version = 4

[[package]]
name = "clara-desktop"
version = "0.1.0"
dependencies = [
 "serde",
]

[[package]]
name = "serde"
version = "0.1.0"
source = "registry+https://github.com/rust-lang/crates.io-index"

[[package]]
name = "clara-desktop-helper"
version = "0.1.0"
`

  const updated = setCargoLockPackageVersion(input, 'clara-desktop', 'v2.0.0')
  assert.equal(
    updated,
    input.replace(
      'name = "clara-desktop"\nversion = "0.1.0"',
      'name = "clara-desktop"\nversion = "2.0.0"'
    )
  )
  assert.match(updated, /name = "clara-desktop"\nversion = "2\.0\.0"/)
  assert.match(updated, /name = "serde"\nversion = "0\.1\.0"/)
  assert.match(updated, /name = "clara-desktop-helper"\nversion = "0\.1\.0"/)
  assert.equal(updated.match(/version = "2\.0\.0"/g)?.length, 1)
})

test('rejects a missing or malformed Cargo lock package', () => {
  const lock = `[[package]]
name = "serde"
version = "1.0.0"
`

  assert.throws(
    () => setCargoLockPackageVersion(lock, 'clara-desktop', '2.0.0'),
    /no \[\[package\]\] entry named "clara-desktop"/
  )
  assert.throws(() => setCargoLockPackageVersion(lock, 'serde', '2.0'), /Invalid version/)
  assert.throws(
    () =>
      setCargoLockPackageVersion('[[package]]\nname = "clara-desktop"\n', 'clara-desktop', '2.0.0'),
    /has no version line/
  )
})

test('formats tags for client and adapter channels', () => {
  assert.equal(formatTag('cli', '1.2.3'), 'v1.2.3')
  assert.equal(formatTag('desktop', 'v1.2.3'), 'desktop-v1.2.3')
  assert.equal(formatTag('tui', '0.2.0'), 'tui-v0.2.0')
  assert.equal(formatTag('opencode', '1.0.0'), 'adapter-opencode-v1.0.0')
  assert.equal(formatTag('claude', '1.0.0'), 'adapter-claude-v1.0.0')
  assert.equal(formatTag('pi', '1.0.0'), 'adapter-pi-v1.0.0')
})

import { readFileSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { expect, it } from 'vitest'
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
  antigravity: {
    id: 'antigravity',
    packageFile: 'apps/adapters/antigravity/package.json',
    versionFiles: ['apps/adapters/antigravity/package.json'],
    tagPrefix: 'adapter-antigravity-v',
    label: 'Clara Antigravity adapter',
    workflow: 'adapter-releases.yml',
  },
  codex: {
    id: 'codex',
    packageFile: 'apps/adapters/codex/package.json',
    versionFiles: ['apps/adapters/codex/package.json'],
    tagPrefix: 'adapter-codex-v',
    label: 'Clara Codex adapter',
    workflow: 'adapter-releases.yml',
  },
}

it('defines the client channels and adapter kinds', () => {
  expect(CLIENT_CHANNELS).toEqual(['cli', 'desktop', 'tui'])
  expect(ADAPTER_KINDS).toEqual(['opencode', 'claude', 'pi', 'antigravity', 'codex'])
})

it('describes each release target', () => {
  for (const [id, expected] of Object.entries(EXPECTED_TARGETS)) {
    expect(releaseTarget(id), id).toEqual(expected)
  }
})

it('rejects an unknown release target', () => {
  expect(() => releaseTarget('bogus')).toThrow(/Unknown release target "bogus"/)
})

it('reads the current version from each real channel manifest', () => {
  const ids = [...CLIENT_CHANNELS, ...ADAPTER_KINDS]
  for (const id of ids) {
    const target = releaseTarget(id)
    const manifest = JSON.parse(readFileSync(resolve(root, target.packageFile), 'utf8'))
    expect(readChannelVersion(root, id), id).toBe(manifest.version)
  }
})

it('lists absolute channel version files', () => {
  const ids = [...CLIENT_CHANNELS, ...ADAPTER_KINDS]
  for (const id of ids) {
    const files = channelVersionFiles(root, id)
    expect(files, id).toEqual(releaseTarget(id).versionFiles.map((file) => resolve(root, file)))
    expect(
      files.every((file) => isAbsolute(file)),
      id
    ).toBeTruthy()
  }

  expect(channelVersionFiles(root, 'desktop')).toEqual([
    resolve(root, 'apps/desktop/package.json'),
    resolve(root, 'apps/desktop/src-tauri/tauri.conf.json'),
    resolve(root, 'apps/desktop/src-tauri/Cargo.toml'),
    resolve(root, 'apps/desktop/src-tauri/Cargo.lock'),
  ])
})

it('rewrites a package version while preserving fields, key order, and formatting', () => {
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
  expect(updated).toBe(`{
  "name": "@clara/demo",
  "version": "1.2.3",
  "private": true,
  "files": ["dist", "README.md"],
  "scripts": {
    "build": "node build.mjs"
  }
}
`)
  expect(updated.endsWith('\n')).toBeTruthy()
  expect(Object.keys(JSON.parse(updated))).toEqual([
    'name',
    'version',
    'private',
    'files',
    'scripts',
  ])
  expect(() => setManifestVersion(input, '1.2')).toThrow(/Invalid version/)
  expect(() => setManifestVersion('[]', '1.2.3')).toThrow(/JSON object/)
  expect(() => setManifestVersion('{\n  "name": "demo"\n}\n', '1.2.3')).toThrow(/no version/)
})

it('refuses a manifest whose first version field is not top-level', () => {
  const input = `{
  "metadata": {
    "version": "0.0.1"
  },
  "version": "0.1.0"
}
`
  expect(() => setManifestVersion(input, '1.2.3')).toThrow(/top-level version/)
})

it('rewrites only the first Cargo [package] version line', () => {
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
  expect(updated).toMatch(/^version = "2\.0\.0" # keep this aligned$/m)
  expect(updated.includes('[dependencies.serde]\nversion = "1.0.0"')).toBeTruthy()
  expect(updated.endsWith('[package.metadata]\nversion = "0.1.0"\n')).toBeTruthy()
  expect(updated.match(/version = "2\.0\.0"/g)?.length).toBe(1)
  expect(updated.match(/version = "0\.1\.0"/g)?.length).toBe(1)
})

it('rejects a Cargo manifest without a first [package] version line', () => {
  expect(() => setCargoPackageVersion('[workspace]\nmembers = []\n', '1.2.3')).toThrow(
    /no \[package\] table/
  )
  expect(() => setCargoPackageVersion('[package]\nname = "demo"\n', '1.2.3')).toThrow(
    /no version line/
  )
  expect(() => setCargoPackageVersion('[package]\nversion = "0.1.0"\n', '1.2')).toThrow(
    /Invalid version/
  )
})

it('reads the package name from the first Cargo [package] table', () => {
  const input = `[package]
name = "clara-desktop"
version = "0.1.0"

[package.metadata]
name = "ignored"
`

  expect(cargoPackageName(input)).toBe('clara-desktop')
  expect(() => cargoPackageName('[workspace]\nmembers = []\n')).toThrow(/no \[package\] table/)
  expect(() => cargoPackageName('[package]\nversion = "0.1.0"\n')).toThrow(/no name line/)
})

it('rewrites only the named Cargo lock package version', () => {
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
  expect(updated).toBe(
    input.replace(
      'name = "clara-desktop"\nversion = "0.1.0"',
      'name = "clara-desktop"\nversion = "2.0.0"'
    )
  )
  expect(updated).toMatch(/name = "clara-desktop"\nversion = "2\.0\.0"/)
  expect(updated).toMatch(/name = "serde"\nversion = "0\.1\.0"/)
  expect(updated).toMatch(/name = "clara-desktop-helper"\nversion = "0\.1\.0"/)
  expect(updated.match(/version = "2\.0\.0"/g)?.length).toBe(1)
})

it('rejects a missing or malformed Cargo lock package', () => {
  const lock = `[[package]]
name = "serde"
version = "1.0.0"
`

  expect(() => setCargoLockPackageVersion(lock, 'clara-desktop', '2.0.0')).toThrow(
    /no \[\[package\]\] entry named "clara-desktop"/
  )
  expect(() => setCargoLockPackageVersion(lock, 'serde', '2.0')).toThrow(/Invalid version/)
  expect(() =>
    setCargoLockPackageVersion('[[package]]\nname = "clara-desktop"\n', 'clara-desktop', '2.0.0')
  ).toThrow(/has no version line/)
})

it('formats tags for client and adapter channels', () => {
  expect(formatTag('cli', '1.2.3')).toBe('v1.2.3')
  expect(formatTag('desktop', 'v1.2.3')).toBe('desktop-v1.2.3')
  expect(formatTag('tui', '0.2.0')).toBe('tui-v0.2.0')
  expect(formatTag('opencode', '1.0.0')).toBe('adapter-opencode-v1.0.0')
  expect(formatTag('claude', '1.0.0')).toBe('adapter-claude-v1.0.0')
  expect(formatTag('pi', '1.0.0')).toBe('adapter-pi-v1.0.0')
})

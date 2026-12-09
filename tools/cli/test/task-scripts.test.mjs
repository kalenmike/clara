import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import {
  MIGRATED_SCRIPTS,
  RENAMED_SCRIPTS,
  STANDARD_SCRIPTS,
  STANDARD_SCRIPT_GROUPS,
  standardScriptSections,
} from '../src/task/scripts.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function readScripts(path) {
  return JSON.parse(readFileSync(path, 'utf8')).scripts ?? {}
}

function run(args) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' })
}

const rootScripts = readScripts(join(root, 'package.json'))

it('every direct root script is in the standard-script inventory', () => {
  const direct = Object.keys(rootScripts).filter((name) => name !== 'task')
  expect(direct.sort()).toEqual(Object.keys(STANDARD_SCRIPTS).sort())
  expect(STANDARD_SCRIPTS.task, 'the dashboard entry is not a direct script').toBe(undefined)
})

it('migrated scripts do not remain in package.json', () => {
  for (const name of MIGRATED_SCRIPTS) {
    expect(rootScripts[name], `${name} should have moved under pnpm task`).toBe(undefined)
  }
})

it('renamed scripts still exist under their new names', () => {
  for (const [oldName, newName] of Object.entries(RENAMED_SCRIPTS)) {
    expect(rootScripts[oldName], `${oldName} should be gone`).toBe(undefined)
    expect(typeof rootScripts[newName], `${newName} should exist`).toBe('string')
  }
})

it('inventory groups cover every script exactly once', () => {
  const grouped = STANDARD_SCRIPT_GROUPS.flatMap((group) => group.names)
  expect([...grouped].sort()).toEqual(Object.keys(STANDARD_SCRIPTS).sort())
  expect(new Set(grouped).size).toBe(grouped.length)
  for (const name of grouped) {
    expect(typeof STANDARD_SCRIPTS[name], `${name} needs a description`).toBe('string')
  }
})

it('direct scripts sit in the category that matches their role', () => {
  const groupFor = (name) =>
    STANDARD_SCRIPT_GROUPS.find((group) => group.names.includes(name))?.label

  expect(groupFor('docs:build')).toBe('Build')
  expect(groupFor('desktop:dev')).toBe('Develop')
  expect(groupFor('cli')).toBe('Develop')
  expect(groupFor('dev:registry')).toBe('Develop')
  expect(groupFor('packages:pack')).toBe('Packages')
  expect(groupFor('commitlint')).toBe('Git hooks')
  expect(groupFor('prepare')).toBe('Git hooks')
  expect(groupFor('docs')).toBe('Sites')
  expect(groupFor('docs:preview')).toBe('Sites')
  expect(groupFor('docs:check')).toBe('Verify')
  expect(groupFor('docs:typecheck')).toBe('Verify')
})

it('pnpm task scripts prints the grouped direct-script inventory', () => {
  const result = run(['scripts'])
  expect(result.status, result.stderr).toBe(0)

  for (const label of ['Develop', 'Build', 'Packages', 'Verify', 'Sites', 'Git hooks']) {
    expect(result.stdout).toMatch(new RegExp(`^${label}:$`, 'm'))
  }
  for (const name of ['dev:web', 'typecheck', 'build:adapters', 'dev:registry', 'docs:build']) {
    expect(result.stdout, name).toMatch(new RegExp(`^ {2}${name}\\b`, 'm'))
  }
  expect(result.stdout).not.toMatch(/This dashboard/)
})

it('pnpm task scripts filters by group name or prefix', () => {
  const byName = run(['scripts', 'verify'])
  expect(byName.status, byName.stderr).toBe(0)
  expect(byName.stdout).toMatch(/^Verify:\n {2}typecheck\b/m)
  expect(byName.stdout).not.toMatch(/Develop:|dev:web/)

  const byPrefix = run(['scripts', 'git'])
  expect(byPrefix.status, byPrefix.stderr).toBe(0)
  expect(byPrefix.stdout).toMatch(/^Git hooks:\n {2}commitlint\b/m)
  expect(byPrefix.stdout).not.toMatch(/Verify:|typecheck/)

  expect(standardScriptSections('ver').map((section) => section.label)).toEqual(['Verify'])
})

it('pnpm task scripts explains an unknown group filter', () => {
  const result = run(['scripts', 'nope'])
  expect(result.status).toBe(2)
  expect(result.stdout).toMatch(/No script group matched "nope"/)
  expect(result.stdout).toMatch(/Develop:/)
})

it('the registry site no longer duplicates the root alias scripts', () => {
  const registry = readScripts(join(root, 'apps/registry/package.json'))
  for (const name of ['registry:build', 'registry:check', 'registry:dev']) {
    expect(registry[name], `${name} should be removed from the registry site`).toBe(undefined)
  }
  for (const name of [
    'build',
    'build:release',
    'check',
    'check:local',
    'dev',
    'serve',
    'deploy',
    'test',
    'typecheck',
  ]) {
    expect(typeof registry[name], `registry site script ${name} should exist`).toBe('string')
  }
})

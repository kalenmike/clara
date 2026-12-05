import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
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

test('every direct root script is in the standard-script inventory', () => {
  const direct = Object.keys(rootScripts).filter((name) => name !== 'task')
  assert.deepEqual(direct.sort(), Object.keys(STANDARD_SCRIPTS).sort())
  assert.equal(STANDARD_SCRIPTS.task, undefined, 'the dashboard entry is not a direct script')
})

test('migrated scripts do not remain in package.json', () => {
  for (const name of MIGRATED_SCRIPTS) {
    assert.equal(rootScripts[name], undefined, `${name} should have moved under pnpm task`)
  }
})

test('renamed scripts still exist under their new names', () => {
  for (const [oldName, newName] of Object.entries(RENAMED_SCRIPTS)) {
    assert.equal(rootScripts[oldName], undefined, `${oldName} should be gone`)
    assert.equal(typeof rootScripts[newName], 'string', `${newName} should exist`)
  }
})

test('inventory groups cover every script exactly once', () => {
  const grouped = STANDARD_SCRIPT_GROUPS.flatMap((group) => group.names)
  assert.deepEqual([...grouped].sort(), Object.keys(STANDARD_SCRIPTS).sort())
  assert.equal(new Set(grouped).size, grouped.length)
  for (const name of grouped) {
    assert.equal(typeof STANDARD_SCRIPTS[name], 'string', `${name} needs a description`)
  }
})

test('direct scripts sit in the category that matches their role', () => {
  const groupFor = (name) =>
    STANDARD_SCRIPT_GROUPS.find((group) => group.names.includes(name))?.label

  assert.equal(groupFor('docs:build'), 'Build')
  assert.equal(groupFor('desktop:dev'), 'Develop')
  assert.equal(groupFor('cli'), 'Develop')
  assert.equal(groupFor('dev:registry'), 'Develop')
  assert.equal(groupFor('packages:pack'), 'Packages')
  assert.equal(groupFor('commitlint'), 'Git hooks')
  assert.equal(groupFor('prepare'), 'Git hooks')
  assert.equal(groupFor('docs'), 'Sites')
  assert.equal(groupFor('docs:preview'), 'Sites')
  assert.equal(groupFor('docs:check'), 'Verify')
  assert.equal(groupFor('docs:typecheck'), 'Verify')
})

test('pnpm task scripts prints the grouped direct-script inventory', () => {
  const result = run(['scripts'])
  assert.equal(result.status, 0, result.stderr)

  for (const label of ['Develop', 'Build', 'Packages', 'Verify', 'Sites', 'Git hooks']) {
    assert.match(result.stdout, new RegExp(`^${label}:$`, 'm'))
  }
  for (const name of ['dev:web', 'typecheck', 'build:adapters', 'dev:registry', 'docs:build']) {
    assert.match(result.stdout, new RegExp(`^ {2}${name}\\b`, 'm'), name)
  }
  assert.doesNotMatch(result.stdout, /This dashboard/)
})

test('pnpm task scripts filters by group name or prefix', () => {
  const byName = run(['scripts', 'verify'])
  assert.equal(byName.status, 0, byName.stderr)
  assert.match(byName.stdout, /^Verify:\n {2}typecheck\b/m)
  assert.doesNotMatch(byName.stdout, /Develop:|dev:web/)

  const byPrefix = run(['scripts', 'git'])
  assert.equal(byPrefix.status, 0, byPrefix.stderr)
  assert.match(byPrefix.stdout, /^Git hooks:\n {2}commitlint\b/m)
  assert.doesNotMatch(byPrefix.stdout, /Verify:|typecheck/)

  assert.deepEqual(
    standardScriptSections('ver').map((section) => section.label),
    ['Verify']
  )
})

test('pnpm task scripts explains an unknown group filter', () => {
  const result = run(['scripts', 'nope'])
  assert.equal(result.status, 2)
  assert.match(result.stdout, /No script group matched "nope"/)
  assert.match(result.stdout, /Develop:/)
})

test('the registry site no longer duplicates the root alias scripts', () => {
  const registry = readScripts(join(root, 'apps/registry/package.json'))
  for (const name of ['registry:build', 'registry:check', 'registry:dev']) {
    assert.equal(registry[name], undefined, `${name} should be removed from the registry site`)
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
    assert.equal(typeof registry[name], 'string', `registry site script ${name} should exist`)
  }
})

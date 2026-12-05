import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  MIGRATED_SCRIPTS,
  RENAMED_SCRIPTS,
  STANDARD_SCRIPTS,
  STANDARD_SCRIPT_GROUPS,
} from '../src/task/scripts.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

function readScripts(path) {
  return JSON.parse(readFileSync(path, 'utf8')).scripts ?? {}
}

const rootScripts = readScripts(join(root, 'package.json'))

test('every root script is in the standard-script inventory', () => {
  assert.deepEqual(Object.keys(rootScripts).sort(), Object.keys(STANDARD_SCRIPTS).sort())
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

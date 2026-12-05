import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { collectNotes, rememberLines } from '../src/lib/router.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function run(args) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' })
}

test('pnpm task with no arguments prints the workflow dashboard', () => {
  const result = run([])
  assert.equal(result.status, 0, result.stderr)
  assert.match(
    result.stdout,
    /^Repository tasks: worktrees, deploy, release, and artifact workflows\./m
  )
  assert.match(result.stdout, /Workflows:\n {2}session\s+Manage task worktrees/)
  for (const name of ['checkout', 'deploy', 'release', 'desktop', 'cli', 'hub', 'icons']) {
    assert.match(result.stdout, new RegExp(`^ {2}${name}\\s+\\S`, 'm'), name)
  }
  assert.match(result.stdout, /Reference:\n {2}scripts\s+Show grouped direct pnpm scripts$/m)
  assert.doesNotMatch(result.stdout, /Dev servers:|^Build:|^Quality:|^Task:|^Options:/m)
  assert.match(
    result.stdout,
    /Remember:\n {2}- The packaged `clara` command owns the installed stack\./
  )
  assert.match(result.stdout, /pnpm task deploy web/)
  assert.match(result.stdout, /pnpm task desktop reinstall --dry-run/)
})

test('the root dashboard does not render the direct-script inventory', () => {
  const result = run([])
  assert.equal(result.status, 0, result.stderr)
  for (const name of ['dev:web', 'typecheck', 'build:adapters']) {
    assert.doesNotMatch(result.stdout, new RegExp(`^ {2}${name}\\b`, 'm'), name)
  }
  assert.match(result.stdout, /Reference:\n {2}scripts\s+Show grouped direct pnpm scripts$/m)
})

test('the dashboard matches --help', () => {
  const dashboard = run([])
  const help = run(['--help'])
  assert.equal(dashboard.status, 0)
  assert.equal(help.status, 0)
  assert.equal(dashboard.stdout, help.stdout)
})

test('rememberLines renders grouped notes and stays empty otherwise', () => {
  assert.deepEqual(rememberLines([]), [])
  assert.deepEqual(rememberLines(undefined), [])
  assert.deepEqual(rememberLines(['one', 'two']), ['Remember:', '  - one', '  - two'])
})

test('collectNotes includes the command and its groups but not the root', () => {
  const tree = {
    name: 'demo',
    notes: ['root'],
    commands: [
      {
        name: 'group',
        notes: ['group'],
        commands: [{ name: 'leaf', notes: ['leaf'], run: () => 0 }],
      },
    ],
  }
  assert.deepEqual(collectNotes(tree, ['group', 'leaf']), ['group', 'leaf'])
  assert.deepEqual(collectNotes(tree, ['group']), ['group'])
  assert.deepEqual(collectNotes(tree, []), [])
})

test('group help renders its reminders', () => {
  const result = run(['deploy', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Remember:/)
  assert.match(result.stdout, /Web and registry deploy separately/)
  assert.match(result.stdout, /pnpm build:registry/)
})

test('a successful dry-run prints the post-run reminders', () => {
  const result = run(['release', 'cli', '--version', '0.0.0-task-test', '--dry-run'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Remember:\n {2}- Releases publish artifacts only/)
  assert.match(result.stdout, /pnpm build:registry/)
})

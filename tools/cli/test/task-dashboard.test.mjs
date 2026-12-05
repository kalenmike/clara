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

test('pnpm task with no arguments prints the grouped dashboard', () => {
  const result = run([])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Worktrees:\n {2}session/)
  assert.match(result.stdout, /Deploy:\n {2}deploy/)
  assert.match(result.stdout, /Dev servers:\n {2}dev\b/)
  assert.match(result.stdout, /Build:\n {2}build\b/)
  assert.match(result.stdout, /Quality:\n {2}typecheck/)
  assert.match(result.stdout, /Task:\n {2}task\s+This dashboard/)
  assert.match(result.stdout, /Remember:/)
  assert.match(result.stdout, /pnpm task deploy web/)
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
  assert.match(result.stdout, /Remember:\n {2}- All three channels trigger/)
  assert.match(result.stdout, /registry-releases\.yml/)
})

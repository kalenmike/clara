import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { collectNotes, rememberLines } from '../src/lib/router.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function run(args) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' })
}

it('pnpm task with no arguments prints the workflow dashboard', () => {
  const result = run([])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(
    /^Repository tasks: develop locally, then deploy and release to production\./m
  )
  expect(result.stdout).not.toMatch(/ {2}session\s+Manage task worktrees/)
  for (const name of [
    'checkout',
    'registry',
    'deploy',
    'release',
    'desktop',
    'cli',
    'hub',
    'icons',
    'sandbox',
  ]) {
    expect(result.stdout, name).toMatch(new RegExp(`^ {2}${name}\\s+\\S`, 'm'))
  }
  expect(result.stdout).toMatch(/Develop:\n {2}checkout\s+/m)
  expect(result.stdout).toMatch(/Production:\n {2}deploy\s+/m)
  expect(result.stdout).toMatch(/Reference:\n {2}scripts\s+Show grouped direct pnpm scripts$/m)
  expect(result.stdout).not.toMatch(/Workflows:/)
  expect(result.stdout).not.toMatch(/Dev servers:|^Build:|^Quality:|^Task:|^Options:/m)
  expect(result.stdout).toMatch(
    /Remember:\n {2}- The packaged `clara` command owns the installed stack\./
  )
  expect(result.stdout).toMatch(/Develop commands stay local/)
  expect(result.stdout).toMatch(/pnpm task registry --build/)
  expect(result.stdout).toMatch(/pnpm task deploy web/)
  expect(result.stdout).toMatch(/pnpm task desktop reinstall --dry-run/)
})

it('the root dashboard does not render the direct-script inventory', () => {
  const result = run([])
  expect(result.status, result.stderr).toBe(0)
  for (const name of ['dev:web', 'typecheck', 'build:adapters']) {
    expect(result.stdout, name).not.toMatch(new RegExp(`^ {2}${name}\\b`, 'm'))
  }
  expect(result.stdout).toMatch(/Develop:\n {2}checkout\s+/m)
  expect(result.stdout).toMatch(/Production:\n {2}deploy\s+/m)
  expect(result.stdout).toMatch(/Reference:\n {2}scripts\s+Show grouped direct pnpm scripts$/m)
  expect(result.stdout).not.toMatch(/Workflows:/)
})

it('the dashboard matches --help', () => {
  const dashboard = run([])
  const help = run(['--help'])
  expect(dashboard.status).toBe(0)
  expect(help.status).toBe(0)
  expect(dashboard.stdout).toBe(help.stdout)
})

it('rememberLines renders grouped notes and stays empty otherwise', () => {
  expect(rememberLines([])).toEqual([])
  expect(rememberLines(undefined)).toEqual([])
  expect(rememberLines(['one', 'two'])).toEqual(['Remember:', '  - one', '  - two'])
})

it('collectNotes includes the command and its groups but not the root', () => {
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
  expect(collectNotes(tree, ['group', 'leaf'])).toEqual(['group', 'leaf'])
  expect(collectNotes(tree, ['group'])).toEqual(['group'])
  expect(collectNotes(tree, [])).toEqual([])
})

it('group help renders its reminders', () => {
  const result = run(['deploy', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Remember:/)
  expect(result.stdout).toMatch(/Web and registry deploy separately/)
  expect(result.stdout).toMatch(/pnpm build:registry/)
})

it('a successful dry-run prints the post-run reminders', () => {
  const result = run(['release', 'cli', 'patch', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Remember:\n {2}- Releases publish artifacts only/)
  expect(result.stdout).toMatch(/pnpm build:registry/)
})

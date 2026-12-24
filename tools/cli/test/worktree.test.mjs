import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  defaultTaskName,
  linkThread,
  managedWorktrees,
  parseWorktreeList,
  selectWorktree,
  slugify,
  worktreesDirectory,
} from '../src/lib/worktree.mjs'

const porcelain = `worktree /work/clara
HEAD 1111111111111111111111111111111111111111
branch refs/heads/main

worktree /work/clara-worktrees/foo
HEAD 2222222222222222222222222222222222222222
branch refs/heads/task/foo

worktree /work/elsewhere/bar
HEAD 3333333333333333333333333333333333333333
branch refs/heads/task/bar

worktree /work/clara-worktrees/other
HEAD 4444444444444444444444444444444444444444
branch refs/heads/feature/other
`

it('parses porcelain worktree output', () => {
  const worktrees = parseWorktreeList(porcelain)
  expect(worktrees.length).toBe(4)
  expect(worktrees[0]).toEqual({ path: '/work/clara', branch: 'main' })
  expect(worktrees[2]).toEqual({ path: '/work/elsewhere/bar', branch: 'task/bar' })
})

it('normalizes task names', () => {
  expect(slugify('My Feature!')).toBe('my-feature')
  expect(slugify('task/Foo_Bar')).toBe('foo-bar')
  expect(slugify('  ')).toBe('')
})

it('generates a timestamped default name', () => {
  const date = new Date(2026, 10, 6, 1, 2, 3)
  expect(defaultTaskName(date)).toBe('task-20261106-010203')
})

it('places worktrees next to the primary checkout by default', () => {
  expect(worktreesDirectory('/work/clara', {})).toBe('/work/clara-worktrees')
  expect(worktreesDirectory('/work/clara', { CLARA_WORKTREES_DIR: '/tmp/wt' })).toBe('/tmp/wt')
})

it('keeps task branches and worktrees under the managed directory', () => {
  const worktrees = managedWorktrees(
    parseWorktreeList(porcelain),
    '/work/clara-worktrees',
    '/work/clara'
  )
  expect(worktrees.map((worktree) => [worktree.name, worktree.branch])).toEqual([
    ['bar', 'task/bar'],
    ['foo', 'task/foo'],
    ['other', 'feature/other'],
  ])
})

it('selects the only worktree or a named one', () => {
  const worktrees = parseWorktreeList(porcelain)
  expect(selectWorktree(worktrees, '/work/clara-worktrees', '/work/clara', 'foo').name).toBe('foo')

  const only = managedWorktrees(
    parseWorktreeList(
      `worktree /work/clara
branch refs/heads/main

worktree /work/clara-worktrees/only
branch refs/heads/task/only
`
    ),
    '/work/clara-worktrees',
    '/work/clara'
  )
  expect(selectWorktree(only, '/work/clara-worktrees', '/work/clara').name).toBe('only')
})

it('requires a name when several worktrees exist', () => {
  expect(() =>
    selectWorktree(parseWorktreeList(porcelain), '/work/clara-worktrees', '/work/clara')
  ).toThrow(/Several task worktrees exist/)
  expect(() =>
    selectWorktree(parseWorktreeList(porcelain), '/work/clara-worktrees', '/work/clara', 'missing')
  ).toThrow(/No task worktree named "missing"/)
})

it('links a worktree to the thread that runs the command', () => {
  const root = mkdtempSync(join(tmpdir(), 'clara-link-thread-'))
  const repo = join(root, 'repo')
  const path = join(root, 'fix')
  const run = (...args) => execFileSync('git', args, { stdio: 'pipe' })
  run('init', '-b', 'main', repo)
  run(
    '-C',
    repo,
    '-c',
    'user.name=T',
    '-c',
    'user.email=t@e.co',
    'commit',
    '--allow-empty',
    '-m',
    'x'
  )
  run('-C', repo, 'worktree', 'add', '-b', 'task/fix', path)
  const file = join(repo, '.git', 'worktrees', 'fix', 'clara-thread')

  expect(linkThread(path, {})).toBe(false)
  expect(existsSync(file)).toBe(false)
  expect(linkThread(path, { CLARA_THREAD_ID: 'thread-1' })).toBe(true)
  expect(readFileSync(file, 'utf8')).toBe('thread-1\n')
})

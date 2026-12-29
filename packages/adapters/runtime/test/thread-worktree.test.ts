import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  ThreadWorktreeTracker,
  linkThreadWorktree,
  threadWorktree,
  unlinkThreadWorktree,
} from '../src/thread-worktree.ts'

function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'clara-thread-worktree-')))
  const repo = join(root, 'repo')
  mkdirSync(join(repo, 'src'), { recursive: true })
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' })
  git('init', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('commit', '--allow-empty', '-m', 'initial')
  const add = (name: string) => {
    const path = join(root, 'worktrees', name)
    git('worktree', 'add', '-b', `task/${name}`, path)
    return path
  }
  return { root, repo, git, add }
}

describe('threadWorktree', () => {
  it('finds only the worktree linked to the thread', () => {
    const { repo, add } = fixture()
    const one = add('one')
    const two = add('two')
    add('unlinked')
    expect(threadWorktree(repo, 'thread-1')).toBeUndefined()

    expect(linkThreadWorktree(one, 'thread-1')).toBe(true)
    expect(linkThreadWorktree(two, 'thread-2')).toBe(true)

    expect(threadWorktree(repo, 'thread-1')).toBe(one)
    expect(threadWorktree(join(repo, 'src'), 'thread-2')).toBe(two)
    expect(threadWorktree(repo, 'thread-3')).toBeUndefined()
  })

  it('resolves from another worktree and ignores the thread own directory', () => {
    const { add } = fixture()
    const one = add('one')
    const two = add('two')
    linkThreadWorktree(two, 'thread-1')
    expect(threadWorktree(one, 'thread-1')).toBe(two)
    expect(threadWorktree(two, 'thread-1')).toBeUndefined()
  })

  it('keeps the link across a thread moving into the worktree and back to main', () => {
    const { repo, git, add } = fixture()
    const path = add('one')
    linkThreadWorktree(path, 'thread-1')

    expect(threadWorktree(repo, 'thread-1')).toBe(path)
    expect(threadWorktree(path, 'thread-1')).toBeUndefined()
    expect(threadWorktree(repo, 'thread-1')).toBe(path)

    git('worktree', 'remove', path)
    expect(threadWorktree(repo, 'thread-1')).toBeUndefined()
  })

  it('uses the newest link', () => {
    const { repo, add } = fixture()
    const older = add('older')
    const newer = add('newer')
    linkThreadWorktree(older, 'thread-1')
    linkThreadWorktree(newer, 'thread-1')
    utimesSync(join(repo, '.git', 'worktrees', 'older', 'clara-thread'), 1, 1)
    expect(threadWorktree(repo, 'thread-1')).toBe(newer)
  })

  it('keeps the link out of git status and loses it with the worktree', () => {
    const { repo, git, add } = fixture()
    const path = add('one')
    linkThreadWorktree(path, 'thread-1')
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: path, encoding: 'utf8' })).toBe('')
    git('worktree', 'remove', path)
    expect(threadWorktree(repo, 'thread-1')).toBeUndefined()
  })

  it('ignores a worktree whose folder was deleted by hand', () => {
    const { repo, add } = fixture()
    const path = add('one')
    linkThreadWorktree(path, 'thread-1')
    rmSync(path, { recursive: true })
    expect(threadWorktree(repo, 'thread-1')).toBeUndefined()
  })

  it('refuses to link a primary checkout or a plain directory', () => {
    const { root, repo } = fixture()
    expect(linkThreadWorktree(repo, 'thread-1')).toBe(false)
    expect(linkThreadWorktree(root, 'thread-1')).toBe(false)
    expect(threadWorktree(root, 'thread-1')).toBeUndefined()
  })

  it('unlinks only its own thread', () => {
    const { repo, add } = fixture()
    const path = add('one')
    linkThreadWorktree(path, 'thread-1')
    unlinkThreadWorktree(path, 'thread-2')
    expect(threadWorktree(repo, 'thread-1')).toBe(path)
    unlinkThreadWorktree(path, 'thread-1')
    expect(threadWorktree(repo, 'thread-1')).toBeUndefined()
  })
})

describe('ThreadWorktreeTracker', () => {
  it('reports each change once', () => {
    const { repo, git, add } = fixture()
    const onChange = vi.fn()
    const tracker = new ThreadWorktreeTracker(onChange)
    tracker.check('thread-1', repo)
    expect(onChange).not.toHaveBeenCalled()

    const path = add('one')
    linkThreadWorktree(path, 'thread-1')
    tracker.check('thread-1', repo)
    tracker.check('thread-1', repo)
    git('worktree', 'remove', path)
    tracker.check('thread-1', repo)

    expect(onChange.mock.calls).toEqual([
      ['thread-1', path],
      ['thread-1', undefined],
    ])
  })
})

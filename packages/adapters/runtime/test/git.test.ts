import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findFiles } from '../src/files.ts'
import { gitLog, vcsBase, vcsDiff, vcsInfo, vcsStatus, vcsSummary, worktrees } from '../src/git.ts'

function repository() {
  const directory = mkdtempSync(join(tmpdir(), 'clara-git-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: directory })
  git('init', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  writeFileSync(join(directory, 'readme.md'), 'first\n')
  git('add', 'readme.md')
  git('commit', '-m', 'initial commit')
  writeFileSync(join(directory, 'readme.md'), 'first\nsecond\n')
  writeFileSync(join(directory, 'new.txt'), 'new\n')
  mkdirSync(join(directory, 'src'))
  writeFileSync(join(directory, 'src', 'app.ts'), 'export const app = true\n')
  return directory
}

describe('Claude git helpers', () => {
  it('reports branch, base, status, and worktrees', async () => {
    const directory = repository()
    expect((await vcsInfo(directory)).data).toMatchObject({
      provider: 'git',
      branch: { current: 'main', default: 'main' },
    })
    expect((await vcsBase(directory)).data?.name).toBe('main')
    expect((await vcsStatus(directory)).data.map((entry) => entry.file)).toEqual([
      'new.txt',
      'readme.md',
      'src/app.ts',
    ])
    expect((await worktrees(directory)).map((entry) => entry.directory)).toContain(directory)
  })

  it('returns a null summary outside a git repository', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'clara-not-git-'))
    await expect(vcsSummary(directory)).resolves.toEqual({
      location: { directory },
      data: null,
    })
  })

  it('reports dirty and clean working trees', async () => {
    const directory = repository()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: directory })
    expect((await vcsSummary(directory)).data).toMatchObject({
      provider: 'git',
      branch: { current: 'main', default: 'main' },
      dirty: true,
    })

    git('add', '-A')
    git('commit', '-m', 'clean tree')
    expect((await vcsSummary(directory)).data?.dirty).toBe(false)

    writeFileSync(join(directory, 'staged.txt'), 'staged\n')
    git('add', 'staged.txt')
    expect((await vcsSummary(directory)).data?.dirty).toBe(true)
  })

  it('counts commits ahead of the merge base with the base branch', async () => {
    const directory = repository()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: directory })
    git('add', '-A')
    git('commit', '-m', 'main state')
    const initial = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory }).toString().trim()
    git('checkout', '-b', 'feature')
    writeFileSync(join(directory, 'feature.txt'), 'one\n')
    git('add', 'feature.txt')
    git('commit', '-m', 'feature one')
    writeFileSync(join(directory, 'feature.txt'), 'two\n')
    git('commit', '-am', 'feature two')

    const summary = await vcsSummary(directory)
    expect(summary.data).toEqual({
      provider: 'git',
      branch: { current: 'feature', default: 'main' },
      base: { name: 'main', ref: initial, source: 'default' },
      dirty: false,
      ahead: 2,
    })
  })

  it('returns null base and ahead in an empty repository', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'clara-git-empty-'))
    execFileSync('git', ['init', '-b', 'main'], { cwd: directory })

    expect((await vcsSummary(directory)).data).toMatchObject({
      provider: 'git',
      base: null,
      dirty: false,
      ahead: null,
    })
  })

  it('handles a detached HEAD without a current branch', async () => {
    const directory = repository()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: directory })
    git('add', '-A')
    git('commit', '-m', 'main state')
    git('checkout', '--detach', 'HEAD')

    const summary = await vcsSummary(directory)
    expect(summary.data?.provider).toBe('git')
    expect(summary.data?.branch.current).toBeUndefined()
    expect(summary.data?.base?.name).toBe('main')
    expect(summary.data?.dirty).toBe(false)
    expect(summary.data?.ahead).toBe(0)
  })

  it('summarizes a linked worktree', async () => {
    const directory = repository()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: directory })
    git('add', '-A')
    git('commit', '-m', 'main state')
    const linked = join(mkdtempSync(join(tmpdir(), 'clara-git-worktree-')), 'linked')
    git('worktree', 'add', '-b', 'linked', linked, 'main')
    writeFileSync(join(linked, 'readme.md'), 'linked change\n')

    const summary = await vcsSummary(linked)
    expect(summary.location).toEqual({ directory: linked })
    expect(summary.data).toMatchObject({
      provider: 'git',
      branch: { current: 'linked', default: 'main' },
      dirty: true,
      ahead: 0,
    })
  })

  it('builds a working diff with tracked and untracked files', async () => {
    const directory = repository()
    const diff = await vcsDiff(directory, { mode: 'working', context: 0 })
    expect(diff.data.find((entry) => entry.file === 'readme.md')).toMatchObject({
      status: 'modified',
      additions: 1,
      deletions: 0,
    })
    expect(diff.data.find((entry) => entry.file === 'new.txt')).toMatchObject({
      status: 'added',
      additions: 1,
    })
  })

  it('reads commits in the thread window', async () => {
    const directory = repository()
    const commits = await gitLog(directory, { since: 0 })
    expect(commits[0]).toMatchObject({ subject: 'initial commit' })
  })

  it('finds files for composer mentions', () => {
    const directory = repository()
    const matches = findFiles({ directory, query: 'app', type: 'file' })
    expect(matches.map((entry) => entry.path)).toContain(join(directory, 'src', 'app.ts'))
  })
})

import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findFiles } from '../src/files.ts'
import {
  gitLog,
  repositoryInfo,
  vcsBase,
  vcsDiff,
  vcsInfo,
  vcsStatus,
  vcsSummary,
} from '../src/git.ts'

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

function committedRepository() {
  const directory = repository()
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: directory, stdio: 'pipe' }).toString().trim()
  const commit = (message: string) => git('commit', '--allow-empty', '-m', message)
  git('add', '-A')
  commit('main state')
  return { directory, git, commit }
}

describe('Claude git helpers', () => {
  it('reports branch, base, and status', async () => {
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
  })

  it('returns a null summary outside a git repository', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'clara-not-git-'))
    await expect(vcsSummary(directory)).resolves.toEqual({
      location: { directory },
      data: null,
    })
  })

  it('fails instead of reporting no repository when the directory is missing', async () => {
    const directory = join(tmpdir(), 'clara-missing-worktree-that-does-not-exist')
    await expect(vcsSummary(directory)).rejects.toThrow(/Could not inspect the Git working tree/)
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

  it('counts commits ahead and behind the merge base with the base branch', async () => {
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
    git('checkout', 'main')
    writeFileSync(join(directory, 'main.txt'), 'main only\n')
    git('add', 'main.txt')
    git('commit', '-m', 'main moved')
    git('checkout', 'feature')

    const summary = await vcsSummary(directory)
    expect(summary.data).toEqual({
      provider: 'git',
      branch: { current: 'feature', default: 'main' },
      base: { name: 'main', ref: initial, source: 'reflog' },
      dirty: false,
      changedFiles: 0,
      ahead: 2,
      behind: 1,
      worktreeName: null,
      remote: null,
    })
  })

  it('treats work merged into the local base as landed, whatever the remote has', async () => {
    const { directory, git, commit } = committedRepository()
    const initial = git('rev-parse', 'HEAD')
    git('remote', 'add', 'origin', 'git@example.com:owner/repo.git')
    git('update-ref', 'refs/remotes/origin/main', initial)
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
    git('switch', '-c', 'task')
    commit('task work')
    expect((await vcsSummary(directory)).data).toMatchObject({ ahead: 1 })

    git('switch', 'main')
    git('merge', '--no-ff', '--no-edit', 'task')
    git('switch', 'task')
    expect((await vcsSummary(directory)).data).toMatchObject({
      base: { name: 'main' },
      ahead: 0,
      behind: 1,
    })
  })

  it('compares a branch with the feature branch it started from', async () => {
    const { directory, git, commit } = committedRepository()
    git('switch', '-c', 'feature')
    commit('feature work')
    git('switch', '-c', 'task')
    expect((await vcsSummary(directory)).data).toMatchObject({
      base: { name: 'feature', source: 'reflog' },
      ahead: 0,
    })
    commit('task work')
    expect((await vcsSummary(directory)).data?.ahead).toBe(1)
  })

  it('compares a worktree with the branch the primary checkout had out', async () => {
    const { git, commit } = committedRepository()
    git('switch', '-c', 'feature')
    commit('feature work')
    const linked = join(mkdtempSync(join(tmpdir(), 'clara-git-worktree-')), 'linked')
    git('worktree', 'add', '-b', 'task', linked)

    expect((await vcsSummary(linked)).data).toMatchObject({
      base: { name: 'feature', source: 'reflog' },
      ahead: 0,
    })
  })

  it('counts changed files, including untracked files and renames', async () => {
    const directory = repository()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: directory })
    git('add', '-A')
    git('commit', '-m', 'tracked files')
    git('mv', 'readme.md', 'renamed.md')
    writeFileSync(join(directory, 'extra.txt'), 'extra\n')

    const summary = await vcsSummary(directory)

    expect(summary.data?.dirty).toBe(true)
    expect(summary.data?.changedFiles).toBe(2)
  })

  it('reports the primary remote and whether fetch and push differ', async () => {
    const directory = repository()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: directory })
    git('remote', 'add', 'upstream', 'https://user:secret@example.com/upstream.git')
    git('remote', 'add', 'origin', 'git@github.com:kalenmike/clara.git')
    git('remote', 'set-url', '--push', 'origin', 'git@github.com:kalenmike/clara-fork.git')

    expect((await vcsSummary(directory)).data?.remote).toEqual({
      name: 'origin',
      fetch: 'git@github.com:kalenmike/clara.git',
      push: 'git@github.com:kalenmike/clara-fork.git',
    })

    git('config', 'branch.main.remote', 'upstream')

    expect((await vcsSummary(directory)).data?.remote).toEqual({
      name: 'upstream',
      fetch: 'https://example.com/upstream.git',
      push: 'https://example.com/upstream.git',
    })
  })

  it('reports no branch with the default branch in an empty repository', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'clara-git-empty-'))
    execFileSync('git', ['init', '-b', 'main'], { cwd: directory })

    expect((await vcsSummary(directory)).data).toMatchObject({
      provider: 'git',
      branch: { default: 'main' },
      base: null,
      dirty: false,
      changedFiles: 0,
      ahead: null,
      behind: null,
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
    expect(summary.data?.branch.detached).toMatch(/^[0-9a-f]{7}$/)
    expect(summary.data?.base?.name).toBe('main')
    expect(summary.data?.dirty).toBe(false)
    expect(summary.data?.ahead).toBe(0)
    expect(summary.data?.behind).toBe(0)
    expect(summary.data?.worktreeName).toBeNull()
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
      changedFiles: 1,
      ahead: 0,
      behind: 0,
      worktreeName: 'linked',
    })
  })

  it('reports an unborn worktree with the default branch and worktree name', async () => {
    const main = repository()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: main })
    git('add', '-A')
    git('commit', '-m', 'main state')
    const linked = join(mkdtempSync(join(tmpdir(), 'clara-git-worktree-')), 'fresh')
    git('worktree', 'add', '--orphan', '-b', 'fresh', linked)

    const summary = await vcsSummary(linked)

    expect(summary.data?.branch.current).toBeUndefined()
    expect(summary.data?.branch.detached).toBeUndefined()
    expect(summary.data?.branch.default).toBe('main')
    expect(summary.data?.worktreeName).toBe('fresh')
    expect(summary.data?.base).toBeNull()
    expect(summary.data?.ahead).toBeNull()
    expect(summary.data?.behind).toBeNull()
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

  it('keeps changes that have no text patch', async () => {
    const { directory, git, commit } = committedRepository()
    writeFileSync(join(directory, 'old logo.png'), Buffer.from([0, 1, 2]))
    writeFileSync(join(directory, 'moved.txt'), 'one\ntwo\nthree\n')
    writeFileSync(join(directory, 'gone.png'), Buffer.from([0, 9]))
    git('add', '-A')
    commit('assets')
    writeFileSync(join(directory, 'old logo.png'), Buffer.from([0, 3, 4]))
    git('mv', 'moved.txt', 'renamed.txt')
    git('rm', 'gone.png')
    writeFileSync(join(directory, 'empty.txt'), '')
    git('add', 'empty.txt')
    writeFileSync(join(directory, 'untracked.png'), Buffer.from([0, 5]))

    const diff = await vcsDiff(directory, { mode: 'working' })

    expect(diff.data.map(({ file, status }) => [file, status])).toEqual([
      ['empty.txt', 'added'],
      ['gone.png', 'deleted'],
      ['old logo.png', 'modified'],
      ['renamed.txt', 'modified'],
      ['untracked.png', 'added'],
    ])
    expect(diff.data.every((entry) => entry.additions + entry.deletions === 0)).toBe(true)
  })

  it('does not let renames push edited files past the limit', async () => {
    const { directory, git, commit } = committedRepository()
    mkdirSync(join(directory, 'a'))
    for (let index = 0; index < 205; index += 1) {
      writeFileSync(join(directory, 'a', `${index}.txt`), `file ${index}\n`)
    }
    writeFileSync(join(directory, 'z.txt'), 'before\n')
    git('add', '-A')
    commit('many files')
    git('mv', 'a', 'b')
    writeFileSync(join(directory, 'z.txt'), 'after\n')

    const renamed = await vcsDiff(directory, { mode: 'working' })
    expect(renamed.data).toHaveLength(206)
    expect(renamed.data.at(-1)).toMatchObject({ file: 'z.txt', additions: 1 })

    for (let index = 0; index < 205; index += 1) {
      writeFileSync(join(directory, 'b', `${index}.txt`), 'edited\n')
    }
    const edited = await vcsDiff(directory, { mode: 'working' })
    expect(edited.data).toHaveLength(200)
  })

  it('reads status and paths from the header, not from changed text', async () => {
    const { directory, git, commit } = committedRepository()
    writeFileSync(join(directory, 'a note é.md'), 'keep\n-- old\n')
    git('add', '-A')
    commit('note')
    writeFileSync(join(directory, 'a note é.md'), 'keep\n++ deleted file mode\n')

    const diff = await vcsDiff(directory, { mode: 'working' })

    expect(diff.data).toMatchObject([
      { file: 'a note é.md', status: 'modified', additions: 1, deletions: 1 },
    ])
  })

  it('reads commits on the branch since the base commit', async () => {
    const directory = repository()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: directory })
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory }).toString().trim()
    git('add', '-A')
    git('commit', '-m', 'branch state')

    const commits = await gitLog(directory, { base })
    expect(commits).toHaveLength(1)
    expect(commits[0]).toMatchObject({ subject: 'branch state' })
    await expect(gitLog(directory, { base: 'main; rm -rf /' })).rejects.toThrow(/base commit/)
  })

  it('finds files for composer mentions', () => {
    const directory = repository()
    const matches = findFiles({ directory, query: 'app', type: 'file' })
    expect(matches.map((entry) => entry.path)).toContain(join(directory, 'src', 'app.ts'))
  })
})

describe('repositoryInfo', () => {
  it('reports origin without credentials, whatever branch is checked out', async () => {
    const { directory, git } = committedRepository()
    git('remote', 'add', 'upstream', 'https://example.com/upstream/demo.git')
    git('remote', 'add', 'origin', 'https://me:secret@example.com/me/demo.git')
    git('config', 'branch.main.remote', 'upstream')
    expect(await repositoryInfo(directory)).toEqual({ remote: 'https://example.com/me/demo.git' })
  })

  it('names the folder inside the repository', async () => {
    const { directory, git } = committedRepository()
    git('remote', 'add', 'work', 'git@example.com:me/demo.git')
    expect(await repositoryInfo(join(directory, 'src'))).toEqual({
      remote: 'git@example.com:me/demo.git',
      subpath: 'src',
    })
  })

  it('reports nothing without one clear remote', async () => {
    const { directory, git } = committedRepository()
    expect(await repositoryInfo(directory)).toBeUndefined()
    git('remote', 'add', 'one', 'https://example.com/a/demo.git')
    git('remote', 'add', 'two', 'https://example.com/b/demo.git')
    expect(await repositoryInfo(directory)).toBeUndefined()
    expect(await repositoryInfo(mkdtempSync(join(tmpdir(), 'clara-plain-')))).toBeUndefined()
  })
})

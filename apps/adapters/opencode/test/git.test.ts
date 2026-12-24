import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  gitAheadCommand,
  gitBehindCommand,
  gitLocalBaseCommand,
  gitLogCommand,
  gitMergeBaseCommand,
  gitSummaryDetailsCommand,
  parseCommitCount,
  parseGitLog,
  parseGitSummaryDetails,
  parseLocalBase,
  parseRepository,
} from '../src/git.ts'

describe('openCode adapter git helpers', () => {
  it('builds a fixed git log command from the base commit', () => {
    const command = gitLogCommand({ base: 'abc1234' })
    expect(command).toContain('git log abc1234..HEAD')
    expect(command).toContain('-n 10')
    expect(command).not.toContain('--since')
    expect(() => gitLogCommand({ base: 'main; rm -rf /' })).toThrow()
    expect(() => gitLogCommand({ base: 'HEAD^' })).toThrow()
    expect(() => gitLogCommand({ base: '' })).toThrow()
  })

  it('builds fixed commit count commands and rejects unsafe refs', () => {
    expect(gitAheadCommand('abc1234')).toBe('git rev-list --count abc1234..HEAD')
    expect(gitAheadCommand('0123456789abcdef0123456789abcdef01234567')).toBe(
      'git rev-list --count 0123456789abcdef0123456789abcdef01234567..HEAD'
    )
    expect(() => gitAheadCommand('main; rm -rf /')).toThrow()
    expect(() => gitAheadCommand('HEAD^')).toThrow()
    expect(() => gitAheadCommand('')).toThrow()

    expect(gitBehindCommand('main')).toBe('git rev-list --count HEAD..main')
    expect(gitBehindCommand('release/2026.01')).toBe('git rev-list --count HEAD..release/2026.01')
    expect(() => gitBehindCommand('main; rm -rf /')).toThrow()
    expect(() => gitBehindCommand('main..other')).toThrow()
    expect(() => gitBehindCommand('main//other')).toThrow()
    expect(() => gitBehindCommand('-x')).toThrow()
    expect(() => gitBehindCommand('')).toThrow()

    expect(gitMergeBaseCommand('main')).toBe('git merge-base HEAD main')
    expect(gitMergeBaseCommand('refs/remotes/origin/main')).toBe(
      'git merge-base HEAD refs/remotes/origin/main'
    )
    expect(() => gitMergeBaseCommand('main; rm -rf /')).toThrow()
    expect(() => gitMergeBaseCommand('refs/remotes/origin/../main')).toThrow()
    expect(() => gitMergeBaseCommand('refs/remotes/origin//main')).toThrow()
    expect(() => gitMergeBaseCommand('-x')).toThrow()
    expect(() => gitMergeBaseCommand('HEAD^')).toThrow()
    expect(() => gitMergeBaseCommand('')).toThrow()
  })

  it('reads the local base of a worktree through one shell command', () => {
    const root = mkdtempSync(join(tmpdir(), 'clara-opencode-base-'))
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
    git('init', '-b', 'main')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    git('commit', '--allow-empty', '-m', 'initial')
    git('switch', '-c', 'feature')
    git('worktree', 'add', '-b', 'task', join(root, 'task'))

    const read = (cwd: string) =>
      parseLocalBase(
        execFileSync('sh', ['-c', gitLocalBaseCommand()], { cwd, encoding: 'utf8' }),
        'main'
      )

    expect(read(join(root, 'task'))).toEqual({ name: 'feature', source: 'reflog' })
    expect(read(root)).toEqual({ name: 'main', source: 'reflog' })
    git('switch', 'main')
    expect(read(root)).toEqual({ name: 'main', source: 'default' })
    git('switch', '--detach')
    expect(read(root)).toEqual({ name: 'main', source: 'default' })
  })

  it('parses only numeric commit counts', () => {
    expect(parseCommitCount('3\n')).toBe(3)
    expect(parseCommitCount('0\n')).toBe(0)
    expect(parseCommitCount('fatal: bad revision')).toBeNull()
    expect(parseCommitCount('')).toBeNull()
  })

  it('parses detached, worktree, and primary remote summary details', () => {
    const output = [
      '__CLARA_VCS_REF__',
      'HEAD',
      '__CLARA_VCS_HEAD__',
      '9f4c2a1',
      '__CLARA_VCS_SYMBOLIC__',
      '__CLARA_VCS_TOP__',
      '/work/wt-name',
      '__CLARA_VCS_GITDIR__',
      '/main/.git/worktrees/wt-name',
      '__CLARA_VCS_COMMON__',
      '/main/.git',
      '__CLARA_VCS_UPSTREAM__',
      'upstream/topic',
      '__CLARA_VCS_REMOTES__',
      'origin\tgit@github.com:kalenmike/clara.git (fetch)',
      'origin\tgit@github.com:kalenmike/clara.git (push)',
      'upstream\thttps://token@example.com/upstream.git (fetch)',
      'upstream\thttps://example.com/upstream-push.git (push)',
      '__CLARA_VCS_DONE__',
    ].join('\n')

    expect(parseGitSummaryDetails(output, '/work/wt-name')).toEqual({
      detached: '9f4c2a1',
      worktreeName: 'wt-name',
      remote: {
        name: 'upstream',
        fetch: 'https://example.com/upstream.git',
        push: 'https://example.com/upstream-push.git',
      },
    })
  })

  it('parses an unborn branch and hides the main checkout worktree name', () => {
    const output = [
      '__CLARA_VCS_REF__',
      'HEAD',
      '__CLARA_VCS_HEAD__',
      '__CLARA_VCS_SYMBOLIC__',
      'main',
      '__CLARA_VCS_TOP__',
      '/work/repo',
      '__CLARA_VCS_GITDIR__',
      '/work/repo/.git',
      '__CLARA_VCS_COMMON__',
      '/work/repo/.git',
      '__CLARA_VCS_UPSTREAM__',
      '__CLARA_VCS_REMOTES__',
      'origin\tgit@github.com:kalenmike/clara.git (fetch)',
      'origin\tgit@github.com:kalenmike/clara.git (push)',
      '__CLARA_VCS_DONE__',
    ].join('\n')

    expect(parseGitSummaryDetails(output, '/work/repo')).toEqual({
      unbornBranch: 'main',
      worktreeName: null,
      remote: {
        name: 'origin',
        fetch: 'git@github.com:kalenmike/clara.git',
        push: 'git@github.com:kalenmike/clara.git',
      },
    })
  })

  it('builds a fixed summary command', () => {
    const command = gitSummaryDetailsCommand()
    expect(command).toContain('git symbolic-ref --short HEAD')
    expect(command).toContain('git remote -v')
    expect(command).not.toContain('; rm')
  })

  it('parses the record format and skips invalid hashes', () => {
    const separator = '\x1f'
    const record = '\x1e'
    const text = [
      ['abc1234', 'Ada', 'ada@example.com', '2026-01-01T00:00:00.000Z', 'feat: one', 'body'],
      ['not-a-hash', 'Bad', 'bad@example.com', '2026-01-01T00:00:00.000Z', 'bad', ''],
    ]
      .map((fields) => fields.join(separator))
      .join(record)
    expect(parseGitLog(text)).toEqual([
      {
        hash: 'abc1234',
        authorName: 'Ada',
        authorEmail: 'ada@example.com',
        authoredAt: '2026-01-01T00:00:00.000Z',
        subject: 'feat: one',
        body: 'body',
      },
    ])
  })
})

describe('parseRepository', () => {
  it('prefers origin and keeps the folder inside the repository', () => {
    const output = [
      'upstream\thttps://example.com/upstream/demo.git (fetch)',
      'upstream\thttps://example.com/upstream/demo.git (push)',
      'origin\thttps://me:secret@example.com/me/demo.git (fetch)',
      'origin\thttps://me:secret@example.com/me/demo.git (push)',
      '__CLARA_REPO_PREFIX__apps/web/',
    ].join('\n')
    expect(parseRepository(output)).toEqual({
      remote: 'https://example.com/me/demo.git',
      subpath: 'apps/web',
    })
  })

  it('reports nothing for a folder without a remote', () => {
    expect(parseRepository('__CLARA_REPO_PREFIX__\n')).toBeUndefined()
  })
})

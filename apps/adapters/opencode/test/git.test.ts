import { describe, expect, it } from 'vitest'
import {
  gitAheadCommand,
  gitLogCommand,
  gitSummaryDetailsCommand,
  parseCommitCount,
  parseGitLog,
  parseGitSummaryDetails,
} from '../src/git.ts'

describe('openCode adapter git helpers', () => {
  it('builds a fixed command from the session window', () => {
    const command = gitLogCommand({
      since: Date.UTC(2026, 0, 1),
      until: Date.UTC(2026, 0, 2),
    })
    expect(command).toContain('git log --since=2026-01-01T00:00:00.000Z')
    expect(command).toContain('--until=2026-01-02T00:00:00.000Z')
    expect(command).toContain('-n 10')
  })

  it('builds a fixed commit count command and rejects non-hex refs', () => {
    expect(gitAheadCommand('abc1234')).toBe('git rev-list --count abc1234..HEAD')
    expect(gitAheadCommand('0123456789abcdef0123456789abcdef01234567')).toBe(
      'git rev-list --count 0123456789abcdef0123456789abcdef01234567..HEAD'
    )
    expect(() => gitAheadCommand('main; rm -rf /')).toThrow()
    expect(() => gitAheadCommand('HEAD^')).toThrow()
    expect(() => gitAheadCommand('')).toThrow()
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

import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraVcsFileStatus, ClaraVcsSummary } from '@clara/api-contract'
import { GitChangesPanel } from '@/components/layout/git-panel'

const git = vi.hoisted(() => ({
  summaryQuery: {
    data: null as ClaraVcsSummary | null | undefined,
    isPending: false,
    isError: false,
    error: undefined as unknown,
    refetch: vi.fn(),
  },
  changesQuery: {
    data: [] as ClaraVcsFileStatus[],
    isPending: false,
    isError: false,
    error: undefined as unknown,
    refetch: vi.fn(),
  },
  changesCalls: [] as Array<{
    directory: string | undefined
    base: string | undefined
    harnessID: string | undefined
  }>,
}))

vi.mock('@/features/git/use-git', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/git/use-git')>()),
  useVcsSummary: () => git.summaryQuery,
  useGitChanges: (directory: string | undefined, base: string | undefined, harnessID?: string) => {
    git.changesCalls.push({ directory, base, harnessID })
    return git.changesQuery
  },
}))

function summary(overrides: Partial<ClaraVcsSummary> = {}): ClaraVcsSummary {
  return {
    provider: 'git',
    branch: { current: 'feat/git-dock', default: 'main' },
    base: { name: 'main', ref: 'abc123def456', source: 'default' },
    dirty: false,
    changedFiles: 0,
    ahead: 0,
    behind: 0,
    worktreeName: null,
    remote: null,
    ...overrides,
  }
}

function render() {
  return renderToStaticMarkup(<GitChangesPanel directory="/work/repo" harnessID="harness-1" />)
}

describe('GitChangesPanel', () => {
  beforeEach(() => {
    git.summaryQuery.data = summary()
    git.summaryQuery.isPending = false
    git.summaryQuery.isError = false
    git.summaryQuery.error = undefined
    git.changesQuery.data = []
    git.changesQuery.isPending = false
    git.changesQuery.isError = false
    git.changesQuery.error = undefined
    git.changesQuery.refetch.mockClear()
    git.changesCalls.length = 0
  })

  it('queries changes from the base commit ref without repeating the branch line', () => {
    const html = render()

    expect(git.changesCalls).toEqual([
      { directory: '/work/repo', base: 'abc123def456', harnessID: 'harness-1' },
    ])
    expect(html).not.toContain('←')
    expect(html).not.toContain('abc123def456')
  })

  it('falls back to the default branch when there is no base', () => {
    git.summaryQuery.data = summary({ base: null })

    render()

    expect(git.changesCalls).toEqual([
      { directory: '/work/repo', base: 'main', harnessID: 'harness-1' },
    ])
  })

  it('uses no base ref when both base and default branch are absent', () => {
    git.summaryQuery.data = summary({ base: null, branch: {} })

    render()

    expect(git.changesCalls).toEqual([
      { directory: '/work/repo', base: undefined, harnessID: 'harness-1' },
    ])
  })

  it('lists files by churn with their line counts, leaving out a zero side', () => {
    git.changesQuery.data = [
      { file: 'README.md', additions: 1, deletions: 0, status: 'added' },
      { file: 'src/app/main.ts', additions: 40, deletions: 12, status: 'modified' },
    ]

    const html = render()

    expect(html.indexOf('main.ts')).toBeLessThan(html.indexOf('README.md'))
    expect(html).toContain('> src/app</span>')
    expect(html).toContain('>+41<')
    expect(html).toContain('>−12<')
    expect(html).not.toContain('−0')
  })
})

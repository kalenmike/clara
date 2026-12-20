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

vi.mock('@/features/git/use-git', () => ({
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

  it('queries changes from the base commit ref while showing the base branch name', () => {
    const html = render()

    expect(git.changesCalls).toEqual([
      { directory: '/work/repo', base: 'abc123def456', harnessID: 'harness-1' },
    ])
    expect(html).toContain('feat/git-dock ← main')
    expect(html).not.toContain('abc123def456')
  })

  it('falls back to the default branch when there is no base', () => {
    git.summaryQuery.data = summary({ base: null })

    const html = render()

    expect(git.changesCalls).toEqual([
      { directory: '/work/repo', base: 'main', harnessID: 'harness-1' },
    ])
    expect(html).toContain('feat/git-dock ← main')
  })

  it('uses no base ref when both base and default branch are absent', () => {
    git.summaryQuery.data = summary({ base: null, branch: {} })

    const html = render()

    expect(git.changesCalls).toEqual([
      { directory: '/work/repo', base: undefined, harnessID: 'harness-1' },
    ])
    expect(html).toContain('no branch ← HEAD')
  })
})

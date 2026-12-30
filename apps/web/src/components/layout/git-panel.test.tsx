import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraVcsFileStatus, ClaraVcsSummary } from '@clara/api-contract'
import { GitChangesTotal } from '@/components/layout/git-panel'

const git = vi.hoisted(() => ({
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

function render(summaryOverrides: Partial<ClaraVcsSummary> = {}) {
  return renderToStaticMarkup(
    <GitChangesTotal
      directory="/work/repo"
      harnessID="harness-1"
      summary={summary(summaryOverrides)}
    />
  )
}

describe('GitChangesTotal', () => {
  beforeEach(() => {
    git.changesQuery.data = []
    git.changesQuery.isPending = false
    git.changesQuery.isError = false
    git.changesQuery.error = undefined
    git.changesQuery.refetch.mockClear()
    git.changesCalls.length = 0
  })

  it('queries changes from the base commit ref', () => {
    render()

    expect(git.changesCalls).toEqual([
      { directory: '/work/repo', base: 'abc123def456', harnessID: 'harness-1' },
    ])
  })

  it('falls back to the default branch when there is no base', () => {
    render({ base: null })

    expect(git.changesCalls).toEqual([
      { directory: '/work/repo', base: 'main', harnessID: 'harness-1' },
    ])
  })

  it('uses no base ref when both base and default branch are absent', () => {
    render({ base: null, branch: {} })

    expect(git.changesCalls).toEqual([
      { directory: '/work/repo', base: undefined, harnessID: 'harness-1' },
    ])
  })

  it('shows only the total churn bar, not individual file rows', () => {
    git.changesQuery.data = [
      { file: 'README.md', additions: 1, deletions: 0, status: 'added' },
      { file: 'src/app/main.ts', additions: 40, deletions: 12, status: 'modified' },
    ]

    const html = render()

    expect(html).toContain('>+41<')
    expect(html).toContain('>−12<')
    expect(html).not.toContain('README.md')
    expect(html).not.toContain('main.ts')
    expect(html).not.toContain('src/app')
  })

  it('renders nothing when there are no changes', () => {
    expect(render()).toBe('')
  })

  it('shows a compact retry when change totals fail to load', () => {
    git.changesQuery.isError = true
    git.changesQuery.error = new Error('git diff failed')

    const html = render()

    expect(html).toContain('Could not load changes.')
    expect(html).toContain('Retry')
  })
})

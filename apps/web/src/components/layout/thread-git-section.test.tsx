import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraVcsSummary } from '@clara/api-contract'
import { ThreadGitSection } from '@/components/layout/thread-git-section'

vi.mock('@/components/layout/thread-vcs-section', () => ({
  ThreadVcsSection: () => <div>Git summary content</div>,
}))

vi.mock('@/components/layout/git-panel', () => ({
  GitChangesTotal: () => <div>Git changes total</div>,
  GitCommitsPanel: () => <div>Git commits content</div>,
}))

const vcs = vi.hoisted(() => ({
  data: undefined as ClaraVcsSummary | null | undefined,
  isPending: false,
  isError: false,
}))

vi.mock('@/features/git/use-git', () => ({
  useVcsSummary: () => vcs,
}))

function summary(overrides: Partial<ClaraVcsSummary> = {}): ClaraVcsSummary {
  return {
    provider: 'git',
    branch: { current: 'feature', default: 'main' },
    base: { name: 'main', ref: 'abc123', source: 'default' },
    dirty: true,
    changedFiles: 1,
    ahead: 1,
    behind: 0,
    ...overrides,
  }
}

function render(accordions?: Record<string, boolean>) {
  if (accordions) {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) =>
          key === 'clara.sidePanelAccordions' ? JSON.stringify(accordions) : null,
      },
    })
  }
  const queryClient = new QueryClient()
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <ThreadGitSection directory="/work/repo" harnessID="harness-1" />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vcs.data = summary()
  vcs.isPending = false
  vcs.isError = false
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ThreadGitSection', () => {
  it('starts expanded with the summary and change total above collapsed Commits', () => {
    const html = render()

    expect(html).toContain('aria-label="Git"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('Git summary content')
    expect(html).toContain('Git changes total')
    expect(html).toContain('>Commits</span>')
    expect(html).not.toContain('>Changes</span>')
    expect(html).not.toContain('>Info</button>')
    expect(html).toContain('title="Refresh git"')
    expect(html.indexOf('Git summary content')).toBeLessThan(html.indexOf('Git changes total'))
    expect(html.indexOf('Git changes total')).toBeLessThan(html.indexOf('>Commits</span>'))
    expect(html).not.toContain('role="tablist"')
  })

  it('leaves Commits unmounted until its sub-accordion opens', () => {
    const html = render()

    expect(html).not.toContain('Git commits content')
  })

  it('mounts an opened Commits view inside a scroll area of at most ten lines', () => {
    const html = render({ gitCommits: true })

    expect(html).toContain('Git commits content')
    expect(html).toMatch(/max-h-40[^"]*overflow-y-auto/)
  })

  it.each([
    ['no repository', null, false, false],
    ['a summary still loading', undefined, false, false],
    ['a clean tree with no commits', summary({ dirty: false, ahead: 0 }), false, false],
    ['uncommitted changes only', summary({ ahead: 0 }), true, false],
    ['uncommitted changes without a base', summary({ base: null, ahead: null }), true, false],
    ['commits on a clean tree', summary({ dirty: false }), true, true],
    ['an unknown working tree state', summary({ dirty: null, ahead: 0 }), true, false],
  ])('shows the change total and Commits only for %s', (_name, data, total, commits) => {
    vcs.data = data

    const html = render({ gitCommits: true })

    expect(html).toContain('Git summary content')
    expect(html.includes('Git changes total')).toBe(total)
    expect(html.includes('>Commits</span>')).toBe(commits)
  })

  it('hides the change total and Commits while the Git section is closed', () => {
    vcs.data = summary({ changedFiles: 3, ahead: 2 })

    const html = render({ git: false, gitCommits: true })

    expect(html).not.toContain('Git changes total')
    expect(html).not.toContain('Git commits content')
    expect(html).toContain('3 changed · 2 commits')
  })

  it('counts commits beside their list', () => {
    vcs.data = summary({ ahead: 2 })

    expect(render()).toMatch(/>Commits<\/span><span[^>]*><span[^>]*>2</)
  })

  it('shows the branch state instead of Refresh in a closed header', () => {
    vcs.data = summary({ changedFiles: 3, ahead: 2 })

    const html = render({ git: false, gitCommits: true })

    expect(html).toContain('3 changed · 2 commits')
    expect(html).not.toContain('Refresh git')
  })

  it('hides the change total and Commits when the summary fails, even with stale data', () => {
    vcs.isError = true

    const html = render()

    expect(html).toContain('Git summary content')
    expect(html).not.toContain('Git changes total')
    expect(html).not.toContain('>Commits</span>')
  })
})

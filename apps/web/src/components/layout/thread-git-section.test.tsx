import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraVcsSummary } from '@clara/api-contract'
import { ThreadGitSection } from '@/components/layout/thread-git-section'

vi.mock('@/components/layout/thread-vcs-section', () => ({
  ThreadVcsSection: () => <div>Git summary content</div>,
}))

vi.mock('@/components/layout/git-panel', () => ({
  GitChangesPanel: () => <div>Git changes content</div>,
  GitCommitsPanel: () => <div>Git commits content</div>,
}))

const vcs = vi.hoisted(() => ({
  data: undefined as ClaraVcsSummary | null | undefined,
  isPending: false,
  isError: false,
}))

vi.mock('@/features/git/use-git', () => ({ useVcsSummary: () => vcs }))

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
  it('starts expanded with the summary above collapsed Changes and Commits sub-accordions', () => {
    const html = render()

    expect(html).toContain('aria-label="Git"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Changes</span>')
    expect(html).toContain('>Commits</span>')
    expect(html).not.toContain('>Info</button>')
    expect(html).toContain('Git summary content')
    expect(html).toContain('title="Refresh git"')
    expect(html.indexOf('Git summary content')).toBeLessThan(html.indexOf('>Changes</span>'))
    expect(html.indexOf('Git summary content')).toBeLessThan(html.indexOf('>Commits</span>'))
    expect(html).not.toContain('role="tablist"')
  })

  it('leaves changes and commits unmounted until their sub-accordion opens', () => {
    const html = render()

    expect(html).not.toContain('Git changes content')
    expect(html).not.toContain('Git commits content')
  })

  it('mounts an opened view inside a fixed ten-line scroll area', () => {
    const html = render({ gitChanges: true })

    expect(html).toContain('Git changes content')
    expect(html).not.toContain('Git commits content')
    expect(html).toMatch(/h-40[^"]*overflow-y-auto|overflow-y-auto[^"]*h-40/)
  })

  it('mounts only the opened Commits sub-accordion when Changes stays closed', () => {
    const html = render({ gitCommits: true })

    expect(html).not.toContain('Git changes content')
    expect(html).toContain('Git commits content')
  })

  it.each([
    ['no repository', null, false, false],
    ['a summary still loading', undefined, false, false],
    ['a clean tree with no commits', summary({ dirty: false, ahead: 0 }), false, false],
    ['uncommitted changes only', summary({ ahead: 0 }), true, false],
    ['uncommitted changes without a base', summary({ base: null, ahead: null }), true, false],
    ['commits on a clean tree', summary({ dirty: false }), true, true],
    ['an unknown working tree state', summary({ dirty: null, ahead: 0 }), true, false],
  ])('shows only useful sub-accordions for %s', (_name, data, changes, commits) => {
    vcs.data = data

    const html = render({ gitChanges: true, gitCommits: true })

    expect(html).toContain('Git summary content')
    expect(html.includes('>Changes</span>')).toBe(changes)
    expect(html.includes('>Commits</span>')).toBe(commits)
  })

  it('hides both sub-accordions when the summary fails, even with stale data', () => {
    vcs.isError = true

    const html = render()

    expect(html).toContain('Git summary content')
    expect(html).not.toContain('>Changes</span>')
    expect(html).not.toContain('>Commits</span>')
  })
})

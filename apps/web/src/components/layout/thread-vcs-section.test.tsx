import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraVcsSummary } from '@clara/api-contract'
import { ThreadVcsSection } from '@/components/layout/thread-vcs-section'

const vcs = vi.hoisted(() => ({
  data: null as ClaraVcsSummary | null | undefined,
  isPending: false,
  isError: false,
  error: undefined as unknown,
  refetch: vi.fn(),
}))

vi.mock('@/features/git/use-git', () => ({
  useVcsSummary: () => vcs,
}))

function render(directory = '/work/repo') {
  return renderToStaticMarkup(<ThreadVcsSection directory={directory} harnessID="harness-1" />)
}

function summary(overrides: Partial<ClaraVcsSummary> = {}): ClaraVcsSummary {
  return {
    provider: 'git',
    branch: { current: 'main', default: 'main' },
    base: { name: 'main', ref: 'abc123', source: 'default' },
    dirty: false,
    changedFiles: 0,
    ahead: 0,
    behind: 0,
    worktreeName: null,
    remote: null,
    ...overrides,
  }
}

describe('ThreadVcsSection', () => {
  beforeEach(() => {
    vcs.data = undefined
    vcs.isPending = false
    vcs.isError = false
    vcs.error = undefined
    vcs.refetch.mockClear()
  })

  it('shows skeleton lines while pending without a provider heading', () => {
    vcs.isPending = true

    const html = render()

    expect(html).toContain('aria-busy="true"')
    expect(html).not.toContain('Version Control')
    expect(html).not.toContain('No version control exists.')
  })

  it('shows the error and Retry action instead of claiming no repository', () => {
    vcs.isError = true
    vcs.error = new Error('hub unreachable')

    const html = render()

    expect(html).toContain('hub unreachable')
    expect(html).toContain('Retry')
    expect(html).not.toContain('No version control exists.')
  })

  it('reports when no version control exists', () => {
    vcs.data = null

    const html = render()

    expect(html).toContain('No version control exists.')
  })

  it('reports no version control when the thread has no directory', () => {
    vcs.isPending = true

    const html = renderToStaticMarkup(<ThreadVcsSection directory={undefined} />)

    expect(html).toContain('No version control exists.')
    expect(html).not.toContain('aria-busy')
  })

  it('lays out status, head, base, behind, commits, worktree, and dimmed remote in order', () => {
    vcs.data = summary({
      branch: { current: 'feat/auth', default: 'main' },
      ahead: 4,
      behind: 2,
      remote: {
        name: 'origin',
        fetch: 'git@github.com:kalenmike/clara.git',
        push: 'git@github.com:kalenmike/clara.git',
      },
    })

    const html = render()

    expect(html).toContain('aria-label="Clean"')
    expect(html).not.toContain('>Clean<')
    expect(html).not.toContain('>Git<')
    expect(html).toContain('feat/auth')
    expect(html).toContain('← main')
    expect(html).toContain('↓2 behind')
    expect(html).toContain('+4 commits')
    expect(html).toContain('git@github.com:kalenmike/clara.git')
    expect(html).toContain('class="text-muted-foreground"> ← main</span>')
    expect(html).toContain('flex min-w-0 items-center gap-1.5 text-muted-foreground')
    expect(html).not.toContain('fetch')
    expect(html).not.toContain('push')
    expect(html).not.toContain('no commits')
    expect(html).toContain('<svg')
    expect(html).not.toContain('✓')
    expect(html).not.toContain('✕')
    expect(html.indexOf('feat/auth')).toBeLessThan(html.indexOf('← main'))
    expect(html.indexOf('← main')).toBeLessThan(html.indexOf('↓2 behind'))
    expect(html.indexOf('↓2 behind')).toBeLessThan(html.indexOf('+4 commits'))
    expect(html.indexOf('+4 commits')).toBeLessThan(
      html.indexOf('git@github.com:kalenmike/clara.git')
    )
    expect(html).not.toContain('No version control exists.')
  })

  it('shows worktree, commits, and separate fetch/push lines below the summary', () => {
    vcs.data = summary({
      branch: { current: 'feat/auth', default: 'main' },
      dirty: true,
      changedFiles: 3,
      ahead: 4,
      behind: 0,
      worktreeName: 'wt-name',
      remote: {
        name: 'origin',
        fetch: 'git@github.com:kalenmike/clara.git',
        push: 'git@github.com:kalenmike/clara-fork.git',
      },
    })

    const html = render()

    expect(html).toContain('aria-label="3 dirty"')
    expect(html).not.toContain('>3 dirty<')
    expect(html).not.toContain('behind')
    expect(html).toContain('fetch')
    expect(html).toContain('push')
    expect(html).toContain('git@github.com:kalenmike/clara.git')
    expect(html).toContain('git@github.com:kalenmike/clara-fork.git')
    expect(html).toContain('feat/auth')
    expect(html).toContain('← main')
    expect(html).toContain('wt-name')
    expect(html).toContain('+4 commits')
    expect(html.indexOf('feat/auth')).toBeLessThan(html.indexOf('wt-name'))
    expect(html.indexOf('wt-name')).toBeLessThan(html.indexOf('fetch'))
    expect(html.indexOf('wt-name')).toBeLessThan(html.indexOf('+4 commits'))
  })

  it('shows no commits when there are none ahead and omits unknown behind', () => {
    vcs.data = summary({ behind: null })

    const html = render()

    expect(html).toContain('aria-label="Clean"')
    expect(html).toContain('main')
    expect(html).toContain('no commits')
    expect(html).not.toContain('behind')
    expect(html).not.toContain('—')
  })

  it('shows a detached HEAD with its short hash and base', () => {
    vcs.data = summary({
      branch: { default: 'main', detached: '9f4c2a1' },
      base: { name: 'main', ref: 'abc123', source: 'default' },
    })

    const html = render()

    expect(html).toContain('detached @9f4c2a1')
    expect(html).toContain('← main')
    expect(html).toContain('aria-label="Clean"')
    expect(html).toContain('no commits')
  })

  it('shows no branch with the default base, worktree name, and dirty icon', () => {
    vcs.data = summary({
      branch: { default: 'main' },
      base: null,
      dirty: true,
      changedFiles: 2,
      ahead: null,
      behind: null,
      worktreeName: 'wt-name',
    })

    const html = render()

    expect(html).toContain('no branch')
    expect(html).toContain('← main')
    expect(html).toContain('wt-name')
    expect(html).toContain('aria-label="2 dirty"')
    expect(html).toContain('no commits')
  })

  it('shows a singular commit count and unknown fallbacks', () => {
    vcs.data = summary({
      ahead: 1,
      behind: 1,
    })
    const single = render()
    expect(single).toContain('+1 commit')
    expect(single).toContain('↓1 behind')

    vcs.data = summary({ dirty: null, ahead: null, behind: null })
    const html = render()
    expect(html).toContain('no commits')
    expect(html).not.toContain('aria-label="Clean"')
    expect(html).not.toContain('aria-label="Dirty"')
    expect(html).not.toContain('behind')
  })

  it('uses the default base fallback without a provider heading', () => {
    vcs.data = summary({
      provider: 'mercurial',
      branch: { current: 'default', default: 'main' },
      base: null,
    })

    const html = render()

    expect(html).not.toContain('Mercurial')
    expect(html).toContain('default')
    expect(html).toContain('← main')
  })
})

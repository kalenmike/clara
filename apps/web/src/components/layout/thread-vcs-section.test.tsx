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

  it('shows a loading heading with skeleton lines while pending', () => {
    vcs.isPending = true

    const html = render()

    expect(html).toContain('Version Control')
    expect(html).toContain('aria-busy="true"')
    expect(html).not.toContain('No version control exists.')
  })

  it('shows the error and Retry action instead of claiming no repository', () => {
    vcs.isError = true
    vcs.error = new Error('hub unreachable')

    const html = render()

    expect(html).toContain('Version Control')
    expect(html).toContain('hub unreachable')
    expect(html).toContain('Retry')
    expect(html).not.toContain('No version control exists.')
  })

  it('reports when no version control exists', () => {
    vcs.data = null

    const html = render()

    expect(html).toContain('Version Control')
    expect(html).toContain('No version control exists.')
  })

  it('reports no version control when the thread has no directory', () => {
    vcs.isPending = true

    const html = renderToStaticMarkup(<ThreadVcsSection directory={undefined} />)

    expect(html).toContain('Version Control')
    expect(html).toContain('No version control exists.')
    expect(html).not.toContain('aria-busy')
  })

  it('shows the provider, status icon, branch, commits, and dimmed remote last', () => {
    vcs.data = summary({
      branch: { current: 'feat/auth', default: 'main' },
      ahead: 4,
      remote: {
        name: 'origin',
        fetch: 'git@github.com:kalenmike/clara.git',
        push: 'git@github.com:kalenmike/clara.git',
      },
    })

    const html = render()

    expect(html).toContain('Git')
    expect(html).toContain('aria-label="Clean"')
    expect(html).not.toContain('>Clean<')
    expect(html).toContain('feat/auth')
    expect(html).toContain('← main')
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
    expect(html.indexOf('feat/auth')).toBeLessThan(
      html.indexOf('git@github.com:kalenmike/clara.git')
    )
    expect(html).not.toContain('No version control exists.')
  })

  it('shows fetch and push separately below the summary when they differ', () => {
    vcs.data = summary({
      branch: { current: 'feat/auth', default: 'main' },
      dirty: true,
      changedFiles: 3,
      ahead: 4,
      worktreeName: 'wt-name',
      remote: {
        name: 'origin',
        fetch: 'git@github.com:kalenmike/clara.git',
        push: 'git@github.com:kalenmike/clara-fork.git',
      },
    })

    const html = render()

    expect(html).toContain('Git')
    expect(html).toContain('aria-label="3 dirty"')
    expect(html).not.toContain('>3 dirty<')
    expect(html).toContain('fetch')
    expect(html).toContain('push')
    expect(html).toContain('git@github.com:kalenmike/clara.git')
    expect(html).toContain('git@github.com:kalenmike/clara-fork.git')
    expect(html).toContain('feat/auth')
    expect(html).toContain('← main')
    expect(html).toContain('wt-name')
    expect(html).toContain('+4 commits')
    expect(html.indexOf('feat/auth')).toBeLessThan(html.indexOf('fetch'))
  })

  it('uses an em dash when there are no commits ahead', () => {
    vcs.data = summary()

    const html = render()

    expect(html).toContain('aria-label="Clean"')
    expect(html).toContain('main')
    expect(html).toContain('—')
    expect(html).not.toContain('no commits')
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
    expect(html).toContain('—')
  })

  it('shows no branch with the default base, worktree name, and dirty icon', () => {
    vcs.data = summary({
      branch: { default: 'main' },
      base: null,
      dirty: true,
      changedFiles: 2,
      ahead: null,
      worktreeName: 'wt-name',
    })

    const html = render()

    expect(html).toContain('no branch')
    expect(html).toContain('← main')
    expect(html).toContain('wt-name')
    expect(html).toContain('aria-label="2 dirty"')
    expect(html).toContain('—')
    expect(html).not.toContain('no commits')
  })

  it('shows a singular commit count and unknown fallbacks', () => {
    vcs.data = summary({
      ahead: 1,
    })
    expect(render()).toContain('+1 commit')

    vcs.data = summary({ dirty: null, ahead: null })
    const html = render()
    expect(html).toContain('—')
    expect(html).not.toContain('aria-label="Clean"')
    expect(html).not.toContain('aria-label="Dirty"')
  })

  it('capitalizes an unknown provider name and uses the default base fallback', () => {
    vcs.data = summary({
      provider: 'mercurial',
      branch: { current: 'default', default: 'main' },
      base: null,
    })

    const html = render()

    expect(html).toContain('Mercurial')
    expect(html).toContain('default')
    expect(html).toContain('← main')
  })
})

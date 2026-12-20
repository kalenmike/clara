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

  it('shows the provider heading, remote, branch, and clean commit status', () => {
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
    expect(html).toContain('git@github.com:kalenmike/clara.git')
    expect(html).not.toContain('fetch')
    expect(html).not.toContain('push')
    expect(html).toContain('feat/auth ← main')
    expect(html).toContain('Clean')
    expect(html).toContain('+4 commits')
    expect(html).toContain('<svg')
    expect(html).not.toContain('✓')
    expect(html).not.toContain('✕')
    expect(html).not.toContain('No version control exists.')
  })

  it('shows fetch and push separately when they differ', () => {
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
    expect(html).toContain('fetch')
    expect(html).toContain('push')
    expect(html).toContain('git@github.com:kalenmike/clara.git')
    expect(html).toContain('git@github.com:kalenmike/clara-fork.git')
    expect(html).toContain('feat/auth ← main · wt-name')
    expect(html).toContain('3 dirty')
    expect(html).toContain('+4 commits')
  })

  it('shows a clean branch with no commits ahead', () => {
    vcs.data = summary()

    const html = render()

    expect(html).toContain('main ← main')
    expect(html).toContain('Clean')
    expect(html).toContain('no commits')
  })

  it('shows a detached HEAD with its short hash and base', () => {
    vcs.data = summary({
      branch: { default: 'main', detached: '9f4c2a1' },
      base: { name: 'main', ref: 'abc123', source: 'default' },
    })

    const html = render()

    expect(html).toContain('detached @9f4c2a1 ← main')
    expect(html).toContain('Clean')
    expect(html).toContain('no commits')
  })

  it('shows no branch with the default base, worktree name, and dirty count', () => {
    vcs.data = summary({
      branch: { default: 'main' },
      base: null,
      dirty: true,
      changedFiles: 2,
      ahead: null,
      worktreeName: 'wt-name',
    })

    const html = render()

    expect(html).toContain('no branch ← main · wt-name')
    expect(html).toContain('2 dirty')
    expect(html).toContain('no commits')
  })

  it('shows a singular commit count and unknown fallbacks', () => {
    vcs.data = summary({
      ahead: 1,
    })
    expect(render()).toContain('+1 commit')

    vcs.data = summary({ dirty: null, ahead: null })
    const html = render()
    expect(html).toContain('—')
    expect(html).toContain('—')
  })

  it('capitalizes an unknown provider name and uses the default base fallback', () => {
    vcs.data = summary({
      provider: 'mercurial',
      branch: { current: 'default', default: 'main' },
      base: null,
    })

    const html = render()

    expect(html).toContain('Mercurial')
    expect(html).toContain('default ← main')
  })
})

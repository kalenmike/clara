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

describe('ThreadVcsSection', () => {
  beforeEach(() => {
    vcs.data = undefined
    vcs.isPending = false
    vcs.isError = false
    vcs.error = undefined
    vcs.refetch.mockClear()
  })

  it('shows a loading heading with skeleton rows while pending', () => {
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

  it('shows the provider heading and rows for a clean repository', () => {
    vcs.data = {
      provider: 'git',
      branch: { current: 'feature/vcs', default: 'main' },
      base: { name: 'main', ref: 'abc123', source: 'default' },
      dirty: false,
      ahead: 0,
    }

    const html = render()

    expect(html).toContain('Git')
    expect(html).toContain('feature/vcs')
    expect(html).toContain('main')
    expect(html).toContain('Clean')
    expect(html).toContain('0 ahead')
    expect(html).not.toContain('No version control exists.')
  })

  it('falls back to the worktree basename when detached and shows dirty state', () => {
    vcs.data = {
      provider: 'git',
      branch: {},
      base: null,
      dirty: true,
      ahead: 3,
    }

    const html = render('/work/trees/vcs-sidebar/')

    expect(html).toContain('Git')
    expect(html).toContain('vcs-sidebar (detached)')
    expect(html).toContain('Dirty')
    expect(html).toContain('3 ahead')
    expect(html).toContain('—')
  })

  it('capitalizes an unknown provider name', () => {
    vcs.data = {
      provider: 'mercurial',
      branch: { current: 'default' },
      base: null,
      dirty: null,
      ahead: null,
    }

    const html = render()

    expect(html).toContain('Mercurial')
    expect(html).toContain('default')
  })
})

import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraVcsSummary } from '@clara/api-contract'
import { ThreadVcsSection } from '@/components/layout/thread-vcs-section'

// Print the tip's facts, since a closed tip renders nothing.
vi.mock('@/components/layout/thread-info-parts', () => ({
  InfoSection: ({
    facts,
    children,
  }: {
    facts: { label: string; value: string }[]
    children: ReactNode
  }) => (
    <div>
      {children}
      {facts.map((fact) => `${fact.label}=${fact.value};`)}
    </div>
  ),
}))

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

  it('leads with the branch and its state, then base, worktree, and remote', () => {
    vcs.data = summary({
      branch: { current: 'feat/auth', default: 'main' },
      dirty: true,
      changedFiles: 3,
      ahead: 4,
      behind: 2,
      worktreeName: 'wt-name',
      remote: {
        name: 'origin',
        fetch: 'git@github.com:kalenmike/clara.git',
        push: 'git@github.com:kalenmike/clara.git',
      },
    })

    const html = render()
    const order = [
      'feat/auth',
      '3 changed · 4 commits',
      '← main · ↓2 behind · wt-name',
      '>kalenmike/clara<',
    ]
    const positions = order.map((item) => html.indexOf(item))

    expect(html).toMatch(/font-semibold[^>]*>feat\/auth</)
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
    expect(html).toContain('Remote=git@github.com:kalenmike/clara.git')
    expect(html).not.toContain('Fetch=')
  })

  it('names landed work and keeps separate fetch and push URLs in the tip', () => {
    vcs.data = summary({
      branch: { current: 'feat/auth', default: 'main' },
      remote: {
        name: 'origin',
        fetch: 'git@github.com:kalenmike/clara.git',
        push: 'git@github.com:kalenmike/fork.git',
      },
    })

    const html = render()

    expect(html).toContain('In main')
    expect(html).toContain('Fetch=git@github.com:kalenmike/clara.git')
    expect(html).toContain('Push=git@github.com:kalenmike/fork.git')
  })

  it('does not point the base branch at itself', () => {
    vcs.data = summary()

    const html = render()

    expect(html).toContain('Clean')
    expect(html).not.toContain('←')
    expect(html).not.toContain('behind')
  })

  it('shows a detached HEAD with its short hash and base', () => {
    vcs.data = summary({ branch: { default: 'main', detached: '9f4c2a1' } })

    const html = render()

    expect(html).toContain('detached @9f4c2a1')
    expect(html).toContain('← main')
  })

  it('falls back to the default branch as the base and claims no unknown state', () => {
    vcs.data = summary({ branch: { default: 'main' }, base: null, dirty: null, ahead: null })

    const html = render()

    expect(html).toContain('no branch')
    expect(html).toContain('← main')
    expect(html).not.toContain('<svg')
  })
})

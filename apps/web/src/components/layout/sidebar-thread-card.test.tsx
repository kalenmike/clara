import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread, ClaraVcsSummary } from '@clara/api-contract'
import { SidebarThreadCard, SidebarThreadCardBody } from '@/components/layout/sidebar-thread-card'
import type { ThreadStatusKind } from '@/features/threads/thread-status'

const git = vi.hoisted(() => ({
  data: undefined as ClaraVcsSummary | null | undefined,
  isPending: false,
}))

vi.mock('@clara/ui/components/hover-card', () => ({
  HoverCardContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock('@/features/catalog/use-catalog', () => ({
  useModels: () => ({ data: [] }),
  useProviders: () => ({ data: [{ id: 'anthropic', name: 'Anthropic' }] }),
}))

vi.mock('@/features/git/use-git', () => ({
  useVcsSummary: () => git,
}))

const THREAD = {
  id: 'thread-1',
  title: 'Fix login redirect',
  harnessID: 'harness-1',
  cost: 1.25,
  model: { providerID: 'anthropic', id: 'claude-opus-5-6' },
  location: { directory: '/work/doggyfood' },
  time: { created: 0, updated: 0 },
} as ClaraThread

const SUMMARY: ClaraVcsSummary = {
  provider: 'git',
  branch: { current: 'relay-split', default: 'main' },
  base: { name: 'main', ref: 'abc1234', source: 'default' },
  dirty: false,
  changedFiles: 0,
  ahead: 0,
  behind: 0,
}

function render(
  status: ThreadStatusKind = 'idle',
  { unread = false, thread = THREAD }: { unread?: boolean; thread?: ClaraThread } = {}
) {
  return renderToStaticMarkup(
    <SidebarThreadCard
      thread={thread}
      harness={{ label: 'Claude Code', kind: 'claude', host: 'goose' }}
      projectName="clara"
      status={status}
      unread={unread}
    />
  )
}

describe('SidebarThreadCard', () => {
  beforeEach(() => {
    git.data = undefined
    git.isPending = false
  })

  it('names the thread state beside its mark', () => {
    const html = render('review', { unread: true })

    expect(html).toContain('>Thread Complete<')
    expect(html).toContain('aria-label="Thread Complete, unread"')
    expect(html).toContain('bg-current')
  })

  it.each([
    { kind: 'plan', label: 'Plan', highlighted: false },
    { kind: 'act', label: 'Act', highlighted: true },
    { kind: 'custom', label: 'Auto', highlighted: true },
  ] as const)('shows the $label mode icon after the state', ({ kind, label, highlighted }) => {
    const html = render('review', {
      thread: { ...THREAD, mode: { kind, label, optionID: kind, planAvailable: true } },
    })

    expect(html).toContain(`title="${label} mode"`)
    expect(html.includes('text-primary/80')).toBe(highlighted)
    expect(html.indexOf('>Thread Complete<')).toBeLessThan(html.indexOf(`${label} mode`))
    expect(html.indexOf(`${label} mode`)).toBeLessThan(html.indexOf('>clara<'))
  })

  it('leaves the title, archive control, and cost out', () => {
    const html = render()

    expect(html).not.toContain('Fix login redirect')
    expect(html).not.toContain('<button')
    expect(html).not.toContain('1.25')
  })

  it('renders the shared preview body without a hover host', () => {
    const html = renderToStaticMarkup(
      <SidebarThreadCardBody thread={THREAD} projectName="clara" status="review" />
    )

    expect(html).toContain('>Thread Complete<')
    expect(html).toContain('clara')
  })

  it('shows the project, model, agent, harness, and host', () => {
    const html = render('idle', { thread: { ...THREAD, agent: 'build' } })

    for (const text of ['clara', 'Anthropic', 'claude-opus-5-6', 'build', 'Claude Code', 'goose']) {
      expect(html).toContain(text)
    }
  })

  it('falls back to the default agent and model', () => {
    const html = render('idle', { thread: { ...THREAD, model: undefined } })

    expect(html).toContain('Default model')
    expect(html).toContain('title="Agent: default"')
  })

  it('checks a branch whose work is already in its base', () => {
    git.data = SUMMARY
    const html = render()

    expect(html).toContain('relay-split')
    expect(html).toContain('In main')
  })

  it('crosses a branch with changes or commits outside its base', () => {
    git.data = { ...SUMMARY, dirty: true, changedFiles: 3, ahead: 2 }
    const html = render()

    expect(html).toContain('3 changed · 2 commits')
    expect(html).toContain('text-destructive')
  })

  it('marks the branch while it loads and hides it without a repository', () => {
    git.isPending = true
    expect(render()).toContain('aria-label="Loading branch"')

    git.isPending = false
    git.data = null
    const html = render()
    expect(html).not.toContain('Loading branch')
    expect(html).not.toContain('font-mono')
  })
})

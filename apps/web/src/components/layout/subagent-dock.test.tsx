import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { SubagentDock } from '@/components/layout/subagent-dock'

const children = vi.hoisted(() => ({
  data: undefined as { data: unknown[] } | undefined,
  isError: false,
  refetch: vi.fn(),
}))
const active = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))

vi.mock('@/features/threads/use-subagent-threads', () => ({ useSubagentThreads: () => children }))
vi.mock('@/features/threads/use-threads', () => ({ useActiveThreads: () => active }))
vi.mock('@/features/threads/use-thread-mailbox', () => ({
  useThreadMailboxSignals: () => ({ signals: new Map() }),
}))

const THREAD = { id: 'parent', spaceID: 'space-1' } as ClaraThread

function child(id: string, overrides: Partial<ClaraThread> = {}) {
  return {
    id,
    parentID: 'parent',
    title: `Task ${id}`,
    agent: 'explore',
    time: { created: 1, updated: Date.now() - 3 * 60_000 },
    ...overrides,
  }
}

function render() {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SubagentDock thread={THREAD} spaceID="space-1" />
    </MemoryRouter>
  )
}

describe('SubagentDock', () => {
  beforeEach(() => {
    children.data = undefined
    children.isError = false
    active.data = {}
  })

  it('stays hidden while loading and without sub-agents', () => {
    expect(render()).toBe('')
    children.data = { data: [] }
    expect(render()).toBe('')
  })

  it('shows the total, and how many of them run', () => {
    children.data = { data: [child('a'), child('b')] }
    expect(render()).toContain('>2</span>')
    expect(render()).not.toContain('running')

    active.data = { a: {} }
    expect(render()).toContain('1 of 2 running</span>')
  })

  it('leads each row with its status mark, then the title, age, and agent', () => {
    children.data = { data: [child('a')] }
    const html = render()
    const positions = ['aria-label="Idle', '>Task a<', '>3m<', '>explore<'].map((text) =>
      html.indexOf(text)
    )

    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
    expect(html).toContain('href="/s/space-1/t/a"')
  })

  it('does not repeat an agent name that stands in for the title', () => {
    children.data = { data: [child('a', { title: '' })] }

    expect(render().match(/>explore</g)).toHaveLength(1)
  })

  it('offers Retry after a failed load but keeps rows after a failed refresh', () => {
    children.isError = true
    expect(render()).toContain('Retry')

    children.data = { data: [child('a')] }
    expect(render()).toContain('Task a')
    expect(render()).not.toContain('Retry')
  })
})

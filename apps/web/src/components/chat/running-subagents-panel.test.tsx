import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import {
  RunningSubagentList,
  RunningSubagentsPanel,
} from '@/components/chat/running-subagents-panel'
import { useRunningSubagentThreads } from '@/features/threads/use-subagent-threads'

vi.mock('@/features/threads/use-subagent-threads', () => ({
  useRunningSubagentThreads: vi.fn(() => []),
}))
vi.mock('@/features/threads/use-threads', () => ({
  useActiveThreads: () => ({ data: { 'child-1': true } }),
}))
vi.mock('@/features/threads/use-thread-mailbox', () => ({
  useThreadMailboxSignals: () => ({ signals: new Map() }),
}))

const CHILD = {
  id: 'child-1',
  title: 'Explore auth',
  agent: 'explore',
  spaceID: 'space-1',
  time: { created: Date.now(), updated: Date.now() },
} as ClaraThread

function render(
  subagents: readonly ClaraThread[],
  active: Record<string, boolean> = {},
  signals: ReadonlyMap<string, ThreadMailboxSignals> = new Map()
) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <RunningSubagentList
        subagents={subagents}
        spaceID="space-1"
        active={active}
        signals={signals}
      />
    </MemoryRouter>
  )
}

describe('RunningSubagentList', () => {
  it('links a running child to its thread', () => {
    const html = render([CHILD], { 'child-1': true })

    expect(html).toContain('Explore auth')
    expect(html).toContain('explore')
    expect(html).toContain('href="/s/space-1/t/child-1"')
  })

  it('lists every running child', () => {
    const html = render(
      [CHILD, { ...CHILD, id: 'child-2', title: 'Review tests' } as ClaraThread],
      { 'child-1': true, 'child-2': true }
    )

    expect(html).toContain('Explore auth')
    expect(html).toContain('Review tests')
    expect(html).toContain('href="/s/space-1/t/child-2"')
  })
})

describe('RunningSubagentsPanel', () => {
  const RUNNING = vi.mocked(useRunningSubagentThreads)
  const renderPanel = () =>
    renderToStaticMarkup(
      <MemoryRouter>
        <RunningSubagentsPanel thread={{ id: 'thread-1' } as ClaraThread} spaceID="space-1" />
      </MemoryRouter>
    )

  beforeEach(() => {
    RUNNING.mockReturnValue([])
  })

  it('renders nothing while no sub-agent runs', () => {
    expect(renderPanel()).toBe('')
  })

  it('counts the running sub-agents and starts closed', () => {
    RUNNING.mockReturnValue([CHILD])
    const html = renderPanel()

    expect(html).toContain('Waiting on 1 subagent<')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('Explore auth')

    RUNNING.mockReturnValue([CHILD, { ...CHILD, id: 'child-2' }])
    expect(renderPanel()).toContain('Waiting on 2 subagents')
  })
})

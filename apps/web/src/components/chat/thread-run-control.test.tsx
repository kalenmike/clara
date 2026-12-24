import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { ThreadRunControl } from '@/components/chat/thread-run-control'
import { useRunningSubagentThreads } from '@/features/threads/use-subagent-threads'

vi.mock('@/features/chat/use-chat', () => ({
  useInterruptThread: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@/features/threads/use-subagent-threads', () => ({
  useRunningSubagentThreads: vi.fn(() => []),
  useInterruptThreadTree: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@clara/ui/components/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: ({ children }: { children: ReactNode }) => (
    <span data-slot="tooltip-content">{children}</span>
  ),
}))

const THREAD = { id: 'thread-1', agent: 'build' } as ClaraThread
const CHILD = { id: 'child-1', parentID: 'thread-1' } as ClaraThread
const RUNNING = vi.mocked(useRunningSubagentThreads)

function render(active: boolean) {
  return renderToStaticMarkup(<ThreadRunControl thread={THREAD} active={active} />)
}

describe('ThreadRunControl', () => {
  beforeEach(() => {
    RUNNING.mockReturnValue([])
  })

  it('shows the custom idle tooltip without a stop action when nothing runs', () => {
    const html = render(false)

    expect(html).toContain('aria-label="Thread idle"')
    expect(html).not.toContain('Stop run')
    expect(html).not.toContain('Stop all sub-agents')
    expect(html).not.toContain('title=')
  })

  it('stops the live run and swaps the working icon for stop on hover', () => {
    const html = render(true)

    expect(html).toContain('Stop run')
    expect(html).toContain('animate-spin')
    expect(html).toContain('motion-reduce:animate-none')
    expect(html).toContain('group-hover/run:block')
    expect(html).toContain('data-slot="tooltip-content"')
    expect(html).not.toContain('aria-label="Thread idle"')
  })

  it('stops the live run first when sub-agents are also running', () => {
    RUNNING.mockReturnValue([CHILD])
    const html = render(true)

    expect(html).toContain('Stop run')
    expect(html).not.toContain('Stop all sub-agents')
  })

  it('stops the sub-agents once the parent run settles', () => {
    RUNNING.mockReturnValue([CHILD])
    const html = render(false)

    expect(html).toContain('Stop all sub-agents')
    expect(html).not.toContain('Stop run')
    expect(html).not.toContain('aria-label="Thread idle"')
  })
})

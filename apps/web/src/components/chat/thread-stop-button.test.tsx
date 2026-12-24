import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { ThreadStopButton } from '@/components/chat/thread-stop-button'
import { useComposerTabStatus } from '@/features/chat/use-composer-tab-status'
import { useRunningSubagentThreads } from '@/features/threads/use-subagent-threads'

vi.mock('@/features/chat/use-composer-tab-status', () => ({
  useComposerTabStatus: vi.fn(),
}))
vi.mock('@/features/chat/use-chat', () => ({
  useInterruptThread: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@/features/threads/use-subagent-threads', () => ({
  useRunningSubagentThreads: vi.fn(() => []),
  useInterruptThreadTree: () => ({ mutate: vi.fn(), isPending: false }),
}))

const THREAD = { id: 'thread-1', agent: 'build' } as ClaraThread
const CHILD = { id: 'child-1', parentID: 'thread-1' } as ClaraThread
const STATUS = vi.mocked(useComposerTabStatus)
const RUNNING = vi.mocked(useRunningSubagentThreads)

function render(active: boolean) {
  return renderToStaticMarkup(<ThreadStopButton thread={THREAD} active={active} />)
}

describe('ThreadStopButton', () => {
  beforeEach(() => {
    STATUS.mockReturnValue('idle')
    RUNNING.mockReturnValue([])
  })

  it('is hidden on an idle thread', () => {
    expect(render(false)).not.toContain('<button')
  })

  it('stops the live run', () => {
    STATUS.mockReturnValue('active')
    expect(render(true)).toContain('Stop run')
  })

  it('stops the live run first when sub-agents are also running', () => {
    STATUS.mockReturnValue('active')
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
  })

  it('is hidden while the thread waits on the person', () => {
    STATUS.mockReturnValue('question')
    RUNNING.mockReturnValue([CHILD])

    expect(render(true)).not.toContain('<button')
  })
})

import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { ThreadStatusBar } from '@/components/chat/thread-status-bar'
import { useComposerTabStatus } from '@/features/chat/use-composer-tab-status'
import { useRunningSubagentThreads } from '@/features/threads/use-subagent-threads'

vi.mock('@/features/chat/use-composer-tab-status', () => ({
  useComposerTabStatus: vi.fn(),
}))
vi.mock('@/features/chat/use-chat', () => ({
  useSwitchMode: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@/features/threads/use-subagent-threads', () => ({
  useRunningSubagentThreads: vi.fn(() => []),
}))

const THREAD = { id: 'thread-1', agent: 'build' } as ClaraThread
const CHILD = { id: 'child-1', parentID: 'thread-1' } as ClaraThread
const STATUS = vi.mocked(useComposerTabStatus)
const RUNNING = vi.mocked(useRunningSubagentThreads)

function render(active: boolean, summary?: Parameters<typeof ThreadStatusBar>[0]['summary']) {
  return renderToStaticMarkup(<ThreadStatusBar thread={THREAD} active={active} summary={summary} />)
}

describe('ThreadStatusBar', () => {
  beforeEach(() => {
    RUNNING.mockReturnValue([])
  })

  it('shows an idle thread', () => {
    STATUS.mockReturnValue('idle')
    const html = render(false)

    expect(html).toContain('Idle')
    expect(html).toContain('Thread mode: Act')
  })

  it('keeps the mode and state inside the transcript column', () => {
    STATUS.mockReturnValue('idle')
    const html = render(false)
    const column = html.indexOf('max-w-3xl')

    expect(column).toBeGreaterThan(-1)
    expect(html.indexOf('Thread mode: Act')).toBeGreaterThan(column)
    expect(html.lastIndexOf('Idle')).toBeGreaterThan(column)
  })

  it('shows a pending question as waiting on the user', () => {
    STATUS.mockReturnValue('question')
    RUNNING.mockReturnValue([CHILD])
    const html = render(false)

    expect(html).toContain('Waiting on you')
    expect(html).not.toContain('Waiting on 1 subagent')
    expect(html).not.toContain('aria-haspopup="dialog"')
  })

  it('shows a clickable count while waiting on subagents', () => {
    STATUS.mockReturnValue('idle')
    RUNNING.mockReturnValue([CHILD])
    const html = render(false)

    expect(html).toContain('Waiting on 1 subagent')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('Show running sub-agents')
  })

  it('counts every running subagent', () => {
    STATUS.mockReturnValue('idle')
    RUNNING.mockReturnValue([CHILD, { id: 'child-2', parentID: 'thread-1' } as ClaraThread])
    const html = render(false)

    expect(html).toContain('Waiting on 2 subagents')
  })

  it('keeps the live thinking summary above running subagents', () => {
    STATUS.mockReturnValue('active')
    RUNNING.mockReturnValue([CHILD])
    const html = render(true)

    expect(html).toContain('Thinking')
    expect(html).not.toContain('Waiting on 1 subagent')
    expect(html).not.toContain('aria-haspopup="dialog"')
  })

  it('shows the live thinking summary', () => {
    STATUS.mockReturnValue('active')
    const html = render(true, {
      chars: 812,
      input: 1_800,
      cacheRead: 0,
      output: 720,
      cost: 0.007,
      costEstimated: false,
      tools: 3,
      turns: 3,
      hasTokens: true,
    })

    expect(html).toContain('Thinking (812 chars) · 1.8K in · 720 out · $0.0070 · 3 tools · 3 turns')
  })

  it('shows thinking before the first step has usage', () => {
    STATUS.mockReturnValue('active')
    const html = render(true)

    expect(html).toContain('Thinking')
  })
})

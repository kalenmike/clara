import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraSession } from '@clara/api-contract'
import { SessionStatusBar } from '@/components/chat/session-status-bar'
import { useComposerTabStatus } from '@/features/chat/use-composer-tab-status'
import { useRunningSubagents } from '@/features/sessions/use-subagent-sessions'

vi.mock('@/features/chat/use-composer-tab-status', () => ({
  useComposerTabStatus: vi.fn(),
}))
vi.mock('@/features/chat/use-chat', () => ({
  useInterruptSession: () => ({ mutate: vi.fn(), isPending: false }),
  useSwitchAgent: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@/features/catalog/use-catalog', () => ({
  useAgents: () => ({
    data: [],
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}))
vi.mock('@/features/sessions/use-subagent-sessions', () => ({
  useRunningSubagents: vi.fn(() => false),
}))

const SESSION = { id: 'session-1', agent: 'build' } as ClaraSession
const STATUS = vi.mocked(useComposerTabStatus)
const RUNNING = vi.mocked(useRunningSubagents)

function render(active: boolean, summary?: Parameters<typeof SessionStatusBar>[0]['summary']) {
  return renderToStaticMarkup(
    <SessionStatusBar session={SESSION} active={active} summary={summary} />
  )
}

describe('SessionStatusBar', () => {
  beforeEach(() => {
    RUNNING.mockReturnValue(false)
  })

  it('shows an idle session without a stop control', () => {
    STATUS.mockReturnValue('idle')
    const html = render(false)

    expect(html).toContain('Idle')
    expect(html).toContain('Active agent: build. Switch agent')
    expect(html).not.toContain('Stop run')
  })

  it('shows a pending question as waiting on the user', () => {
    STATUS.mockReturnValue('question')
    RUNNING.mockReturnValue(true)
    const html = render(false)

    expect(html).toContain('Waiting on you')
    expect(html).not.toContain('Waiting on subagents')
    expect(html).not.toContain('Stop run')
  })

  it('shows waiting on subagents while a child run is active', () => {
    STATUS.mockReturnValue('idle')
    RUNNING.mockReturnValue(true)
    const html = render(false)

    expect(html).toContain('Waiting on subagents')
    expect(html).not.toContain('Stop run')
  })

  it('keeps the live thinking summary above running subagents', () => {
    STATUS.mockReturnValue('active')
    RUNNING.mockReturnValue(true)
    const html = render(true)

    expect(html).toContain('Thinking')
    expect(html).not.toContain('Waiting on subagents')
    expect(html).toContain('Stop run')
  })

  it('shows the live thinking summary with a stop control', () => {
    STATUS.mockReturnValue('active')
    const html = render(true, {
      chars: 812,
      input: 1_800,
      output: 720,
      cost: 0.007,
      costEstimated: false,
      tools: 3,
      turns: 3,
      hasTokens: true,
    })

    expect(html).toContain('Thinking (812 chars) · 1.8K in · 720 out · $0.0070 · 3 tools · 3 turns')
    expect(html).toContain('Stop run')
    expect(html).toContain('max-md:sticky')
  })

  it('shows thinking before the first step has usage', () => {
    STATUS.mockReturnValue('active')
    const html = render(true)

    expect(html).toContain('Thinking')
    expect(html).toContain('Stop run')
  })
})

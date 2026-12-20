import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { ThreadPlanDock } from '@/components/layout/thread-plan-dock'

vi.mock('@/features/chat/use-thread-context', () => ({
  useThreadContext: () => ({ data: [] }),
}))

vi.mock('@/features/chat/use-chat', () => ({
  useSendSynthetic: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'harness-1',
  cost: 0,
  location: { directory: '/work/repo' },
  time: { created: 0, updated: 0 },
} as ClaraThread

function render(messages: ClaraThreadMessage[] = [], draft = false, busy = false) {
  return renderToStaticMarkup(
    <ThreadPlanDock thread={THREAD} messages={messages} draft={draft} busy={busy} />
  )
}

function planMessage(): ClaraThreadMessage {
  return {
    id: 'assistant-1',
    type: 'assistant',
    time: { created: 1 },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [
      {
        type: 'tool',
        id: 'todo',
        name: 'todowrite',
        time: { created: 1 },
        state: {
          status: 'completed',
          input: {
            todos: [
              { content: 'First', status: 'completed' },
              { content: 'Second', status: 'pending' },
            ],
          },
          content: [{ type: 'text', text: 'ok' }],
        },
      },
    ],
  }
}

describe('ThreadPlanDock', () => {
  it('renders an open collapsible Plan section by default', () => {
    const html = render()

    expect(html).toContain('aria-label="Plan"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Plan<')
    expect(html).toContain('No plan yet.')
    expect(html).toContain('Request Plan')
  })

  it('shows the completed/total count and update action when a plan exists', () => {
    const html = render([planMessage()])

    expect(html).toContain('1/2')
    expect(html).toContain('First')
    expect(html).toContain('Second')
    expect(html).toContain('Request Update')
  })

  it('keeps the draft message and hides plan actions while drafting', () => {
    const html = render([], true)

    expect(html).toContain('Send your thread to view the plan.')
    expect(html).not.toContain('Request Plan')
  })

  it('grows with its content instead of capping height or scrolling internally', () => {
    const html = render([planMessage()])

    expect(html).not.toContain('max-h-[45%]')
    expect(html).not.toContain('max-h-')
    expect(html).not.toContain('overflow-y-auto')
    expect(html).not.toContain('scrollbar-gutter')
    expect(html).not.toContain('min-h-0')
  })
})
